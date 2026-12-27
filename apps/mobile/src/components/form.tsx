import { DURATIONS, clock, clock24, dayKey, duration, fromLocal, longDay } from "@alita/api-client";
import {
  DateTimePickerAndroid,
  type DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { Check, ChevronDown, ChevronUp, X } from "@/components/icons";
import { useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";
import { useLife } from "@/lib/data";
import { TOUCH, radius, useColors } from "@/lib/theme";
import { Sheet } from "./sheet";
import { T } from "./text";
import { Field, IconButton, Input, useControl } from "./ui";

// ---------------------------------------------------------------- days and times
// The system pickers think in the phone's zone. They only ever see plain numbers from us.
const HHMM = /^(\d\d):(\d\d)/;
const two = (n: number) => String(n).padStart(2, "0");

function pickDay(day: string | null, done: (day: string) => void) {
  const at = day ? new Date(`${day}T12:00:00`) : new Date();
  DateTimePickerAndroid.open({
    mode: "date",
    value: at,
    onChange: (e: DateTimePickerEvent, d?: Date) =>
      e.type === "set" &&
      d &&
      done(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`),
  });
}
function pickTime(time: string, done: (time: string) => void) {
  const [, h, m] = HHMM.exec(time) ?? ["", "09", "00"];
  const at = new Date();
  at.setHours(Number(h), Number(m), 0, 0);
  DateTimePickerAndroid.open({
    mode: "time",
    value: at,
    onChange: (e: DateTimePickerEvent, d?: Date) =>
      e.type === "set" && d && done(`${two(d.getHours())}:${two(d.getMinutes())}`),
  });
}
/** '14:30' the way the rest of the app writes times. */
export const spoken = (time: string) => clock(`2026-01-01T${time.slice(0, 5)}:00Z`, "UTC");

function Pick({
  label,
  children,
  empty,
  onPress,
  disabled,
}: {
  label: string;
  children: string | null;
  empty: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const control = useControl();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${children ?? empty}`}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      style={[control, styles.pick, disabled && { opacity: 0.6 }]}
    >
      <T num tone={children ? "text" : "faint"} style={{ flexShrink: 1 }}>
        {children ?? empty}
      </T>
    </Pressable>
  );
}

/** A day and a time in the user's zone. With `dayOnly`, no time means the end of that day. */
export function MomentInput({
  label,
  value,
  onChange,
  tz,
  dayOnly,
  hint,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  tz: string;
  dayOnly?: boolean;
  hint?: string;
}) {
  const day = value ? dayKey(value, tz) : null;
  const at = value ? clock24(value, tz) : null;
  const shown = dayOnly && at === "23:59" ? null : at;
  const fallback = dayOnly ? "23:59" : "09:00";
  return (
    <Field label={label} hint={hint}>
      <View style={styles.moment}>
        <View style={{ flex: 1.4 }}>
          <Pick
            label={`${label}, day`}
            empty="Pick a day"
            onPress={() => pickDay(day, (d) => onChange(fromLocal(d, shown ?? fallback, tz)))}
          >
            {day && longDay(day)}
          </Pick>
        </View>
        {day && (
          <View style={{ flex: 1 }}>
            <Pick
              label={dayOnly ? `${label}, time, optional` : `${label}, time`}
              empty="Any time"
              onPress={() => pickTime(shown ?? "09:00", (t) => onChange(fromLocal(day, t, tz)))}
            >
              {shown && spoken(shown)}
            </Pick>
          </View>
        )}
        {day && (
          <IconButton icon={X} size={18} label={`Clear: ${label}`} onPress={() => onChange(null)} />
        )}
      </View>
    </Field>
  );
}

export const DayInput = ({
  label,
  value,
  onChange,
  hint,
  required,
}: {
  label: string;
  value: string | null;
  onChange: (day: string | null) => void;
  hint?: string;
  required?: boolean;
}) => (
  <Field label={label} hint={hint}>
    <View style={styles.moment}>
      <View style={{ flex: 1 }}>
        <Pick label={label} empty="Pick a day" onPress={() => pickDay(value, onChange)}>
          {value && `${longDay(value)} ${value.slice(0, 4)}`}
        </Pick>
      </View>
      {value && !required && (
        <IconButton icon={X} size={18} label={`Clear: ${label}`} onPress={() => onChange(null)} />
      )}
    </View>
  </Field>
);

export const TimeInput = ({
  label,
  value,
  onChange,
  hint,
}: {
  label: string;
  value: string | null;
  onChange: (time: string) => void;
  hint?: string;
}) => (
  <Field label={label} hint={hint}>
    <Pick
      label={label}
      empty="Pick a time"
      onPress={() => pickTime(value ?? "09:00", (t) => t !== value?.slice(0, 5) && onChange(t))}
    >
      {value && spoken(value)}
    </Pick>
  </Field>
);

// ---------------------------------------------------------------- one of many
export interface Choice<V> {
  value: V;
  label: string;
}
const MANY = 12;

/** Opens a list on top. Long lists can be searched. */
export function Select<V extends string | number | null>({
  label,
  value,
  onChange,
  options,
  hint,
  disabled,
  bare,
}: {
  label: string;
  value: V;
  onChange: (value: V) => void;
  options: readonly Choice<V>[];
  hint?: string;
  disabled?: boolean;
  /** Without the words above it, where the place already says what it is. */
  bare?: boolean;
}) {
  const c = useColors();
  const control = useControl();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const now = options.find((o) => o.value === value)?.label ?? String(value ?? "");
  const words = typed.trim().toLowerCase();
  const shown = words ? options.filter((o) => o.label.toLowerCase().includes(words)) : options;
  const close = () => {
    setOpen(false);
    setTyped("");
  };
  const box = (
    <Pressable
      accessibilityRole="combobox"
      accessibilityLabel={`${label}: ${now}`}
      accessibilityState={{ disabled: Boolean(disabled), expanded: open }}
      disabled={disabled}
      onPress={() => setOpen(true)}
      style={[control, styles.select, disabled && { opacity: 0.6 }]}
    >
      <T style={{ flex: 1 }}>{now}</T>
      <ChevronDown size={18} color={c.textFaint} />
    </Pressable>
  );
  return (
    <>
      {bare ? (
        box
      ) : (
        <Field label={label} hint={hint}>
          {box}
        </Field>
      )}
      {open && (
        <Sheet title={label} onClose={close} fixed>
          {options.length > MANY && (
            <Input
              accessibilityLabel="Search the list"
              placeholder="Search"
              value={typed}
              onChangeText={setTyped}
              autoCorrect={false}
              style={{ marginBottom: 8 }}
            />
          )}
          <FlatList
            data={shown}
            keyExtractor={(o) => String(o.value)}
            keyboardShouldPersistTaps="handled"
            ListEmptyComponent={<T tone="muted">Nothing by that name.</T>}
            renderItem={({ item: o }) => (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ checked: o.value === value }}
                onPress={() => {
                  onChange(o.value);
                  close();
                }}
                style={({ pressed }) => [
                  styles.option,
                  pressed && { backgroundColor: c.surfaceRaised },
                ]}
              >
                <T style={{ flex: 1 }} weight={o.value === value ? "600" : "400"}>
                  {o.label}
                </T>
                {o.value === value && <Check size={18} color={c.text} />}
              </Pressable>
            )}
          />
        </Sheet>
      )}
    </>
  );
}

export function DurationSelect({
  label,
  value,
  onChange,
  empty,
  hint,
}: {
  label: string;
  value: number | null | undefined;
  onChange: (minutes: number | null) => void;
  empty?: string;
  hint?: string;
}) {
  const all = [...new Set([...DURATIONS, ...(value ? [value] : [])])].sort((a, b) => a - b);
  return (
    <Select<number | null>
      label={label}
      hint={hint}
      value={value ?? null}
      onChange={onChange}
      options={[
        ...(empty ? [{ value: null, label: empty }] : []),
        ...all.map((m) => ({ value: m, label: duration(m) })),
      ]}
    />
  );
}

/** Pick one of the user's areas, projects, goals, people or tasks by name. */
export const PickOne = ({
  options,
  none,
  value,
  ...rest
}: {
  label: string;
  value: string | null | undefined;
  onChange: (id: string | null) => void;
  options: readonly { id: string; name: string }[];
  none: string;
  hint?: string;
}) => (
  <Select<string | null>
    {...rest}
    value={value ?? null}
    options={[
      { value: null, label: none },
      ...options.map((o) => ({ value: o.id, label: o.name })),
    ]}
  />
);

export function AreaSelect(props: {
  value: string | null | undefined;
  onChange: (id: string | null) => void;
}) {
  const areas = useLife().data?.areas.filter((a) => !a.archived_at) ?? [];
  return <PickOne label="Area" none="No area" options={areas} {...props} />;
}

/** Several of a short list, as toggles. */
export function Chips<V extends string | number>({
  label,
  options,
  value,
  onChange,
  empty,
}: {
  label: string;
  options: readonly Choice<V>[];
  value: readonly V[];
  onChange: (value: V[]) => void;
  empty?: string;
}) {
  const c = useColors();
  return (
    <Field label={label}>
      {options.length === 0 && (
        <T size="caption" tone="muted">
          {empty}
        </T>
      )}
      <View style={styles.chips}>
        {options.map((o) => {
          const on = value.includes(o.value);
          return (
            <Pressable
              key={o.value}
              accessibilityRole="checkbox"
              accessibilityLabel={o.label}
              accessibilityState={{ checked: on }}
              onPress={() =>
                onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])
              }
              style={[
                styles.chip,
                { borderColor: on ? c.text : c.border, backgroundColor: on ? c.text : undefined },
              ]}
            >
              <T size="label" tone={on ? "bg" : "muted"}>
                {o.label}
              </T>
            </Pressable>
          );
        })}
      </View>
    </Field>
  );
}

/** The rest of a form, for when it's needed. */
export function More({
  label = "More details",
  open: start = false,
  children,
}: {
  label?: string;
  open?: boolean;
  children: React.ReactNode;
}) {
  const c = useColors();
  const [open, setOpen] = useState(start);
  const Icon = open ? ChevronUp : ChevronDown;
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.more}
      >
        <T size="label" weight="500" tone="muted">
          {label}
        </T>
        <Icon size={16} color={c.textMuted} />
      </Pressable>
      {open && <View style={{ gap: 16, paddingTop: 4 }}>{children}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  pick: { justifyContent: "center", paddingVertical: 10 },
  moment: { flexDirection: "row", gap: 8, alignItems: "center" },
  select: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10 },
  option: {
    minHeight: TOUCH,
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: radius.control,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    minHeight: TOUCH,
    minWidth: TOUCH,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  more: { minHeight: TOUCH, flexDirection: "row", alignItems: "center", gap: 6 },
});
