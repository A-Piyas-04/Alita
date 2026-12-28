"use client";

import {
  type Decision,
  type Life,
  type LifeKind,
  type LifeKinds,
  LIFE_FORMS,
  type LifeForm,
  type LifeShape,
  type LifeValues,
  REPEAT_DAYS,
  changed,
  lifeRow,
  lifeStart,
  readValue,
  writeValue,
} from "@alita/api-client";
import { useState } from "react";
import { calls, useAction, useLife, useTz } from "@/lib/data";
import { Actions, AreaSelect, Chips, DurationSelect, MomentInput, PickOne } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Input, Select, Switch, Textarea } from "../ui";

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
    <Dialog title={id ? one[0]!.toUpperCase() + one.slice(1) : `New ${one}`} onClose={onClose}>
      <Show query={life}>
        {(data) => {
          const row =
            type === "decisions"
              ? data.decisions.find((d) => d.id === id)
              : lifeRow(data, type, id);
          if (id && !row) return <p className="text-muted">That&apos;s gone, or archived.</p>;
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
      return (
        <Field label={f.label} hint={f.hint}>
          {(p) => (
            <>
              <Input
                {...p}
                required
                maxLength={300}
                list={`${p.id}-roles`}
                value={String(value ?? "")}
                onChange={(e) => set(e.target.value || null)}
              />
              <datalist id={`${p.id}-roles`}>
                {life.responsibilities
                  .filter((r) => r.status !== "archived")
                  .map((r) => (
                    <option key={r.id} value={r.title} />
                  ))}
              </datalist>
            </>
          )}
        </Field>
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
  const drop = useAction(
    async () => decision && calls.updateLife("decisions", decision.id, { status: "dropped" }),
    {
      refresh: ["life"],
      say: "Dropped.",
      onDone: onClose,
    },
  );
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
        <ul className="grooves">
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
