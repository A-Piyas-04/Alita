import { MEMORY_KINDS, type Memory, type MemoryIn, changed, keys, when } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { calls, useAction, useLife, useTz } from "@/lib/data";
import { useColors } from "@/lib/theme";
import { PickOne, Select } from "../form";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { Button, Field, Input, Stack, Toggle, Wrap } from "../ui";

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
    <Sheet title={id ? "What I remember" : "Remember something"} onClose={onClose}>
      {id ? (
        <Show query={memory}>{(m) => <MemoryForm key={m.id} memory={m} onClose={onClose} />}</Show>
      ) : (
        <MemoryForm draft={draft} onClose={onClose} />
      )}
    </Sheet>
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
  const c = useColors();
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
  const ruled = { borderTopWidth: 1, borderColor: c.border, paddingTop: 16 };
  return (
    <Stack>
      <Field label="In one sentence">
        <Input
          long
          accessibilityLabel="In one sentence"
          maxLength={2000}
          value={form.content}
          onChangeText={(content) => set({ content })}
        />
      </Field>
      <Select
        label="What kind of thing is it?"
        value={form.kind ?? "fact"}
        onChange={(kind) => set({ kind })}
        options={MEMORY_KINDS.map((k) => ({ value: k.value, label: k.one }))}
      />
      <PickOne
        label="Is it about someone?"
        none="No one in particular"
        value={form.person_id}
        onChange={(v) => set({ person_id: v })}
        options={people}
      />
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
        <View style={ruled}>
          <T size="label" tone="muted">
            From what you said{memory.source_at ? `, ${when(memory.source_at, tz)}` : ""}
          </T>
          <T style={{ marginTop: 4 }}>“{memory.source_text}”</T>
        </View>
      )}
      {sure ? (
        <Stack gap={12} style={ruled}>
          <T accessibilityLiveRegion="polite">This deletes it for good. There’s no undo.</T>
          <Wrap>
            <Button look="danger" busy={remove.isPending} onPress={() => remove.mutate()}>
              Delete it for good
            </Button>
            <Button onPress={() => setSure(false)}>Keep it</Button>
          </Wrap>
        </Stack>
      ) : (
        <Wrap>
          <Button
            look="primary"
            disabled={!form.content.trim()}
            busy={save.isPending}
            onPress={() => save.mutate()}
          >
            {memory ? "Save changes" : "Remember this"}
          </Button>
          {memory && (
            <Button look="danger" onPress={() => setSure(true)}>
              Delete
            </Button>
          )}
        </Wrap>
      )}
    </Stack>
  );
}
