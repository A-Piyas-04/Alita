import {
  MEMORY_KINDS,
  type Memory,
  type MemoryKind,
  keys,
  midSentence,
  relativeDay,
} from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Lock, Pin, Plus, Search } from "@/components/icons";
import { useState } from "react";
import { View } from "react-native";
import { useDialog } from "@/components/dialogs/context";
import { Select } from "@/components/form";
import { Page, Title } from "@/components/page";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Empty, IconButton, Input, Item, List, RowButton, Section } from "@/components/ui";
import { calls, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useColors } from "@/lib/theme";

export function MemoryScreen() {
  useOpenFromLink();
  const open = useDialog();
  const [typed, setTyped] = useState("");
  const [kind, setKind] = useState<MemoryKind | "">("");
  const [q, setQ] = useState("");
  const list = useQuery({
    queryKey: [...keys.memories, "list", q, kind],
    queryFn: () => calls.memories(q, kind || undefined),
    placeholderData: keepPreviousData,
  });
  const search = () => setQ(typed.trim());
  return (
    <Page nested>
      <Title
        nested
        action={
          <Button
            small
            icon={Plus}
            label="Remember something"
            onPress={() => open({ kind: "memory" })}
          >
            Remember
          </Button>
        }
      >
        Memory
      </Title>
      <View style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Input
              accessibilityLabel="Search what I remember"
              placeholder="Search what I remember"
              returnKeyType="search"
              value={typed}
              onChangeText={(v) => {
                setTyped(v);
                if (!v) setQ("");
              }}
              onSubmitEditing={search}
            />
          </View>
          <IconButton icon={Search} label="Search" tone="text" onPress={search} />
        </View>
        <Select<MemoryKind | "">
          bare
          label="Kind of memory"
          value={kind}
          onChange={setKind}
          options={[
            { value: "", label: "Everything" },
            ...MEMORY_KINDS.map((k) => ({ value: k.value, label: k.label })),
          ]}
        />
      </View>
      <T size="label" tone="muted" style={{ marginTop: 16, marginBottom: 28 }}>
        When you talk to me, I send the memories that matter for that message to Google’s Gemini.
        Private ones never leave your own database.
      </T>
      <Show query={list} lines={6} label="Loading memories">
        {(all) => {
          if (!all.length)
            return (
              <Empty>
                {q || kind
                  ? "Nothing about that. Try other words."
                  : "I don't know much yet. Talk to me, and what matters ends up here for you to check."}
              </Empty>
            );
          if (q) return <Memories items={all} />;
          return (
            <View style={{ gap: 28 }}>
              {MEMORY_KINDS.map((k) => {
                const items = all.filter((m) => m.kind === k.value);
                return (
                  items.length > 0 && (
                    <Section key={k.value} title={k.label}>
                      <Memories items={items} />
                    </Section>
                  )
                );
              })}
            </View>
          );
        }}
      </Show>
    </Page>
  );
}

function Memories({ items }: { items: Memory[] }) {
  const c = useColors();
  const tz = useTz();
  const open = useDialog();
  return (
    <List>
      {items.map((m) => {
        const secret = m.sensitivity === "private";
        const from = `${m.source_message_id ? "You told me" : "You added this"}, ${midSentence(relativeDay(m.source_at ?? m.created_at, tz))}`;
        return (
          <Item key={m.id}>
            <RowButton
              label={[m.content, from, m.pinned && "Pinned", secret && "Private"]
                .filter(Boolean)
                .join(". ")}
              onPress={() => open({ kind: "memory", id: m.id })}
            >
              <View style={{ flexDirection: "row", gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <T>{m.content}</T>
                  <T size="label" tone="faint" num>
                    {from}
                  </T>
                </View>
                {m.pinned && <Pin size={14} color={c.textMuted} style={{ marginTop: 5 }} />}
                {secret && <Lock size={14} color={c.textMuted} style={{ marginTop: 5 }} />}
              </View>
            </RowButton>
          </Item>
        );
      })}
    </List>
  );
}
