import {
  type Commitment,
  type CommitmentIn,
  type PlanOption,
  changed,
  midSentence,
  when,
} from "@alita/api-client";
import { useState } from "react";
import { ask, useRecover } from "@/lib/ask";
import { calls, useAction, useLife, useOpenTasks, usePromises, useTz } from "@/lib/data";
import { MomentInput, PickOne, Select } from "../form";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { Button, Field, Input, Stack, Wrap } from "../ui";
import { useDialog } from "./context";

const AFTER = ["commitments", "today", "planner", "insights"] as const;

export function PromiseDialog({ id, onClose }: { id?: string; onClose: () => void }) {
  const promises = usePromises();
  return (
    <Sheet title={id ? "Promise" : "New promise"} onClose={onClose}>
      {id ? (
        <Show query={promises}>
          {(all) => {
            const found = all.find((c) => c.id === id);
            return found ? (
              <Stack gap={24}>
                <Standing promise={found} onClose={onClose} />
                <PromiseForm key={found.id} promise={found} onClose={onClose} />
              </Stack>
            ) : (
              <T tone="muted">That promise is closed or gone.</T>
            );
          }}
        </Show>
      ) : (
        <PromiseForm onClose={onClose} />
      )}
    </Sheet>
  );
}

/** What was agreed, and what can be done about it. The date only moves when they agree. */
function Standing({ promise, onClose }: { promise: Commitment; onClose: () => void }) {
  const tz = useTz();
  const open = useDialog();
  const recover = useRecover();
  const [agreed, setAgreed] = useState<string | null>(promise.proposed_due_at);
  const [asking, setAsking] = useState(false);
  const [left, setLeft] = useState<{ message: string; options: PlanOption[] } | null>(null);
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
  const no = useAction(() => calls.theySaidNo(promise.id), { refresh: AFTER, onDone: setLeft });
  if (promise.status === "fulfilled" || promise.status === "cancelled")
    return (
      <T tone="muted">{promise.status === "fulfilled" ? "Delivered." : "No longer promised."}</T>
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
    <Stack>
      <T num>
        {promise.promised_due_at
          ? `Agreed for ${midSentence(when(promise.promised_due_at, tz))}.`
          : "No date agreed."}
        {promise.proposed_due_at && (
          <T tone="muted" num>
            {` You offered ${midSentence(when(promise.proposed_due_at, tz))}. Until ${promise.who ?? "they"} agree${promise.who ? "s" : ""}, the old date stands.`}
          </T>
        )}
      </T>
      {left ? (
        <Stack gap={12}>
          <T>{left.message}</T>
          <Wrap>
            {left.options.map((o) => (
              <Button key={o.kind} small busy={recover.isPending} onPress={() => choose(o)}>
                {o.label}
              </Button>
            ))}
          </Wrap>
        </Stack>
      ) : asking ? (
        <Stack style={{ alignItems: "stretch" }}>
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
            onPress={() => yes.mutate()}
          >
            They agreed to this date
          </Button>
        </Stack>
      ) : (
        <Wrap>
          <Button small look="primary" busy={done.isPending} onPress={() => done.mutate()}>
            {mine ? "It's delivered" : "I have it"}
          </Button>
          <Button small onPress={() => setAsking(true)}>
            They agreed to a new date
          </Button>
          {promise.status === "renegotiating" && (
            <Button small busy={no.isPending} onPress={() => no.mutate()}>
              They said no
            </Button>
          )}
          {mine && promise.task_id && (
            <Button
              small
              busy={recover.isPending}
              onPress={() => recover.mutate({ promise: promise.id })}
            >
              I can’t make it
            </Button>
          )}
        </Wrap>
      )}
    </Stack>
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
    <Stack>
      <Select
        label="Who promised?"
        value={form.direction ?? "i_owe"}
        onChange={(direction) => set({ direction })}
        options={[
          { value: "i_owe", label: "I promised someone" },
          { value: "they_owe", label: "Someone promised me" },
        ]}
      />
      <Field label="What was promised?">
        <Input
          accessibilityLabel="What was promised?"
          maxLength={300}
          value={form.title}
          onChangeText={(title) => set({ title })}
        />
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
          <Input
            accessibilityLabel="Their name"
            value={form.counterparty ?? ""}
            onChangeText={(v) => set({ counterparty: v || null })}
          />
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
      <Wrap>
        <Button
          look={promise ? "quiet" : "primary"}
          disabled={!form.title.trim()}
          busy={save.isPending}
          onPress={() => save.mutate()}
        >
          {promise ? "Save changes" : "Add promise"}
        </Button>
      </Wrap>
    </Stack>
  );
}
