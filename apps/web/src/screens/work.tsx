"use client";

import { type Work, goesOn, isUnderWay, keys, sentence, workWords } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { CalendarClock, Check, CircleAlert, CircleStop, Pause, Plus, Zap } from "lucide-react";
import { useDialog } from "@/components/dialogs/context";
import { Orbit } from "@/components/orbit";
import { Back, Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, Empty, PageTitle, Rows, Section, cx } from "@/components/ui";
import { useAsk } from "@/lib/ask";
import { calls, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";

/** What she does while nobody watches: now, again and again, and what came of it. */
export function WorkScreen() {
  useOpenFromLink();
  const ask = useAsk();
  const open = useDialog();
  const list = useQuery({ queryKey: keys.work, queryFn: calls.works });
  return (
    <Page>
      <Back href="/profile" small>
        More
      </Back>
      <PageTitle
        action={
          <Button onClick={() => open({ kind: "work" })}>
            <Plus size={18} aria-hidden /> Hand me work
          </Button>
        }
      >
        Work
      </PageTitle>
      <Show query={list} lines={6} label="Loading my work">
        {(all) => {
          const on = all.filter((w) => goesOn(w) || isUnderWay(w.recent[0]));
          const over = all.filter((w) => !on.includes(w));
          if (!all.length)
            return (
              <Empty
                action={
                  <Button onClick={() => ask("Every Monday at 8, look up ")}>Ask in chat</Button>
                }
              >
                Give me something that takes a while: a report, a comparison, news every Monday. I
                do it on my own and bring you the result, also when the app is closed.
              </Empty>
            );
          return (
            <div className="space-y-8">
              {on.length > 0 && (
                <Section title="Going on">
                  <List works={on} />
                </Section>
              )}
              {over.length > 0 && (
                <Section title="Over">
                  <List works={over} />
                </Section>
              )}
            </div>
          );
        }}
      </Show>
    </Page>
  );
}

function List({ works }: { works: Work[] }) {
  const tz = useTz();
  const open = useDialog();
  return (
    <Rows>
      {works.map((w) => {
        const last = w.recent[0];
        const asks = last?.steps.some((s) => s.status === "asking") && isUnderWay(last);
        return (
          <li key={w.id} data-entity={w.id}>
            <button
              type="button"
              onClick={() => open({ kind: "work", id: w.id })}
              className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
            >
              <Mark work={w} />
              <span className="min-w-0 flex-1">
                <span className="block wrap-anywhere">{w.title}</span>
                <span className={cx("num block text-label", asks ? "text-accent" : "text-muted")}>
                  {workWords(w, tz)}
                </span>
                {w.repeats !== "once" && (
                  <span className="num block text-label text-faint">{sentence(w.when)}</span>
                )}
              </span>
            </button>
          </li>
        );
      })}
    </Rows>
  );
}

function Mark({ work: w }: { work: Work }) {
  const last = w.recent[0];
  if (isUnderWay(last) && last?.status !== "waiting") return <Orbit size={22} state="thinking" />;
  const Icon =
    w.status === "paused"
      ? Pause
      : w.status === "cancelled"
        ? CircleStop
        : last?.status === "failed"
          ? CircleAlert
          : w.repeats === "event" && w.status === "active"
            ? Zap
            : w.status === "active"
              ? CalendarClock
              : Check;
  return <Icon size={22} aria-hidden className="shrink-0 text-muted" />;
}
