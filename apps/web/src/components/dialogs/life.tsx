"use client";

import {
  type Decision,
  type Life,
  type LifeKind,
  type LifeKinds,
  REPEAT_DAYS,
  changed,
} from "@alita/api-client";
import { useState } from "react";
import { calls, useAction, useLife, useTz } from "@/lib/data";
import { Actions, AreaSelect, Chips, DurationSelect, MomentInput, PickOne } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Input, Select, Switch, Textarea } from "../ui";
import type { LifeForm } from "./context";

type Values = Record<string, unknown>;
type Shape =
  | {
      as: "text" | "long" | "date" | "time" | "email" | "tel";
      key: string;
      label: string;
      hint?: string;
    }
  | { as: "pick"; key: string; label: string; options: readonly (readonly [string, string])[] }
  | {
      as: "number";
      key: string;
      label: string;
      min: number;
      max: number;
      hint?: string;
      per?: number;
    }
  | { as: "switch"; key: string; label: string; hint?: string }
  | { as: "area" | "days" | "length" | "goal"; key: string };

interface Kind {
  one: string;
  name: "title" | "name";
  ask: string;
  start: Values;
  fields: readonly Shape[];
  archive: string;
}

const AREA: Shape = { as: "area", key: "area_id" };
const NOTES: Shape = { as: "long", key: "notes", label: "Notes" };

const KINDS: Record<Exclude<LifeForm, "decisions">, Kind> = {
  areas: {
    one: "area",
    name: "name",
    ask: "What's this part of your life called?",
    start: { is_protected: false },
    archive: "Archive this area",
    fields: [
      {
        as: "switch",
        key: "is_protected",
        label: "Protect this time",
        hint: "Work never gets planned over what's in here.",
      },
      {
        as: "number",
        key: "weekly_target_minutes",
        label: "Hours a week you'd like for it",
        min: 0,
        max: 100,
        per: 60,
      },
    ],
  },
  responsibilities: {
    one: "role",
    name: "title",
    ask: "What's the role?",
    start: { status: "active" },
    archive: "End this chapter",
    fields: [
      AREA,
      { as: "date", key: "started_on", label: "Since when?" },
      { as: "date", key: "ended_on", label: "Until when?" },
      {
        as: "pick",
        key: "status",
        label: "Right now it's",
        options: [
          ["active", "Active"],
          ["paused", "Paused"],
          ["archived", "Over"],
        ],
      },
      NOTES,
    ],
  },
  goals: {
    one: "goal",
    name: "title",
    ask: "What do you want to reach?",
    start: { horizon: "medium", status: "active", progress: 0 },
    archive: "Drop this goal",
    fields: [
      { as: "long", key: "why", label: "Why does it matter to you?" },
      AREA,
      { as: "date", key: "target_date", label: "By when?" },
      {
        as: "pick",
        key: "horizon",
        label: "How far away is it?",
        options: [
          ["short", "Weeks"],
          ["medium", "Months"],
          ["long", "Years"],
        ],
      },
      { as: "number", key: "progress", label: "How far along, in percent?", min: 0, max: 100 },
      {
        as: "pick",
        key: "status",
        label: "Right now it's",
        options: [
          ["active", "Active"],
          ["paused", "Paused"],
          ["achieved", "Reached"],
          ["dropped", "Dropped"],
        ],
      },
    ],
  },
  projects: {
    one: "project",
    name: "title",
    ask: "What's the project?",
    start: { status: "active" },
    archive: "Drop this project",
    fields: [
      AREA,
      { as: "goal", key: "goal_id" },
      { as: "date", key: "target_date", label: "By when?" },
      {
        as: "pick",
        key: "status",
        label: "Right now it's",
        options: [
          ["active", "Active"],
          ["paused", "Paused"],
          ["done", "Finished"],
          ["dropped", "Dropped"],
        ],
      },
      NOTES,
    ],
  },
  people: {
    one: "person",
    name: "name",
    ask: "What's their name?",
    start: { contact: {} },
    archive: "Remove from my people",
    fields: [
      { as: "text", key: "relation", label: "Who are they to you?" },
      AREA,
      {
        as: "number",
        key: "desired_contact_days",
        label: "Stay in touch every how many days?",
        min: 1,
        max: 3650,
        hint: "Leave it empty and I won't remind you.",
      },
      { as: "tel", key: "contact.phone", label: "Phone", hint: "With the country code." },
      { as: "tel", key: "contact.whatsapp", label: "WhatsApp, if it's a different number" },
      { as: "email", key: "contact.email", label: "Email" },
      NOTES,
    ],
  },
  habits: {
    one: "habit",
    name: "title",
    ask: "What do you want to do regularly?",
    start: { days: [1, 2, 3, 4, 5, 6, 7], duration_minutes: 30, active: true },
    archive: "Stop this habit",
    fields: [
      { as: "days", key: "days" },
      { as: "time", key: "preferred_time", label: "Best time for it", hint: "Optional." },
      { as: "length", key: "duration_minutes" },
      AREA,
      { as: "switch", key: "active", label: "Keep a place for it in my week" },
    ],
  },
};

