"use client";

import {
  MEMORY_KINDS,
  type Memory,
  type MemoryIn,
  type MemoryKind,
  changed,
  keys,
  when,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { calls, useAction, useLife, useTz } from "@/lib/data";
import { Actions, PickOne } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Select, Switch, Textarea } from "../ui";

export function MemoryDialog({
  id,
  draft,
  onClose,
}: {
  id?: string;
  draft?: Partial<MemoryIn>;
  onClose: () => void;
}) {
  const memory = useQuery({
    queryKey: [...keys.memories, id],
    queryFn: () => calls.memory(id!),
    enabled: Boolean(id),
  });
  return (
    <Dialog title={id ? "What I remember" : "Remember something"} onClose={onClose}>
      {id ? (
        <Show query={memory}>{(m) => <MemoryForm key={m.id} memory={m} onClose={onClose} />}</Show>
      ) : (
        <MemoryForm draft={draft} onClose={onClose} />
      )}
    </Dialog>
  );
}

function MemoryForm({
  memory,
  draft,
  onClose,
}: {
  memory?: Memory;
  draft?: Partial<MemoryIn>;
  onClose: () => void;
}) {
  const tz = useTz();
  const people = (useLife().data?.people ?? []).filter((p) => !p.archived_at);
  const from = memory ?? draft ?? {};
  const [start] = useState<MemoryIn>(() => ({
    content: from.content ?? "",
    kind: from.kind ?? "fact",
    sensitivity: from.sensitivity ?? "normal",
    pinned: from.pinned ?? false,
    person_id: from.person_id ?? null,
  }));
  const [form, setForm] = useState(start);
  const [sure, setSure] = useState(false);
  const set = (patch: Partial<MemoryIn>) => setForm((f) => ({ ...f, ...patch }));
  const save = useAction(
    () =>
      memory
        ? calls.updateMemory(memory.id, changed<MemoryIn>(start, form))
        : calls.createMemory(form),
    { refresh: ["memories"], say: memory ? "Corrected." : "I'll remember that.", onDone: onClose },
  );
  const remove = useAction(async () => memory && calls.deleteMemory(memory.id), {
    refresh: ["memories"],
    say: "Forgotten for good.",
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
      <Field label="In one sentence">
        {(p) => (
          <Textarea
            {...p}
            rows={3}
            required
            maxLength={2000}
            value={form.content}
            onChange={(e) => set({ content: e.target.value })}
          />
        )}
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="What kind of thing is it?">
          {(p) => (
            <Select
              {...p}
              value={form.kind}
              onChange={(e) => set({ kind: e.target.value as MemoryKind })}
            >
              {MEMORY_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.one}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <PickOne
          label="Is it about someone?"
          none="No one in particular"
          value={form.person_id}
          onChange={(v) => set({ person_id: v })}
          options={people}
        />
      </div>
      <Toggle
        label="Keep it private"
        hint="Private memories never go to the AI, so I can't use them in answers."
        on={form.sensitivity === "private"}
        set={(on) => set({ sensitivity: on ? "private" : "normal" })}
      />
      <Toggle
        label="Pin it"
        hint="I always keep pinned memories in mind, and ask before changing them."
        on={Boolean(form.pinned)}
        set={(on) => set({ pinned: on })}
      />
      {memory?.source_text && (
        <div className="border-t border-line pt-4">
          <p className="text-label text-muted">
            From what you said{memory.source_at ? `, ${when(memory.source_at, tz)}` : ""}
          </p>
          <blockquote className="mt-1 max-h-40 overflow-y-auto">“{memory.source_text}”</blockquote>
        </div>
      )}
      {sure ? (
        <div role="alert" className="space-y-3 border-t border-line pt-4">
          <p>This deletes it for good. There&apos;s no undo.</p>
          <div className="flex flex-wrap gap-2">
            <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
              Delete it for good
            </Button>
            <Button onClick={() => setSure(false)}>Keep it</Button>
          </div>
        </div>
      ) : (
        <Actions>
          <Button type="submit" look="primary" busy={save.isPending}>
            {memory ? "Save changes" : "Remember this"}
          </Button>
          {memory && (
            <Button look="danger" onClick={() => setSure(true)}>
              Delete
            </Button>
          )}
        </Actions>
      )}
    </form>
  );
}

const Toggle = ({
  label,
  hint,
  on,
  set,
}: {
  label: string;
  hint: string;
  on: boolean;
  set: (on: boolean) => void;
}) => (
  <div className="flex items-center justify-between gap-4">
    <div>
      <p>{label}</p>
      <p className="text-caption text-muted">{hint}</p>
    </div>
    <Switch label={label} checked={on} onChange={set} />
  </div>
);
