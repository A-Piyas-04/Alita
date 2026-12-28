import {
  type Decision,
  LIFE_FORMS,
  type Life,
  type LifeForm,
  type LifeKind,
  type LifeKinds,
  type LifeShape,
  type LifeValues,
  REPEAT_DAYS,
  changed,
  lifeRow,
  lifeStart,
  readValue,
  sentence,
  writeValue,
} from "@alita/api-client";
import { useState } from "react";
import { calls, useAction, useLife } from "@/lib/data";
import { AreaSelect, Chips, DayInput, DurationSelect, PickOne, Select, TimeInput } from "../form";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { Button, Field, Input, Stack, Toggle, Wrap } from "../ui";
import { DecisionForm } from "./decision";

export function LifeDialog({
  type,
  id,
  onClose,
}: {
  type: LifeForm;
  id?: string;
  onClose: () => void;
}) {
  const life = useLife();
  const one = type === "decisions" ? "decision" : LIFE_FORMS[type].one;
  return (
    <Sheet title={id ? sentence(one) : `New ${one}`} onClose={onClose}>
      <Show query={life}>
        {(data) => {
          const row =
            type === "decisions"
              ? data.decisions.find((d) => d.id === id)
              : lifeRow(data, type, id);
          if (id && !row) return <T tone="muted">That’s gone, or archived.</T>;
          return type === "decisions" ? (
            <DecisionForm decision={row as Decision | undefined} onClose={onClose} />
          ) : (
            <ThingForm
              type={type}
              row={row as LifeValues | undefined}
              life={data}
              onClose={onClose}
            />
          );
        }}
      </Show>
    </Sheet>
  );
}

function ThingForm({
  type,
  row,
  life,
  onClose,
}: {
  type: Exclude<LifeForm, "decisions">;
  row?: LifeValues;
  life: Life;
  onClose: () => void;
}) {
  const kind = LIFE_FORMS[type];
  const [start] = useState(() => lifeStart(type, row));
  const [form, setForm] = useState(start);
  const set = (key: string, value: unknown) => setForm((f) => writeValue(f, key, value));
  const id = row?.id as string | undefined;
  const save = useAction(
    async () => {
      const filled = Object.fromEntries(Object.entries(form).filter(([, v]) => v !== null));
      if (id)
        await calls.updateLife(type, id, changed(start, form) as LifeKinds[LifeKind]["patch"]);
      else await calls.createLife(type, filled as unknown as LifeKinds[LifeKind]["in"]);
    },
    { refresh: ["life", "planner", "today"], say: id ? "Saved." : "Added.", onDone: onClose },
  );
  const archive = useAction(() => calls.archiveLife(type, id!), {
    refresh: ["life", "planner", "today"],
    say: kind.gone ?? "Archived. Nothing is lost.",
    onDone: onClose,
  });
  const name = String(form[kind.name] ?? "");
  return (
    <Stack>
      <Field label={kind.ask}>
        <Input
          accessibilityLabel={kind.ask}
          autoFocus={!id}
          maxLength={300}
          value={name}
          onChangeText={(v) => set(kind.name, v)}
        />
      </Field>
      {kind.fields
        .filter((f) => f.as !== "role" || f.when(form))
        .map((f) => (
          <One
            key={f.key}
            shape={f}
            value={readValue(form, f.key)}
            set={(v) => set(f.key, v)}
            life={life}
          />
        ))}
      <Wrap>
        <Button
          look="primary"
          disabled={!name.trim()}
          busy={save.isPending}
          onPress={() => save.mutate()}
        >
          {id ? "Save changes" : `Add ${kind.one}`}
        </Button>
        {id && (
          <Button look="danger" busy={archive.isPending} onPress={() => archive.mutate()}>
            {kind.archive}
          </Button>
        )}
      </Wrap>
    </Stack>
  );
}

const KEYBOARD = { tel: "phone-pad", email: "email-address", text: "default" } as const;

