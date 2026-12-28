"use client";

import {
  MEMORY_KINDS,
  type Memory,
  type MemoryKind,
  keys,
  relativeDay,
  midSentence,
} from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Lock, Pin, Plus } from "lucide-react";
import { useDeferredValue, useState } from "react";
import { useDialog } from "@/components/dialogs/context";
import { Back, Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, Empty, Input, PageTitle, Section, Select, Rows } from "@/components/ui";
import { calls, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";

export function MemoryScreen() {
  useOpenFromLink();
  const open = useDialog();
  const [typed, setTyped] = useState("");
  const [kind, setKind] = useState<MemoryKind | "">("");
  const [searched, setSearched] = useState("");
  const q = useDeferredValue(searched);
  const list = useQuery({
    queryKey: [...keys.memories, "list", q, kind],
    queryFn: () => calls.memories(q, kind || undefined),
    placeholderData: keepPreviousData,
  });
  return (
    <Page>
      <Back href="/profile" small>
        More
      </Back>
      <PageTitle
        action={
          <Button onClick={() => open({ kind: "memory" })}>
            <Plus size={18} aria-hidden /> Remember something
          </Button>
        }
      >
        Memory
      </PageTitle>
      <form
        role="search"
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSearched(typed.trim());
        }}
      >
        <div className="min-w-52 flex-1">
          <Input
            type="search"
            aria-label="Search what I remember"
            placeholder="Search what I remember"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              if (!e.target.value) setSearched("");
            }}
          />
        </div>
        <div className="w-44 grow sm:grow-0">
          <Select
            aria-label="Kind of memory"
            value={kind}
            onChange={(e) => setKind(e.target.value as MemoryKind | "")}
          >
            <option value="">Everything</option>
            {MEMORY_KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </Select>
        </div>
        <Button type="submit">Search</Button>
      </form>
      <p className="mt-4 mb-8 max-w-prose text-label text-muted">
        When you talk to me, I send the memories that matter for that message to Google&apos;s
        Gemini. Private ones never leave your own database.
      </p>
      <Show query={list} lines={6} label="Loading memories">
        {(all) => {
          if (!all.length)
            return q || kind ? (
              <Empty>Nothing about that. Try other words.</Empty>
            ) : (
              <Empty>
                I don&apos;t know much yet. Talk to me, and what matters ends up here for you to
                check.
              </Empty>
            );
          if (q) return <List items={all} />;
          return (
            <div className="space-y-8">
              {MEMORY_KINDS.map((k) => {
                const items = all.filter((m) => m.kind === k.value);
                return (
                  items.length > 0 && (
                    <Section key={k.value} title={k.label}>
                      <List items={items} />
                    </Section>
                  )
                );
              })}
            </div>
          );
        }}
      </Show>
    </Page>
  );
}

function List({ items }: { items: Memory[] }) {
  const tz = useTz();
  const open = useDialog();
  return (
    <Rows>
      {items.map((m) => (
        <li key={m.id}>
          <button
            type="button"
            onClick={() => open({ kind: "memory", id: m.id })}
            className="flex min-h-16 w-full items-start gap-3 py-3 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block wrap-anywhere">{m.content}</span>
              <span className="num text-label text-faint">
                {m.source_message_id ? "You told me" : "You added this"},{" "}
                {midSentence(relativeDay(m.source_at ?? m.created_at, tz))}
              </span>
            </span>
            {m.pinned && (
              <Pin size={14} role="img" aria-label="Pinned" className="mt-1.5 text-muted" />
            )}
            {m.sensitivity === "private" && (
              <Lock size={14} role="img" aria-label="Private" className="mt-1.5 text-muted" />
            )}
          </button>
        </li>
      ))}
    </Rows>
  );
}
