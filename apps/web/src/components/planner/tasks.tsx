"use client";

import {
  type Commitment,
  type Task,
  byUrgency,
  dayKey,
  daysBetween,
  duration,
  keys,
  midSentence,
  todayKey,
  when,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { PLAN, calls, useAction, useLife, useOpenTasks, usePromises, useTz } from "@/lib/data";
import { useDialog } from "../dialogs/context";
import { Show } from "../show";
import { Button, Empty, IconButton, Input, Section, Select, cx, Rows } from "../ui";
import { type Grid, useNow } from "./grid";

export function useFinish(task: Task) {
  return useAction(() => calls.completeTask(task.id), {
    refresh: PLAN,
    say: `Done: ${task.title}`,
  });
}

export function CheckOff({ task }: { task: Task }) {
  const finish = useFinish(task);
  const done = task.status === "done";
  return (
    <button
      type="button"
      aria-label={done ? `“${task.title}” is done` : `Mark “${task.title}” as done`}
      disabled={done || finish.isPending}
      onClick={() => finish.mutate()}
      className="group inline-flex size-10 shrink-0 items-center justify-center pointer-coarse:size-12"
    >
      <span
        className={cx(
          "inline-flex size-6 items-center justify-center rounded-full border transition-[color,border-color,scale] duration-(--motion-fast) group-active:scale-75",
          done
            ? "border-faint text-faint"
            : "border-faint text-transparent group-hover:border-ink group-hover:text-ink",
        )}
      >
        <Check size={14} aria-hidden />
      </span>
    </button>
  );
}

/** What isn't on the calendar yet. Drag one onto a day. */
export function Rail({ grid, placed }: { grid: Grid; placed: Set<string> }) {
  const tz = useTz();
  const open = useDialog();
  const tasks = useOpenTasks();
  return (
    <Section title="Not planned yet" className="min-w-0">
      <Show query={tasks} lines={3}>
        {(all) => {
          const free = all.filter((t) => !placed.has(t.id)).sort(byUrgency);
          if (!free.length)
            return <p className="text-label text-muted">Everything has a place this week.</p>;
          return (
            <>
              <p className="mb-2 text-caption text-faint">Drag one onto the calendar.</p>
              <ul className="max-h-[calc(100dvh-20rem)] space-y-2.5 overflow-y-auto pr-1 pb-2">
                {free.slice(0, 60).map((t) => (
                  <li key={t.id} data-entity={t.id}>
                    <button
                      type="button"
                      onPointerDown={grid.hold({
                        task: t,
                        minutes: Math.min(120, t.estimate_minutes ?? 60),
                      })}
                      onClick={grid.clicked(() => open({ kind: "task", id: t.id }))}
                      className="key w-full rounded-control px-3 py-2 text-left text-label select-none [--deep:2px] pointer-fine:cursor-grab"
                    >
                      <span className="block wrap-anywhere">{t.title}</span>
                      <span
                        className={cx(
                          "num text-caption",
                          t.at_risk ? "text-warning" : "text-faint",
                        )}
                      >
                        {[
                          t.due_at && `Due ${midSentence(when(t.due_at, tz))}`,
                          t.estimate_minutes && duration(t.estimate_minutes),
                        ]
                          .filter(Boolean)
                          .join(", ") || "No deadline"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          );
        }}
      </Show>
    </Section>
  );
}

const GROUPS = ["Late", "Today", "Next 7 days", "Later", "No deadline"] as const;
function groupOf(t: Task, today: string, now: Date, tz: string): (typeof GROUPS)[number] {
  if (!t.due_at) return "No deadline";
  if (Date.parse(t.due_at) < now.getTime()) return "Late";
  const gap = daysBetween(today, dayKey(t.due_at, tz));
  return gap <= 0 ? "Today" : gap <= 7 ? "Next 7 days" : "Later";
}

export function TaskList() {
  const tz = useTz();
  const now = useNow();
  const tasks = useOpenTasks();
  const life = useLife().data;
  const [area, setArea] = useState("");
  // Whatever filters the list stays in sight, however short the list gets.
  const filtered = area !== "";
  const [finished, setFinished] = useState(false);
  const today = todayKey(now, tz);
  return (
    <div className="max-w-3xl">
      <QuickAdd />
      {!!life?.areas.length && (filtered || (tasks.data?.length ?? 0) > 8) && (
        <Select
          aria-label="Show tasks from"
          className="mb-4 sm:w-60"
          value={area}
          onChange={(e) => setArea(e.target.value)}
        >
          <option value="">All areas</option>
          {life.areas
            .filter((a) => !a.archived_at)
            .map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
        </Select>
      )}
      <Show query={tasks} lines={6} label="Loading your tasks">
        {(all) => {
          const list = all.filter((t) => !area || t.area_id === area).sort(byUrgency);
          if (!list.length)
            return filtered ? (
              <Empty action={<Button onClick={() => setArea("")}>Show all areas</Button>}>
                Nothing open in this area.
              </Empty>
            ) : (
              <Empty>Nothing open here. Add something above, or just tell me about it.</Empty>
            );
          return (
            <div className="space-y-6">
              {GROUPS.map((g) => {
                const inside = list.filter((t) => groupOf(t, today, now, tz) === g);
                return (
                  inside.length > 0 && (
                    <Section key={g} title={g}>
                      <Rows>
                        {inside.map((t) => (
                          <TaskRow key={t.id} task={t} />
                        ))}
                      </Rows>
                    </Section>
                  )
                );
              })}
            </div>
          );
        }}
      </Show>
      <div className="mt-6">
        <Button small look="bare" aria-expanded={finished} onClick={() => setFinished(!finished)}>
          {finished ? "Hide finished tasks" : "Show finished tasks"}
        </Button>
        {finished && <Finished />}
      </div>
    </div>
  );
}

function Finished() {
  const done = useQuery({
    queryKey: [...keys.tasks, "done"],
    queryFn: () => calls.tasks({ status: ["done"], limit: 50 }),
  });
  return (
    <Show query={done}>
      {({ items }) =>
        items.length ? (
          <Rows>
            {items.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </Rows>
        ) : (
          <Empty>Nothing finished yet.</Empty>
        )
      }
    </Show>
  );
}

function TaskRow({ task: t }: { task: Task }) {
  const tz = useTz();
  const open = useDialog();
  const facts = [
    t.due_at && `Due ${midSentence(when(t.due_at, tz))}`,
    t.estimate_minutes && duration(t.estimate_minutes),
  ].filter(Boolean);
  return (
    <li className="flex items-center gap-1" data-entity={t.id}>
      <CheckOff task={t} />
      <button
        type="button"
        onClick={() => open({ kind: "task", id: t.id })}
        className="flex min-h-14 min-w-0 flex-1 flex-col justify-center py-2.5 text-left"
      >
        <span className={cx("wrap-anywhere", t.status === "done" && "text-muted line-through")}>
          {t.title}
        </span>
        {t.status !== "done" && (
          <span className="num text-label text-muted">
            <span className={t.at_risk ? "text-warning" : ""}>{facts.join(", ")}</span>
            {facts.length > 0 && t.why ? ". " : ""}
            {t.why}
          </span>
        )}
      </button>
    </li>
  );
}

function QuickAdd() {
  const [title, setTitle] = useState("");
  const add = useAction((text: string) => calls.createTask({ title: text }), {
    refresh: PLAN,
    say: "Added.",
    onDone: () => setTitle(""),
  });
  return (
    <form
      className="mb-6 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (title.trim()) add.mutate(title.trim());
      }}
    >
      <label htmlFor="quick-add" className="sr-only">
        Add a task
      </label>
      <Input
        id="quick-add"
        placeholder="Add a task"
        maxLength={300}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <IconButton
        label="Add this task"
        type="submit"
        disabled={!title.trim() || add.isPending}
        size="size-12"
        className="key !text-ink"
      >
        <Plus size={18} aria-hidden />
      </IconButton>
    </form>
  );
}

const LIVE = new Set(["open", "renegotiating"]);

export function PromiseList() {
  const promises = usePromises();
  const open = useDialog();
  return (
    <div className="max-w-3xl">
      <Show query={promises} label="Loading your promises">
        {(all) => {
          const live = all.filter((c) => LIVE.has(c.status));
          const mine = live.filter((c) => c.direction === "i_owe");
          const theirs = live.filter((c) => c.direction === "they_owe");
          if (!live.length)
            return (
              <Empty
                action={<Button onClick={() => open({ kind: "promise" })}>Add a promise</Button>}
              >
                No open promises. When you tell me you owe someone something, I keep it here, apart
                from your tasks.
              </Empty>
            );
          return (
            <div className="space-y-8">
              <Promises title="You promised" items={mine} />
              <Promises title="Promised to you" items={theirs} />
            </div>
          );
        }}
      </Show>
    </div>
  );
}

function Promises({ title, items }: { title: string; items: Commitment[] }) {
  const tz = useTz();
  const now = useNow();
  const open = useDialog();
  if (!items.length) return null;
  const at = (c: Commitment) => (c.promised_due_at ? Date.parse(c.promised_due_at) : Infinity);
  return (
    <Section title={title}>
      <Rows>
        {[...items]
          .sort((a, b) => at(a) - at(b))
          .map((c) => (
            <li key={c.id} data-entity={c.id}>
              <button
                type="button"
                onClick={() => open({ kind: "promise", id: c.id })}
                className="flex min-h-16 w-full flex-col justify-center py-3 text-left"
              >
                <span className="wrap-anywhere">
                  {c.title}
                  {c.who && <span className="text-muted">, {c.who}</span>}
                </span>
                <span
                  className={cx(
                    "num text-label",
                    at(c) < now.getTime() ? "text-warning" : "text-muted",
                  )}
                >
                  {c.promised_due_at
                    ? `Agreed for ${midSentence(when(c.promised_due_at, tz))}`
                    : "No date"}
                  {c.status === "renegotiating" &&
                    (c.proposed_due_at
                      ? `. You offered ${midSentence(when(c.proposed_due_at, tz))}, no answer yet`
                      : ". You asked for a new date")}
                </span>
              </button>
            </li>
          ))}
      </Rows>
    </Section>
  );
}