function One({
  shape: f,
  value,
  set,
  life,
}: {
  shape: LifeShape;
  value: unknown;
  set: (value: unknown) => void;
  life: Life;
}) {
  switch (f.as) {
    case "area":
      return <AreaSelect value={value as string | null} onChange={set} />;
    case "goal":
      return (
        <PickOne
          label="Goal it serves"
          none="No goal"
          value={value as string | null}
          onChange={set}
          options={life.goals
            .filter((g) => g.status === "active" || g.id === value)
            .map((g) => ({ id: g.id, name: g.title }))}
        />
      );
    case "role":
      return <RoleInput shape={f} value={value as string | null} set={set} life={life} />;
    case "days":
      return (
        <Chips
          label="On which days?"
          options={REPEAT_DAYS}
          value={value as number[]}
          onChange={(days) => set([...days].sort((a, b) => a - b))}
        />
      );
    case "length":
      return (
        <DurationSelect label="How long?" value={value as number} onChange={(m) => m && set(m)} />
      );
    case "switch":
      return <Toggle label={f.label} hint={f.hint} on={Boolean(value)} set={set} />;
    case "pick":
      return (
        <Select
          label={f.label}
          value={String(value)}
          onChange={set}
          options={f.options.map(([v, label]) => ({ value: v, label }))}
        />
      );
    case "number":
      return <NumberInput shape={f} value={value as number | null} set={set} />;
    case "date":
      return (
        <DayInput label={f.label} hint={f.hint} value={value as string | null} onChange={set} />
      );
    case "time":
      return (
        <TimeInput label={f.label} hint={f.hint} value={value as string | null} onChange={set} />
      );
    default:
      return (
        <Field label={f.label} hint={f.hint}>
          <Input
            accessibilityLabel={f.label}
            long={f.as === "long"}
            keyboardType={f.as === "long" ? "default" : KEYBOARD[f.as]}
            autoCapitalize={f.as === "email" ? "none" : "sentences"}
            maxLength={5000}
            value={String(value ?? "")}
            onChangeText={(v) => set(v || null)}
          />
        </Field>
      );
  }
}

/** One that exists is a tap away. Any other name becomes a new one. */
function RoleInput({
  shape: f,
  value,
  set,
  life,
}: {
  shape: Extract<LifeShape, { as: "role" }>;
  value: string | null;
  set: (value: string | null) => void;
  life: Life;
}) {
  const others = life.responsibilities.filter((r) => r.status !== "archived" && r.title !== value);
  return (
    <Field label={f.label} hint={f.hint}>
      <Input
        accessibilityLabel={f.label}
        maxLength={300}
        value={value ?? ""}
        onChangeText={(v) => set(v || null)}
      />
      {others.length > 0 && (
        <Wrap style={{ marginTop: 8 }}>
          {others.map((r) => (
            <Button key={r.id} small onPress={() => set(r.title)}>
              {r.title}
            </Button>
          ))}
        </Wrap>
      )}
    </Field>
  );
}

function NumberInput({
  shape: f,
  value,
  set,
}: {
  shape: Extract<LifeShape, { as: "number" }>;
  value: number | null;
  set: (value: number | null) => void;
}) {
  const per = f.per ?? 1;
  const [text, setText] = useState(() => (value === null ? "" : String(value / per)));
  return (
    <Field label={f.label} hint={f.hint}>
      <Input
        accessibilityLabel={f.label}
        keyboardType="decimal-pad"
        value={text}
        onChangeText={(typed) => {
          const clean = typed.replace(",", ".").replace(/[^\d.]/g, "");
          setText(clean);
          const n = Number(clean);
          set(clean === "" || Number.isNaN(n) ? null : Math.round(n * per));
        }}
        onBlur={() => {
          if (value === null) return setText("");
          const kept = Math.min(f.max, Math.max(f.min, value / per));
          setText(String(kept));
          set(Math.round(kept * per));
        }}
      />
    </Field>
  );
}
