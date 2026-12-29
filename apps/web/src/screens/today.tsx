"use client";

import {
  type Approval,
  type CheckIn,
  type NextItem,
  type Question,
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
import { useState } from "react";
import { CheckInRow, QuestionBody } from "@/components/chat/question";
import { useAnswer } from "@/components/chat/thread";
import { useDialog } from "@/components/dialogs/context";
import { InsightRow } from "@/components/insight";
import { OrbitButton } from "@/components/orbit";
import { Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, Empty, Rows, Section, cx } from "@/components/ui";
import { useAsk } from "@/lib/ask";
import { useMedia, useOnline } from "@/lib/browser";
import { PLAN, calls, useAction, useMe, useTz } from "@/lib/data";
import { speaker, useSpeaking } from "@/lib/voice";
import { talk, useTalk } from "@/lib/talk";

export function TodayScreen() {
  const today = useQuery({
    queryKey: keys.today,
    queryFn: calls.today,
    refetchInterval: 5 * 60_000,
  });
  return (
    <Page width="broad">
      <Show query={today} label="Loading your day">
        {(day) => <Day day={day} />}
      </Show>
    </Page>
  );
}

/** More than this at once is a wall. The rest is one press away. */
const FIRST = 2;
const SOON = 5;

function Day({ day }: { day: Today }) {
  const needs = day.approvals.length + day.attention.length;
  const asks = day.check_ins.length + day.questions.length;
  const quiet = !needs && !day.check_ins.length && !day.next.length && !day.brief;
  const beside = needs > 0 || asks > 0 || Boolean(day.suggestion ?? day.weekly);
  return (
    <div className="@container">
      <Hero day={day} quiet={quiet} />
      <div
        className={cx(
          "mt-9 grid items-start gap-x-8 gap-y-9",
          beside && !quiet && "@3xl:grid-cols-2",
        )}
      >
        {beside && (
          <div className="space-y-9">
            {day.check_ins.length > 0 && <HowItWent items={day.check_ins} />}
            {needs > 0 && <NeedsYou day={day} />}
            {day.questions.length > 0 && <Curious questions={day.questions} />}
            {day.weekly && <YourWeek review={day.weekly} />}
            {day.suggestion && (
              <Section title="ALITA suggests">
                <div className="plate rounded-card p-5">
                  <InsightRow insight={day.suggestion} lead />
                </div>
              </Section>
            )}
          </div>
        )}
        {!quiet && (
          <Section
            title="Next"
            action={
              day.next.length > 0 && (
                <Link
                  href="/planner"
                  className="inline-flex min-h-10 items-center gap-1 text-label font-medium text-muted hover:text-ink"
                >
                  Whole day <ChevronRight size={16} aria-hidden />
                </Link>
              )
            }
          >
            {day.next.length ? (
              <Rows>
                {day.next.slice(0, SOON).map((n) => (
                  <Next key={`${n.kind}-${n.id}`} item={n} today={day.day} />
                ))}
              </Rows>
            ) : (
              <Empty>Nothing planned. Tell me what&apos;s on your plate.</Empty>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}

/** What today is about in one line, and ALITA herself, ready to listen. */
function Hero({ day, quiet }: { day: Today; quiet: boolean }) {
  const ask = useAsk();
  const talking = useTalk().phase !== "off";
  const online = useOnline();
  const replan = usePlanToday();
  const roomy = useMedia("(min-width: 640px)");
  const asleep = !online || day.ai.state === "out_of_quota";
  return (
    <header className="plate relative rounded-sheet p-5 @2xl:p-8 @3xl:pr-10">
      <div className="absolute top-3 right-3">
        <BellLink count={day.unread_notifications} />
      </div>
      <div className="grid items-center gap-x-10 gap-y-6 @2xl:grid-cols-[minmax(0,1fr)_auto]">
        <div>
          <p className="pr-14 text-label text-muted">{longDay(day.day)}</p>
          <h1 className="text-muted">
            {day.greeting}
            {day.name && `, ${day.name}`}.
          </h1>
          <p className="mt-2 max-w-[24ch] font-display text-hero font-semibold tracking-tight text-balance">
            {day.brief?.headline ??
              (day.next.length ? `${day.next[0]!.title} is next.` : "Nothing planned.")}
          </p>
          {day.brief ? (
            <Brief brief={day.brief} asked={day.check_ins.length > 0} />
          ) : (
            <p className="mt-3 max-w-prose text-muted">
              {quiet ? "Tell me what's on your plate." : freeToday(day)}
            </p>
          )}
          <div className="mt-6 flex flex-wrap gap-2.5">
            {quiet ? (
              <Button look="primary" onClick={() => ask("Here's what's on my plate: ")}>
                Tell ALITA
              </Button>
            ) : (
              <Button look="primary" busy={replan.isPending} onClick={() => replan.mutate()}>
                Plan my day
              </Button>
            )}
            {day.brief && <Listen brief={day.brief} />}
          </div>
        </div>
        <div className="flex flex-col items-center gap-3 @2xl:pt-4">
          <OrbitButton
            label={asleep ? "Talk to ALITA. She'll answer later" : "Talk to ALITA"}
            state={asleep ? "off" : talking ? "listening" : "idle"}
            size={roomy ? 168 : 126}
            follow
            onClick={() => void talk.start()}
            className="dial m-1.5 size-40 sm:size-52"
          />
          <p aria-hidden className="text-label text-muted">
            {asleep ? "Resting. She'll answer later" : talking ? "I'm here" : "Press to talk"}
          </p>
        </div>
      </div>
    </header>
  );
}

function NeedsYou({ day }: { day: Today }) {
  const [all, setAll] = useState(false);
  const rows = [
    ...day.approvals.map((a) => <Ask key={a.id} approval={a} />),
    ...day.attention.map((i) => (
      <li key={i.id} className="py-4">
        <InsightRow insight={i} />
      </li>
    )),
  ];
  const hidden = rows.length - FIRST;
  return (
    <Section
      title="Needs you"
      action={
        day.pending_approvals > day.approvals.length && (
          <Link
            href="/activity?tab=approvals"
            className="inline-flex min-h-10 items-center gap-1 text-label font-medium text-muted hover:text-ink"
          >
            See all {day.pending_approvals} <ChevronRight size={16} aria-hidden />
          </Link>
        )
      }
    >
      <Rows>{all ? rows : rows.slice(0, FIRST)}</Rows>
      {hidden > 0 && (
        <Button small look="bare" className="mt-2" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show ${hidden} more`}
        </Button>
      )}
    </Section>
  );
}

/** Work whose time is over. One at a time, the latest first: that one is still fresh. */
function HowItWent({ items }: { items: CheckIn[] }) {
  const [first, ...rest] = [...items].reverse();
  return (
    <Section title="How did it go?">
      <Rows>
        <CheckInRow key={first!.block_id} item={first!} />
      </Rows>
      {rest.length > 0 && (
        <p className="text-label text-muted">
          {rest.length === 1 ? "One more after this." : `${rest.length} more after this.`}
        </p>
      )}
    </Section>
  );
}

/** What she'd like to know. Answering opens the chat, because she has something to say to it. */
function Curious({ questions }: { questions: Question[] }) {
  const answer = useAnswer();
  const ask = useAsk();
  const [q] = questions;
  return (
    <Section title="I'd like to know">
      <div className="plate rounded-card p-5">
        <QuestionBody
          key={q!.id}
          id={q!.id}
          question={q!.question}
          why={q!.why}
          options={q!.options}
          onAnswer={(text) => {
            answer(q!.id, text);
            ask(null);
          }}
        />
      </div>
    </Section>
  );
}

/** The review of the week, while it is news. After that it is under Activity. */
function YourWeek({ review }: { review: Review }) {
  const [all, setAll] = useState(false);
  return (
    <Section title="Your week">
      <div className="plate space-y-3 rounded-card p-5">
        <p className="font-medium">{review.headline}</p>
        <p className={cx("whitespace-pre-line", !all && "line-clamp-3")}>{review.body}</p>
        {all && review.next_week_focus.length > 0 && (
          <div>
            <p className="text-label text-muted">Next week</p>
            <ul className="list-disc space-y-1 pl-5">
              {review.next_week_focus.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button small look="bare" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? "Show less" : "Read all of it"}
          </Button>
          <Listen brief={review} />
        </div>
      </div>
    </Section>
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
    className="inline-flex min-h-12 min-w-12 items-center justify-center gap-1.5 rounded-control text-muted transition-colors duration-(--motion-fast) hover:bg-raised hover:text-ink"
  >
    <Bell size={20} aria-hidden />
    {count > 0 && <span className="num text-label text-ink">{count}</span>}
  </Link>
);

/** `asked` when the same questions stand below with their answers beside them. */
function Brief({ brief, asked }: { brief: Review; asked: boolean }) {
  return (
    <div className="mt-3 max-w-prose space-y-3">
      <p className="whitespace-pre-line">{brief.body}</p>
      {brief.suggestion && <p className="text-muted">{brief.suggestion}</p>}
      {(asked ? [] : brief.questions).map((q) => (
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
    () =>
      n.kind === "reminder"
        ? calls.cancelOwnReminder(n.id)
        : n.task_id
          ? calls.completeTask(n.task_id)
          : calls.updateBlock(n.id, { status: "done" }),
    { refresh: [...PLAN, "reminders"], say: "Done. One less thing." },
  );
  const day = relativeDay(n.starts_at, tz, new Date(`${today}T12:00:00Z`));
  const show =
    n.kind === "event"
      ? () => open({ kind: "event", id: n.id })
      : n.kind === "reminder"
        ? () => open({ kind: "reminder", id: n.id })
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
    <li className="flex items-center gap-2" data-entity={`${n.id} ${n.task_id ?? ""}`}>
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
          <span className="inline-flex size-6 items-center justify-center rounded-full border border-faint text-transparent transition-[color,border-color,scale] duration-(--motion-fast) group-hover:border-ink group-hover:text-ink group-active:scale-75">
            <Check size={14} aria-hidden />
          </span>
        </button>
      )}
    </li>
  );
}
