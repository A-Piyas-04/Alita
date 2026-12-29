"use client";

import {
  type CalendarEvent,
  DAY,
  type Item,
  type Placed,
  type Planner,
  type Task,
  allDay,
  canMove,
  clock,
  dayKey,
  dayNumber,
  freeText,
  fromLocal,
  hhmm,
  itemsOf,
  layoutDay,
  localParts,
  longDay,
  messageOf,
  minutesBetween,
  snap,
  todayKey,
  weekday,
  within,
} from "@alita/api-client";
import { useMutation } from "@tanstack/react-query";
import { Check, Lock } from "lucide-react";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { PLAN, calls, useRefresh, useTz } from "@/lib/data";
import { useDialog } from "../dialogs/context";
import { useToast } from "../toast";
import { cx } from "../ui";

const HOUR = 52;
const px = (minutes: number) => (minutes / 60) * HOUR;

/** What is being dragged: something already on the calendar, or a task from the list. */
type Held = { item: Item; minutes: number } | { task: Task; minutes: number };
interface Drop {
  day: string;
  top: number;
}

const minute = (tell: () => void) => {
  const timer = setInterval(tell, 30_000);
  return () => clearInterval(timer);
};
const thisMinute = () => Math.floor(Date.now() / 60_000) * 60_000;
export const useNow = () => new Date(useSyncExternalStore(minute, thisMinute, () => 0));

export function useGrid() {
  const tz = useTz();
  const toast = useToast();
  const refresh = useRefresh();
  const [held, setHeld] = useState<(Held & { drop: Drop | null }) | null>(null);
  /** Shown where the user left it until the server's answer arrives. */
  const [moved, setMoved] = useState<Record<string, { from: string; to: string }>>({});
  const grab = useRef<{ held: Held; x: number; y: number; inside: number } | null>(null);
  const justDragged = useRef(false);

  const drop = useMutation({
    mutationFn: async ({ held: h, drop: d }: { held: Held; drop: Drop }) => {
      const from = fromLocal(d.day, hhmm(d.top), tz);
      const to = new Date(Date.parse(from) + h.minutes * 60_000).toISOString();
      if ("task" in h) return calls.createBlock({ task_id: h.task.id, starts_at: from });
      setMoved((all) => ({ ...all, [h.item.id]: { from, to } }));
      const patch = { starts_at: from, ends_at: to };
      return h.item.kind === "event"
        ? calls.updateEvent(h.item.id, patch)
        : calls.updateBlock(h.item.id, patch);
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
    onSettled: async (_out, _error, { held: h }) => {
      await refresh(...PLAN, "activity");
      if ("item" in h)
        setMoved((all) => Object.fromEntries(Object.entries(all).filter(([k]) => k !== h.item.id)));
    },
  });
  const { mutate } = drop;

  useEffect(() => {
    const find = (e: PointerEvent, minutes: number, inside: number): Drop | null => {
      const column = document
        .elementsFromPoint(e.clientX, e.clientY)
        .find((el) => el instanceof HTMLElement && el.dataset.day) as HTMLElement | undefined;
      if (!column) return null;
      const y = e.clientY - column.getBoundingClientRect().top - inside;
      return { day: column.dataset.day!, top: snap((y / HOUR) * 60, Math.min(minutes, DAY)) };
    };
    const move = (e: PointerEvent) => {
      const g = grab.current;
      if (!g) return;
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 5 && !justDragged.current) return;
      justDragged.current = true;
      e.preventDefault();
      setHeld({ ...g.held, drop: find(e, g.held.minutes, g.inside) });
    };
    const up = (e: PointerEvent) => {
      const g = grab.current;
      grab.current = null;
      if (!g) return;
      setHeld(null);
      if (justDragged.current && e.type === "pointerup") {
        const target = find(e, g.held.minutes, g.inside);
        if (target) mutate({ held: g.held, drop: target });
      }
      // The click that follows a drag isn't a click.
      setTimeout(() => (justDragged.current = false), 0);
    };
    const cancel = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !grab.current) return;
      grab.current = null;
      setHeld(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    window.addEventListener("keydown", cancel);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      window.removeEventListener("keydown", cancel);
    };
  }, [mutate]);

  /** Mouse and pen only. On touch a drag scrolls, and the dialog moves things. */
  const hold = (what: Held) => (e: React.PointerEvent<HTMLElement>) => {
    if (e.pointerType === "touch" || e.button !== 0) return;
    const inside = "item" in what ? e.clientY - e.currentTarget.getBoundingClientRect().top : 12;
    justDragged.current = false;
    grab.current = { held: what, x: e.clientX, y: e.clientY, inside };
  };
  const clicked = (run: () => void) => () => {
    if (!justDragged.current) run();
  };
  return { held, moved, hold, clicked };
}
export type Grid = ReturnType<typeof useGrid>;

