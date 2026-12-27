"use client";

import { type Research as Item, ago, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { calls, useAction } from "@/lib/data";
import { Show } from "./show";
import { Button, Empty, Field, Input, Section } from "./ui";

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
      <form
        className="mb-4 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          ask.mutate();
        }}
      >
        <div className="min-w-60 flex-1">
          <Field label="Your question" hint="Paste links too, if you have some I should read.">
            {(p) => (
              <Input
                {...p}
                required
                minLength={3}
                maxLength={500}
                disabled={!enabled}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
              />
            )}
          </Field>
        </div>
        <Button type="submit" className="mb-6" disabled={!enabled} busy={ask.isPending}>
          Look it up
        </Button>
      </form>
      <Show query={list}>
        {(items) =>
          items.length ? (
            <ul className="divide-y divide-line border-y border-line">
              {items.map((r) => (
                <Answer key={r.id} item={r} />
              ))}
            </ul>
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

function Answer({ item: r }: { item: Item }) {
  const number = new Map(r.sources.map((s, i) => [s.id, i + 1]));
  return (
    <li className="py-4">
      <p className="font-medium">{r.question}</p>
      <p className="num text-label text-faint">{ago(r.created_at)}</p>
      {r.status !== "done" ? (
        <p className="mt-1 text-muted">{WAIT[r.status]}</p>
      ) : (
        <div className="mt-2 space-y-3">
          {r.limited && <p className="text-label text-warning">Limited sources</p>}
          {r.summary && <p>{r.summary}</p>}
          <ul className="list-disc space-y-1 pl-5">
            {r.findings.map((f, i) => (
              <li key={i}>
                {f.claim}{" "}
                <span className="num text-caption text-muted">
                  [{f.source_ids.map((s) => number.get(s)).join(", ")}]
                </span>
              </li>
            ))}
          </ul>
          <ol className="space-y-1 text-label">
            {r.sources.map((s) => (
              <li key={s.id} className="flex gap-2">
                <span className="num text-muted">{number.get(s.id)}.</span>
                <a
                  href={/^https?:\/\//.test(s.url) ? s.url : undefined}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="underline underline-offset-4 wrap-anywhere"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ol>
        </div>
      )}
    </li>
  );
}
