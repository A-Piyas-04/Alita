"use client";

import {
  type Approval,
  type NextItem,
  type Review,
  type Today,
  clock,
  duration,
  keys,
  longDay,
  relativeDay,
  roughly,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { Bell, Check, ChevronRight, Volume2, VolumeX } from "lucide-react";
import Link from "next/link";
import { useDialog } from "@/components/dialogs/context";
import { InsightRow } from "@/components/insight";
import { Mark } from "@/components/logo";
import { OrbitButton } from "@/components/orbit";
import { Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, Empty, Section } from "@/components/ui";
import { useAsk, useTalk } from "@/lib/ask";
import { useOnline } from "@/lib/browser";
import { PLAN, calls, useAction, useMe, useTz } from "@/lib/data";
import { speaker, useSpeaking } from "@/lib/voice";

export function TodayScreen() {
  const today = useQuery({
    queryKey: keys.today,
    queryFn: calls.today,
    refetchInterval: 5 * 60_000,
  });
  return (
    <Page>
      <Show query={today} label="Loading your day">
        {(day) => <Day day={day} />}
      </Show>
    </Page>
  );
}

function Day({ day }: { day: Today }) {
  const ask = useAsk();
  const talk = useTalk();
  const online = useOnline();
  const replan = usePlanToday();
  const needs = day.approvals.length + day.attention.length > 0;
  const quiet = !needs && !day.next.length && !day.brief;
  return (
    <>
      <header className="mb-8">
        <div className="mb-5 flex items-center justify-between lg:hidden">
          <Mark size={36} />
          <BellLink count={day.unread_notifications} />
        </div>
        <div className="flex items-start justify-between gap-4">
          <p className="text-label text-muted">{longDay(day.day)}</p>
          <div className="hidden lg:-mt-2.5 lg:block">
            <BellLink count={day.unread_notifications} />
          </div>
        </div>
        <h1 className="text-muted">
          {day.greeting}
          {day.name && `, ${day.name}`}.
        </h1>
        <p className="mt-2 max-w-[22ch] font-display text-hero font-semibold text-balance sm:max-w-[26ch]">
          {day.brief?.headline ??
            (day.next.length ? `${day.next[0]!.title} is next.` : "Nothing planned.")}
        </p>
        {day.brief ? (
          <Brief brief={day.brief} />
        ) : (
          <p className="mt-3 max-w-prose text-muted">
            {quiet ? "Tell me what's on your plate." : freeToday(day)}
          </p>
        )}
        <div className="mt-5 flex flex-wrap gap-2">
          {day.brief && <Listen brief={day.brief} />}
          {quiet ? (
            <Button look="primary" onClick={() => ask("Here's what's on my plate: ")}>
              Tell ALITA
            </Button>
          ) : (
            <Button busy={replan.isPending} onClick={() => replan.mutate()}>
              Plan my day
            </Button>
          )}
        </div>
      </header>
      <div className="space-y-8">
        {needs && (
          <Section title="Needs you">
            <ul className="divide-y divide-line border-y border-line">
              {day.approvals.map((a) => (
                <Ask key={a.id} approval={a} />
              ))}
              {day.attention.map((i) => (
                <li key={i.id} className="py-4">
                  <InsightRow insight={i} />
                </li>
              ))}
            </ul>
            {day.pending_approvals > day.approvals.length && (
              <Link
                href="/activity?tab=approvals"
                className="inline-flex min-h-12 items-center text-label font-medium underline underline-offset-4"
              >
                See all {day.pending_approvals}
              </Link>
            )}
          </Section>
        )}
        {!quiet && (
          <Section title="Next">
            {day.next.length ? (
              <ul className="divide-y divide-line border-y border-line">
                {day.next.map((n) => (
                  <Next key={`${n.kind}-${n.id}`} item={n} today={day.day} />
                ))}
              </ul>
            ) : (
              <Empty>Nothing planned. Tell me what&apos;s on your plate.</Empty>
            )}
          </Section>
        )}
        {day.suggestion && (
          <Section title="ALITA suggests">
            <InsightRow insight={day.suggestion} lead />
          </Section>
        )}
      </div>
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-10 flex justify-center bg-linear-to-t from-bg from-55% to-transparent pt-8 pb-1 lg:hidden">
        <OrbitButton
          label="Talk to ALITA"
          state={!online || day.ai.state === "out_of_quota" ? "off" : "idle"}
          size={72}
          onClick={talk}
          className="pointer-events-auto"
        />
      </div>
    </>
  );
}

const freeToday = (day: Today) =>
  day.usable_minutes ? `You have ${roughly(day.free_minutes)} free today.` : "No work time today.";

export function usePlanToday(scope: "today" | "tomorrow" | "week" = "today") {
  const open = useDialog();
  return useAction(() => calls.replan(scope), {
    refresh: [],
    say: (p) =>
      p.add.length + p.move.length + p.remove.length + p.unplaced.length ? null : p.summary,
    onDone: (proposal) => {
      if (
        proposal.add.length +
        proposal.move.length +
        proposal.remove.length +
        proposal.unplaced.length
      )
        open({ kind: "plan", proposal });
    },
  });
}

const BellLink = ({ count }: { count: number }) => (
  <Link
    href="/activity?tab=notifications"
    aria-label={count ? `Notifications, ${count} unread` : "Notifications"}
    className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-control text-muted hover:bg-raised hover:text-ink"
  >
    <Bell size={20} aria-hidden />
    {count > 0 && <span className="num text-label text-ink">{count}</span>}
  </Link>
);

function Brief({ brief }: { brief: Review }) {
  return (
    <div className="mt-3 max-w-prose space-y-3">
      <p className="whitespace-pre-line">{brief.body}</p>
      {brief.suggestion && <p className="text-muted">{brief.suggestion}</p>}
      {brief.questions.map((q) => (
        <p key={q} className="text-muted">
          {q}
        </p>
      ))}
    </div>
  );
}

function Listen({ brief }: { brief: Review }) {
  const me = useMe().data;
  const speaking = useSpeaking();
  const words = [brief.headline, brief.body, brief.suggestion].filter(Boolean).join(" ");
  return (
    <Button
      onClick={() =>
        speaking ? speaker.stop() : speaker.say(words, me?.voice_lang ?? "en-US", me?.tts_voice)
      }
    >
      {speaking ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
      {speaking ? "Stop" : "Listen"}
    </Button>
  );
}

function Ask({ approval }: { approval: Approval }) {
  const open = useDialog();
  return (
    <li>
      <button
        type="button"
        onClick={() => open({ kind: "approval", id: approval.id })}
        className="flex min-h-16 w-full items-center gap-3 py-3 text-left"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{approval.title}</span>
          <span className="block text-label text-muted">{approval.rationale}</span>
        </span>
        <span className="flex items-center gap-1 text-label font-medium text-accent">
          Review <ChevronRight size={16} aria-hidden />
        </span>
      </button>
    </li>
  );
}

function Next({ item: n, today }: { item: NextItem; today: string }) {
  const tz = useTz();
  const open = useDialog();
  const done = useAction<void, { activity_id?: string | null } | { id: string }>(
    () => (n.task_id ? calls.completeTask(n.task_id) : calls.updateBlock(n.id, { status: "done" })),
    { refresh: PLAN, say: "Done. One less thing." },
  );
  const day = relativeDay(n.starts_at, tz, new Date(`${today}T12:00:00Z`));
  const show =
    n.kind === "event"
      ? () => open({ kind: "event", id: n.id })
      : n.task_id
        ? () => open({ kind: "task", id: n.task_id! })
        : undefined;
  const body = (
    <>
      <span className="num w-[4.75rem] shrink-0 text-label">
        <time dateTime={n.starts_at}>{clock(n.starts_at, tz)}</time>
        {day !== "Today" && <span className="block text-caption text-faint">{day}</span>}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{n.title}</span>
        <span className="block text-label text-muted">
          {n.kind === "block" && n.ends_at
            ? `${duration((Date.parse(n.ends_at) - Date.parse(n.starts_at)) / 60_000)}. ${n.note}`
            : n.note}
        </span>
      </span>
    </>
  );
  return (
    <li className="flex items-center gap-2">
      {show ? (
        <button
          type="button"
          onClick={show}
          className="flex min-h-16 min-w-0 flex-1 items-baseline gap-3 py-3 text-left"
        >
          {body}
        </button>
      ) : (
        <div className="flex min-h-16 min-w-0 flex-1 items-baseline gap-3 py-3">{body}</div>
      )}
      {n.kind !== "event" && (
        <button
          type="button"
          aria-label={`Mark “${n.title}” as done`}
          title="Mark as done"
          disabled={done.isPending}
          onClick={() => done.mutate()}
          className="group inline-flex size-12 shrink-0 items-center justify-center"
        >
          <span className="inline-flex size-6 items-center justify-center rounded-full border border-faint text-transparent transition-colors duration-(--motion-fast) group-hover:border-ink group-hover:text-ink">
            <Check size={14} aria-hidden />
          </span>
        </button>
      )}
    </li>
  );
}