export function WeekGrid({ plan, days, grid }: { plan: Planner; days: string[]; grid: Grid }) {
  const tz = useTz();
  const now = useNow();
  const today = todayKey(now, tz);
  const open = useDialog();
  const scroller = useRef<HTMLDivElement>(null);
  const items = useMemo(
    () => itemsOf(plan).map((i) => (grid.moved[i.id] ? { ...i, ...grid.moved[i.id] } : i)),
    [plan, grid.moved],
  );
  const first = days[0];
  useEffect(() => {
    // Open where the day is, not at midnight.
    const hour = localParts(new Date(), tz).hour;
    scroller.current?.scrollTo({ top: Math.max(0, hour - 2) * HOUR });
  }, [tz, first]);
  const columns = { gridTemplateColumns: `3rem repeat(${days.length}, minmax(0, 1fr))` };

  return (
    <div className="plate min-w-0 overflow-clip rounded-card">
      <div className="grid" style={columns}>
        <span />
        {days.map((day) => (
          <DayHead key={day} day={day} today={today} plan={plan} narrow={days.length > 3} />
        ))}
      </div>
      <div
        ref={scroller}
        tabIndex={0}
        role="region"
        aria-label="Calendar"
        className={cx(
          "well h-[calc(100dvh-24rem)] min-h-96 overflow-y-auto focus-visible:-outline-offset-2",
          grid.held && "cursor-grabbing select-none",
        )}
      >
        <div className="relative grid" style={{ ...columns, height: 24 * HOUR }}>
          <div aria-hidden>
            {Array.from({ length: 23 }, (_, i) => (
              <span
                key={i}
                className="num absolute w-11 -translate-y-1/2 pr-1.5 text-right text-[0.6875rem] whitespace-nowrap text-faint"
                style={{ top: (i + 1) * HOUR }}
              >
                {`${(i + 1) % 12 || 12} ${i + 1 < 12 ? "AM" : "PM"}`}
              </span>
            ))}
          </div>
          {days.map((day) => (
            <div
              key={day}
              data-day={day}
              className="relative border-l border-line"
              onDoubleClick={(e) => {
                if (e.target !== e.currentTarget) return;
                const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
                const at = fromLocal(day, hhmm(snap((y / HOUR) * 60 - 7, 60)), tz);
                open({ kind: "event", draft: { starts_at: at } });
              }}
              style={{
                backgroundImage:
                  "linear-gradient(to bottom, color-mix(in srgb, var(--border) 60%, transparent) 1px, transparent 1px)",
                backgroundSize: `100% ${HOUR}px`,
              }}
            >
              {plan.protected.map((p, i) => {
                const part = within(day, p.starts_at, p.ends_at, tz);
                return (
                  part && (
                    <div
                      key={i}
                      title={`${p.title}, protected`}
                      className="protected pointer-events-none absolute inset-x-0 overflow-hidden px-1.5 py-0.5 text-caption text-faint"
                      style={{ top: px(part.top), height: px(part.end - part.top) }}
                    >
                      {p.title}
                    </div>
                  )
                );
              })}
              {layoutDay(items, day, tz).map((p) => (
                <Thing key={p.item.id} placed={p} grid={grid} />
              ))}
              {grid.held?.drop?.day === day && (
                <div
                  aria-hidden
                  className="num pointer-events-none absolute inset-x-1 z-20 rounded-lg border border-dashed border-ink bg-raised/80 px-1.5 py-0.5 text-caption"
                  style={{ top: px(grid.held.drop.top), height: px(grid.held.minutes) }}
                >
                  {clock(fromLocal(day, hhmm(grid.held.drop.top), tz), tz)}
                </div>
              )}
              {dayKey(now, tz) === day && <NowLine now={now} tz={tz} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function NowLine({ now, tz }: { now: Date; tz: string }) {
  const { hour, minute: m } = localParts(now, tz);
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-ink shadow-[0_1px_3px_var(--shadow)] before:absolute before:-top-[3px] before:-left-1 before:size-2 before:rounded-full before:bg-ink"
      style={{ top: px(hour * 60 + m) }}
    />
  );
}

function DayHead({
  day,
  today,
  plan,
  narrow,
}: {
  day: string;
  today: string;
  plan: Planner;
  narrow: boolean;
}) {
  const tz = useTz();
  const open = useDialog();
  const room = plan.capacity.find((c) => c.day === day);
  const whole = allDay(plan.events, day, tz);
  const due = plan.due.filter((t) => t.due_at && dayKey(t.due_at, tz) === day);
  const chip =
    "block w-full truncate rounded px-1.5 py-0.5 text-left text-caption hover:underline pointer-coarse:min-h-8";
  return (
    <div className="min-w-0 border-l border-line px-2 py-2">
      <h2 aria-label={longDay(day)} className={cx("text-label", day === today ? "" : "text-muted")}>
        <span className="font-medium">{weekday(day, narrow ? "short" : "long")}</span>{" "}
        <span className={cx("num", day === today && "rounded bg-ink px-1.5 py-0.5 text-bg")}>
          {dayNumber(day)}
        </span>
      </h2>
      {room && day >= today && (
        <p className="num mt-1 text-caption text-faint" title={freeText(room)}>
          {narrow ? freeText(room).replace(/ of .*/, "") : freeText(room)}
        </p>
      )}
      <div className="mt-1 space-y-0.5">
        {whole.map((e) => (
          <button
            key={e.id}
            type="button"
            onClick={() => open({ kind: "event", event: e })}
            className={cx(chip, "bg-raised")}
          >
            {e.title}
          </button>
        ))}
        {due.map((t) => (
          <button
            key={t.id}
            type="button"
            title={`${t.title} is due`}
            aria-label={`${t.title} is due`}
            onClick={() => open({ kind: "task", id: t.id })}
            className={cx(chip, "text-warning")}
          >
            {narrow ? t.title : `Due: ${t.title}`}
          </button>
        ))}
      </div>
    </div>
  );
}

const KIND = { planned: "planned work", done: "done", missed: "didn't happen", moved: "moved" };

function Thing({ placed: p, grid }: { placed: Placed; grid: Grid }) {
  const tz = useTz();
  const open = useDialog();
  const { item } = p;
  const height = Math.max(px(p.end - p.top), 20);
  const width = 100 / p.columns;
  const lifted = grid.held && "item" in grid.held && grid.held.item.id === item.id;
  const status = item.kind === "block" ? item.block.status : null;
  const movable = canMove(item);
  return (
    <button
      type="button"
      data-entity={item.kind === "block" ? `${item.id} ${item.block.task_id ?? ""}` : item.id}
      onPointerDown={
        movable ? grid.hold({ item, minutes: minutesBetween(item.from, item.to) }) : undefined
      }
      onClick={grid.clicked(() =>
        open(
          item.kind === "event"
            ? { kind: "event", event: item.event as CalendarEvent }
            : { kind: "block", block: item.block },
        ),
      )}
      style={{
        top: px(p.top) + 1,
        height: height - 2,
        left: `calc(${p.column * width}% + 2px)`,
        width: `calc(${width}% - 4px)`,
      }}
      className={cx(
        "absolute z-[1] flex flex-col overflow-hidden rounded-lg px-2 py-1 text-left text-caption leading-4 transition-[opacity,filter,scale] duration-(--motion-base) hover:z-[2] hover:brightness-110",
        item.kind === "event" ? "block-event" : "block-work",
        movable && "pointer-fine:cursor-grab",
        status === "done" && "text-muted opacity-80",
        status === "missed" && "text-faint line-through opacity-80",
        lifted && "scale-95 opacity-40",
      )}
    >
      <span className="flex items-start gap-1">
        <span className="min-w-0 flex-1 font-medium wrap-break-word hyphens-auto">
          {item.title}
        </span>
        {status === "done" && <Check size={12} aria-hidden className="mt-0.5 shrink-0" />}
        {item.kind === "block" && item.block.is_locked && status === "planned" && (
          <Lock size={11} aria-hidden className="mt-0.5 shrink-0 text-faint" />
        )}
      </span>
      <span className={cx("num", height < 40 && "sr-only", item.kind === "block" && "text-muted")}>
        {clock(item.from, tz)}
      </span>
      <span className="sr-only">
        to {clock(item.to, tz)}, {item.kind === "event" ? "event" : KIND[item.block.status]}
      </span>
    </button>
  );
}