const read = (values: Values, key: string): unknown => {
  const [head, tail] = key.split(".") as [string, string?];
  return tail ? ((values[head] ?? {}) as Values)[tail] : values[head];
};
const write = (values: Values, key: string, value: unknown): Values => {
  const [head, tail] = key.split(".") as [string, string?];
  if (!tail) return { ...values, [head]: value };
  const inner = { ...((values[head] ?? {}) as Values) };
  if (value) inner[tail] = value;
  else delete inner[tail];
  return { ...values, [head]: inner };
};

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
  const one = type === "decisions" ? "decision" : KINDS[type].one;
  return (
    <Dialog title={id ? one[0]!.toUpperCase() + one.slice(1) : `New ${one}`} onClose={onClose}>
      <Show query={life}>
        {(data) => {
          const row = id ? (data[type] as { id: string }[]).find((x) => x.id === id) : undefined;
          if (id && !row) return <p className="text-muted">That&apos;s gone, or archived.</p>;
          return type === "decisions" ? (
            <DecisionForm decision={row as Decision | undefined} onClose={onClose} />
          ) : (
            <ThingForm type={type} row={row as Values | undefined} life={data} onClose={onClose} />
          );
        }}
      </Show>
    </Dialog>
  );
}

function ThingForm({
  type,
  row,
  life,
  onClose,
}: {
  type: Exclude<LifeForm, "decisions">;
  row?: Values;
  life: Life;
  onClose: () => void;
}) {
  const kind = KINDS[type];
  const keys = [kind.name, ...new Set(kind.fields.map((f) => f.key.split(".")[0]!))];
  const [start] = useState<Values>(() =>
    Object.fromEntries(keys.map((k) => [k, row?.[k] ?? kind.start[k] ?? null])),
  );
  const [form, setForm] = useState(start);
  const set = (key: string, value: unknown) => setForm((f) => write(f, key, value));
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
    say: "Archived. Nothing is lost.",
    onDone: onClose,
  });
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label={kind.ask}>
        {(p) => (
          <Input
            {...p}
            required
            maxLength={300}
            data-autofocus={!id || undefined}
            value={String(form[kind.name] ?? "")}
            onChange={(e) => set(kind.name, e.target.value)}
          />
        )}
      </Field>
      {kind.fields.map((f) => (
        <One
          key={f.key}
          shape={f}
          value={read(form, f.key)}
          set={(v) => set(f.key, v)}
          life={life}
        />
      ))}
      <Actions>
        <Button type="submit" look="primary" busy={save.isPending}>
          {id ? "Save changes" : `Add ${kind.one}`}
        </Button>
        {id && (
          <Button look="danger" busy={archive.isPending} onClick={() => archive.mutate()}>
            {kind.archive}
          </Button>
        )}
      </Actions>
    </form>
  );
}

