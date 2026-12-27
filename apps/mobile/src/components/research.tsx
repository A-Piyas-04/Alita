import { type Research as Found, ago, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Linking, View } from "react-native";
import { calls, useAction } from "@/lib/data";
import { Show } from "./show";
import { T } from "./text";
import { Button, Empty, Field, Input, Item, List, Section } from "./ui";

export function Research({ enabled }: { enabled: boolean }) {
  const [question, setQuestion] = useState("");
  const list = useQuery({ queryKey: keys.research, queryFn: calls.research });
  const ask = useAction(() => calls.askResearch(question.trim()), {
    refresh: ["research"],
    say: "On it. I'll tell you when I have something.",
    onDone: () => setQuestion(""),
  });
  return (
    <Section title="Look something up">
      <View style={{ gap: 12, alignItems: "flex-start", paddingBottom: 16 }}>
        <View style={{ alignSelf: "stretch" }}>
          <Field label="Your question" hint="Paste links too, if you have some I should read.">
            <Input
              accessibilityLabel="Your question"
              maxLength={500}
              editable={enabled}
              value={question}
              onChangeText={setQuestion}
            />
          </Field>
        </View>
        <Button
          disabled={!enabled || question.trim().length < 3}
          busy={ask.isPending}
          onPress={() => ask.mutate()}
        >
          Look it up
        </Button>
      </View>
      <Show query={list}>
        {(items) =>
          items.length ? (
            <List>
              {items.map((r) => (
                <Answer key={r.id} item={r} />
              ))}
            </List>
          ) : (
            <Empty>
              Nothing looked up yet. I work on it in the background and cite what I read.
            </Empty>
          )
        }
      </Show>
    </Section>
  );
}

const WAIT = {
  queued: "Waiting its turn",
  running: "Reading",
  failed: "I couldn't find a good answer. Try other words, or give me a link.",
};

function Answer({ item: r }: { item: Found }) {
  const number = new Map(r.sources.map((s, i) => [s.id, i + 1]));
  return (
    <Item style={{ paddingVertical: 16, gap: 8 }}>
      <View>
        <T weight="500">{r.question}</T>
        <T size="label" tone="faint" num>
          {ago(r.created_at)}
        </T>
      </View>
      {r.status !== "done" ? (
        <T tone="muted">{WAIT[r.status]}</T>
      ) : (
        <>
          {r.limited && (
            <T size="label" tone="warning">
              Limited sources
            </T>
          )}
          {r.summary && <T>{r.summary}</T>}
          {r.findings.map((f, i) => (
            <T key={i}>
              {"•  "}
              {f.claim}{" "}
              <T size="caption" tone="muted" num>
                [{f.source_ids.map((s) => number.get(s)).join(", ")}]
              </T>
            </T>
          ))}
          {r.sources.map((s) => (
            <T
              key={s.id}
              size="label"
              accessibilityRole="link"
              // Room for a finger, without spreading the list out.
              style={{ textDecorationLine: "underline", paddingVertical: 8 }}
              onPress={() => /^https?:\/\//.test(s.url) && void Linking.openURL(s.url)}
            >
              {number.get(s.id)}. {s.title}
            </T>
          ))}
        </>
      )}
    </Item>
  );
}
