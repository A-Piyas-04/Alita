import { type Profile, REPEAT_DAYS } from "@alita/api-client";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Chips, Select, TimeInput } from "@/components/form";
import { T } from "@/components/text";
import { Button, Field, Input, Stack, Toggle } from "@/components/ui";
import { useLife } from "@/lib/data";
import { phoneZone, zoneName, zones } from "@/lib/zones";
import type { Part } from "@/lib/save";

/** Two short controls beside each other. */
export const Pair = ({ children }: { children: React.ReactNode[] }) => (
  <View style={{ flexDirection: "row", gap: 16 }}>
    {children.map((child, i) => (
      <View key={i} style={{ flex: 1 }}>
        {child}
      </View>
    ))}
  </View>
);

export function ProfilePart({ me, save }: Part) {
  const [name, setName] = useState(me.display_name);
  const [here] = useState(phoneZone);
  const [all] = useState(() => zones(me.timezone));
  const known = useLife().data?.rhythms.length !== 0;
  return (
    <Stack>
      <Field label="What should I call you?">
        <Input
          accessibilityLabel="What should I call you?"
          maxLength={80}
          value={name}
          onChangeText={setName}
          onBlur={() => name.trim() !== me.display_name && save({ display_name: name.trim() })}
        />
      </Field>
      <Select
        label="Time zone"
        hint={here === me.timezone ? undefined : `This phone is in ${zoneName(here)}.`}
        value={me.timezone}
        onChange={(timezone) => save({ timezone })}
        options={all.map((z) => ({ value: z, label: zoneName(z) }))}
      />
      <Pair>
        <TimeInput
          label="Asleep from"
          value={me.sleep_start}
          onChange={(v) => save({ sleep_start: v })}
        />
        <TimeInput
          label="Awake from"
          value={me.sleep_end}
          onChange={(v) => save({ sleep_end: v })}
        />
      </Pair>
      <Chips
        label="Your weekend"
        options={REPEAT_DAYS}
        value={me.weekend_days}
        onChange={(days) => save({ weekend_days: [...days].sort((a, b) => a - b) })}
      />
      <Stack gap={12} style={{ alignItems: "flex-start" }}>
        <T tone="muted">Each job has its own hours, and some time stays free. That is your week.</T>
        <Button small onPress={() => router.navigate("/life?tab=week")}>
          Open my ordinary week
        </Button>
      </Stack>
      {!known && (
        <Stack gap={12}>
          <T size="label" tone="muted">
            Until I know your week, I plan between these hours.
          </T>
          <Pair>
            <TimeInput
              label="From"
              value={me.work_start}
              onChange={(v) => save({ work_start: v })}
            />
            <TimeInput label="Until" value={me.work_end} onChange={(v) => save({ work_end: v })} />
          </Pair>
        </Stack>
      )}
      <Toggle
        ruled
        label="Plan work on weekends too"
        hint="Off means weekends stay yours."
        on={me.work_on_weekends}
        set={(on) => save({ work_on_weekends: on })}
      />
    </Stack>
  );
}

const ALONE: { key: keyof Profile["autonomy"]; label: string; hint?: string }[] = [
  {
    key: "move_flexible_blocks",
    label: "Move flexible work when plans change",
    hint: "Off means I ask before moving anything that already has a place.",
  },
  { key: "send_reminders", label: "Remind you before events and pinned work" },
  {
    key: "create_calendar_events",
    label: "Add events to your Google Calendar",
    hint: "Off means I ask each time. Only matters once it's connected.",
  },
];

export const AutonomyPart = ({ me, save }: Part) => (
  <View>
    {ALONE.map((a) => (
      <Toggle
        key={a.key}
        ruled
        label={a.label}
        hint={a.hint}
        on={me.autonomy[a.key] === "auto"}
        set={(on) => save({ autonomy: { ...me.autonomy, [a.key]: on ? "auto" : "ask" } })}
      />
    ))}
    <T size="label" tone="muted" style={{ marginTop: 16 }}>
      Some things always need your yes: messages, promises, cancelling with other people, and
      changes to who you are. I never send anything myself.
    </T>
  </View>
);