function One({
  shape: f,
  value,
  set,
  life,
}: {
  shape: Shape;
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
      return (
        <div className="flex items-center justify-between gap-4">
          <div>
            <p>{f.label}</p>
            {f.hint && <p className="text-caption text-muted">{f.hint}</p>}
          </div>
          <Switch label={f.label} checked={Boolean(value)} onChange={set} />
        </div>
      );
    case "pick":
      return (
        <Field label={f.label}>
          {(p) => (
            <Select {...p} value={String(value)} onChange={(e) => set(e.target.value)}>
              {f.options.map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      );
    case "long":
      return (
        <Field label={f.label} hint={f.hint}>
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={5000}
              value={String(value ?? "")}
              onChange={(e) => set(e.target.value || null)}
            />
          )}
        </Field>
      );
    case "number":
      return (
        <Field label={f.label} hint={f.hint}>
          {(p) => (
            <Input
              {...p}
              type="number"
              inputMode="numeric"
              min={f.min}
              max={f.max}
              value={value === null || value === undefined ? "" : Number(value) / (f.per ?? 1)}
              onChange={(e) =>
                set(
                  e.target.value === "" ? null : Math.round(Number(e.target.value) * (f.per ?? 1)),
                )
              }
            />
          )}
        </Field>
      );
    default:
      return (
        <Field label={f.label} hint={f.hint}>
          {(p) => (
            <Input
              {...p}
              type={f.as}
              value={f.as === "time" ? String(value ?? "").slice(0, 5) : String(value ?? "")}
              onChange={(e) => set(e.target.value || null)}
            />
          )}
        </Field>
      );
  }
}

function DecisionForm({ decision, onClose }: { decision?: Decision; onClose: () => void }) {
  const tz = useTz();
  const [start] = useState(() => ({
    title: decision?.title ?? "",
    context: decision?.context ?? null,
    choice: decision?.choice ?? null,
    reasoning: decision?.reasoning ?? null,
    revisit_at: decision?.revisit_at ?? null,
  }));
  const [form, setForm] = useState(start);
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));
  const options = decision?.options ?? [];
  const save = useAction(
    async () => {
      const diff = changed(start, form);
      const status = form.choice ? ("decided" as const) : ("open" as const);
      if (decision)
        await calls.updateLife("decisions", decision.id, {
          ...diff,
          ...(status !== decision.status ? { status } : {}),
        });
      else await calls.createLife("decisions", { ...form, status });
    },
    {
      refresh: ["life"],
      say: form.choice ? "Decided. I'll remember why." : "Saved. It stays open.",
      onDone: onClose,
    },
  );
  const drop = useAction(() => calls.updateLife("decisions", decision!.id, { status: "dropped" }), {
    refresh: ["life"],
    say: "Dropped.",
    onDone: onClose,
  });
  return (
    <form
      className="space-y-5"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="What's the question?">
        {(p) => (
          <Input
            {...p}
            required
            maxLength={300}
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      {options.length > 0 && (
        <ul className="divide-y divide-line">
          {options.map((o) => (
            <li key={o.name} className="py-3">
              <p className="font-medium">{o.name}</p>
              {o.upside && <p className="text-label text-muted">For: {o.upside}</p>}
              {o.downside && <p className="text-label text-muted">Against: {o.downside}</p>}
              {o.risk && <p className="text-label text-muted">Risk: {o.risk}</p>}
            </li>
          ))}
        </ul>
      )}
      {decision?.recommendation && (
        <p>
          <span className="text-muted">What I&apos;d do: </span>
          {decision.recommendation}
        </p>
      )}
      {!decision && (
        <Field label="What's going on around it?">
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              value={form.context ?? ""}
              onChange={(e) => set({ context: e.target.value || null })}
            />
          )}
        </Field>
      )}
      <Field label="What did you decide?" hint="Leave it empty while it's still open.">
        {(p) => (
          <>
            <Input
              {...p}
              list={`${p.id}-options`}
              value={form.choice ?? ""}
              onChange={(e) => set({ choice: e.target.value || null })}
            />
            <datalist id={`${p.id}-options`}>
              {options.map((o) => (
                <option key={o.name} value={o.name} />
              ))}
            </datalist>
          </>
        )}
      </Field>
      <Field label="Why?" hint="Later you'll be glad you wrote it down.">
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            value={form.reasoning ?? ""}
            onChange={(e) => set({ reasoning: e.target.value || null })}
          />
        )}
      </Field>
      <MomentInput
        label="Look at it again"
        dayOnly
        tz={tz}
        value={form.revisit_at}
        onChange={(v) => set({ revisit_at: v })}
      />
      <Actions>
        <Button type="submit" look="primary" busy={save.isPending}>
          {form.choice ? "Save my decision" : "Keep it open"}
        </Button>
        {decision && decision.status === "open" && (
          <Button look="danger" busy={drop.isPending} onClick={() => drop.mutate()}>
            Drop it
          </Button>
        )}
      </Actions>
    </form>
  );
}
