import { type Decision, changed } from "@alita/api-client";
import { useState } from "react";
import { calls, useAction, useTz } from "@/lib/data";
import { MomentInput } from "../form";
import { T } from "../text";
import { Button, Field, Input, Item, List, Stack, Wrap } from "../ui";

export function DecisionForm({ decision, onClose }: { decision?: Decision; onClose: () => void }) {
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
    <Stack gap={20}>
      <Field label="What's the question?">
        <Input
          accessibilityLabel="What's the question?"
          maxLength={300}
          value={form.title}
          onChangeText={(title) => set({ title })}
        />
      </Field>
      {options.length > 0 && (
        <List>
          {options.map((o) => (
            <Item key={o.name} style={{ paddingVertical: 12, gap: 2 }}>
              <T weight="500">{o.name}</T>
              {(
                [
                  ["For", o.upside],
                  ["Against", o.downside],
                  ["Risk", o.risk],
                ] as const
              ).map(
                ([word, text]) =>
                  text && (
                    <T key={word} size="label" tone="muted">
                      {word}: {text}
                    </T>
                  ),
              )}
              <Wrap style={{ paddingTop: 4 }}>
                <Button small onPress={() => set({ choice: o.name })}>
                  Choose this
                </Button>
              </Wrap>
            </Item>
          ))}
        </List>
      )}
      {decision?.recommendation && (
        <T>
          <T tone="muted">What I’d do: </T>
          {decision.recommendation}
        </T>
      )}
      {!decision && (
        <Field label="What's going on around it?">
          <Input
            long
            accessibilityLabel="What's going on around it?"
            value={form.context ?? ""}
            onChangeText={(v) => set({ context: v || null })}
          />
        </Field>
      )}
      <Field label="What did you decide?" hint="Leave it empty while it's still open.">
        <Input
          accessibilityLabel="What did you decide?"
          value={form.choice ?? ""}
          onChangeText={(v) => set({ choice: v || null })}
        />
      </Field>
      <Field label="Why?" hint="Later you'll be glad you wrote it down.">
        <Input
          long
          accessibilityLabel="Why?"
          value={form.reasoning ?? ""}
          onChangeText={(v) => set({ reasoning: v || null })}
        />
      </Field>
      <MomentInput
        label="Look at it again"
        dayOnly
        tz={tz}
        value={form.revisit_at}
        onChange={(v) => set({ revisit_at: v })}
      />
      <Wrap>
        <Button
          look="primary"
          disabled={!form.title.trim()}
          busy={save.isPending}
          onPress={() => save.mutate()}
        >
          {form.choice ? "Save my decision" : "Keep it open"}
        </Button>
        {decision?.status === "open" && (
          <Button look="danger" busy={drop.isPending} onPress={() => drop.mutate()}>
            Drop it
          </Button>
        )}
      </Wrap>
    </Stack>
  );
}
