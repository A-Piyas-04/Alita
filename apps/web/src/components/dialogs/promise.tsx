"use client";

import {
  type Commitment,
  type CommitmentIn,
  type PlanOption,
  changed,
  when,
  midSentence,
} from "@alita/api-client";
import { useState } from "react";
import { useAsk, useRecover } from "@/lib/ask";
import { calls, useAction, useLife, useOpenTasks, usePromises, useTz } from "@/lib/data";
import { Actions, MomentInput, PickOne } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Input, Select } from "../ui";
import { useDialog } from "./context";

const AFTER = ["commitments", "today", "planner", "insights"] as const;

export function PromiseDialog({ id, onClose }: { id?: string; onClose: () => void }) {
  const promises = usePromises();
  return (
    <Dialog title={id ? "Promise" : "New promise"} onClose={onClose}>
      {id ? (
        <Show query={promises}>
          {(all) => {
            const found = all.find((c) => c.id === id);
            return found ? (
              <>
                <Standing promise={found} onClose={onClose} />
                <PromiseForm key={found.id} promise={found} onClose={onClose} />
              </>
            ) : (
              <p className="text-muted">That promise is closed or gone.</p>
            );
          }}
        </Show>
      ) : (
        <PromiseForm onClose={onClose} />
      )}
    </Dialog>
  );
}

/** What was agreed, and what can be done about it. The date only moves when they agree. */
function Standing({ promise, onClose }: { promise: Commitment; onClose: () => void }) {
  const tz = useTz();
  const open = useDialog();
  const ask = useAsk();
  const recover = useRecover();
  const [agreed, setAgreed] = useState<string | null>(promise.proposed_due_at);
  const [asking, setAsking] = useState(false);
  const [left, setLeft] = useState<{ message: string; options: PlanOption[] } | null>(null);
  const who = promise.who ?? "They";
  const mine = promise.direction === "i_owe";
  const done = useAction(() => calls.updateCommitment(promise.id, { status: "fulfilled" }), {
    refresh: AFTER,
    say: "Good. That promise is closed.",
    onDone: onClose,
  });
  const yes = useAction(() => calls.theyAgreed(promise.id, agreed!), {
    refresh: AFTER,
    say: "The new date is agreed.",
    onDone: onClose,
  });
  const no = useAction(() => calls.theySaidNo(promise.id), {
    refresh: AFTER,
    onDone: setLeft,
  });
  if (promise.status === "fulfilled" || promise.status === "cancelled")
    return (
      <p className="mb-6 text-muted">
        {promise.status === "fulfilled" ? "Delivered." : "No longer promised."}
      </p>
    );
  const choose = (o: PlanOption) => {
    if (o.kind === "recover") return recover.mutate({ promise: promise.id });
    if (o.kind === "shorten" && promise.task_id) return open({ kind: "task", id: promise.task_id });
    onClose();
    const to = promise.who ?? "the other person";
    ask(
      o.kind === "cancel"
        ? `Write to ${to} that I can't do "${promise.title}".`
        : `Write to ${to} and offer a different date for "${promise.title}": `,
    );
  };
  return (
    <div className="mb-6 space-y-4">
      <p className="num">
        {promise.promised_due_at
          ? `Agreed for ${midSentence(when(promise.promised_due_at, tz))}.`
          : "No date agreed."}
        {promise.proposed_due_at && (
          <span className="text-muted">
            {" "}
            You offered {midSentence(when(promise.proposed_due_at, tz))}. Until {who} agrees, the
            old date stands.
          </span>
        )}
      </p>
      {left ? (
        <div className="space-y-3">
          <p>{left.message}</p>
          <div className="flex flex-wrap gap-2">
            {left.options.map((o) => (
              <Button key={o.kind} small busy={recover.isPending} onClick={() => choose(o)}>
                {o.label}
              </Button>
            ))}
          </div>
        </div>
      ) : asking ? (
        <div className="space-y-4">
          <MomentInput
            label="Which date did they agree to?"
            dayOnly
            tz={tz}
            value={agreed}
            onChange={setAgreed}
          />
          <Button
            look="primary"
            disabled={!agreed}
            busy={yes.isPending}
            onClick={() => yes.mutate()}
          >
            They agreed to this date
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button small look="primary" busy={done.isPending} onClick={() => done.mutate()}>
            {mine ? "It's delivered" : "I have it"}
          </Button>
          <Button small onClick={() => setAsking(true)}>
            They agreed to a new date
          </Button>
          {promise.status === "renegotiating" && (
            <Button small busy={no.isPending} onClick={() => no.mutate()}>
              They said no
            </Button>
          )}
          {mine && promise.task_id && (
            <Button
              small
              busy={recover.isPending}
              onClick={() => recover.mutate({ promise: promise.id })}
            >
              I can&apos;t make it
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function PromiseForm({ promise, onClose }: { promise?: Commitment; onClose: () => void }) {
  const tz = useTz();
  const people = (useLife().data?.people ?? []).filter((p) => !p.archived_at);
  const tasks = useOpenTasks().data ?? [];
  const [start] = useState<CommitmentIn>(() => ({
    title: promise?.title ?? "",
    direction: promise?.direction ?? "i_owe",
    person_id: promise?.person_id ?? null,
    counterparty: promise?.counterparty ?? null,
    task_id: promise?.task_id ?? null,
    promised_due_at: promise?.promised_due_at ?? null,
  }));
  const [form, setForm] = useState(start);
  const set = (patch: Partial<CommitmentIn>) => setForm((f) => ({ ...f, ...patch }));
  const save = useAction(
    () =>
      promise
        ? calls.updateCommitment(promise.id, changed<CommitmentIn>(start, form))
        : calls.createCommitment(form),
    {
      refresh: AFTER,
      say: promise ? "Saved." : "Got it. I'll watch this one.",
      onDone: onClose,
    },
  );
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="Who promised?">
        {(p) => (
          <Select
            {...p}
            value={form.direction}
            onChange={(e) => set({ direction: e.target.value as "i_owe" | "they_owe" })}
          >
            <option value="i_owe">I promised someone</option>
            <option value="they_owe">Someone promised me</option>
          </Select>
        )}
      </Field>
      <Field label="What was promised?">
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
      <PickOne
        label={form.direction === "i_owe" ? "To whom?" : "By whom?"}
        none="Someone not in my list"
        value={form.person_id}
        onChange={(v) => set({ person_id: v })}
        options={people}
      />
      {!form.person_id && (
        <Field label="Their name">
          {(p) => (
            <Input
              {...p}
              value={form.counterparty ?? ""}
              onChange={(e) => set({ counterparty: e.target.value || null })}
            />
          )}
        </Field>
      )}
      {!promise && (
        <MomentInput
          label="Agreed for"
          dayOnly
          tz={tz}
          value={form.promised_due_at}
          onChange={(v) => set({ promised_due_at: v })}
          hint="Once it's set, this only changes when they agree to another date."
        />
      )}
      {form.direction === "i_owe" && (
        <PickOne
          label="The work behind it"
          none="No task linked"
          value={form.task_id}
          onChange={(v) => set({ task_id: v })}
          options={tasks.map((t) => ({ id: t.id, name: t.title }))}
          hint="Linked to a task, I can warn you before it's late."
        />
      )}
      <Actions>
        <Button type="submit" look={promise ? "quiet" : "primary"} busy={save.isPending}>
          {promise ? "Save changes" : "Add promise"}
        </Button>
      </Actions>
    </form>
  );
}
