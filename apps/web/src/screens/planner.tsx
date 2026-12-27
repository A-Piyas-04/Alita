"use client";

import {
  addDays,
  dayNumber,
  freeText,
  isoWeekday,
  keys,
  longDay,
  monthName,
  span,
  todayKey,
  weekday,
} from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { Trouble } from "@/components/show";
import { useDialog } from "@/components/dialogs/context";
import { WeekGrid, useGrid, useNow } from "@/components/planner/grid";
import { PromiseList, Rail, TaskList } from "@/components/planner/tasks";
import { Page } from "@/components/shell";
import { Button, IconButton, Loading, PageTitle, Select, Tabs, cx } from "@/components/ui";
import { calls, useMe, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { usePlanToday } from "./today";

const VIEWS = [
  { value: "calendar", label: "Calendar" },
  { value: "tasks", label: "Tasks" },
  { value: "promises", label: "Promises" },
] as const;
type View = (typeof VIEWS)[number]["value"];

export function PlannerScreen() {
  useOpenFromLink();
  const open = useDialog();
  const [view, setView] = useState<View>("calendar");
  return (
    <Page wide>
      <PageTitle
        action={
          <div className="flex flex-wrap gap-2">
            <Replan />
            <Button
              look="primary"
              onClick={() =>
                open(
                  view === "promises"
                    ? { kind: "promise" }
                    : view === "tasks"
                      ? { kind: "task" }
                      : { kind: "event" },
                )
              }
            >
              <Plus size={18} aria-hidden />
              {{ calendar: "Event", tasks: "Task", promises: "Promise" }[view]}
            </Button>
          </div>
        }
      >
        Planner
      </PageTitle>
      <div className="mb-5">
        <Tabs label="View" value={view} onChange={setView} options={VIEWS} />
      </div>
      {view === "calendar" && <Calendar />}
      {view === "tasks" && <TaskList />}
      {view === "promises" && <PromiseList />}
    </Page>
  );
}

function Replan() {
  const [scope, setScope] = useState<"today" | "tomorrow" | "week">("today");
  const plan = usePlanToday(scope);
  return (
    <div className="flex">
      <Button busy={plan.isPending} onClick={() => plan.mutate()} className="rounded-r-none">
        Plan
      </Button>
      <Select
        aria-label="What to plan"
        value={scope}
        onChange={(e) => setScope(e.target.value as typeof scope)}
        className="rounded-l-none border-l-0"
      >
        <option value="today">today</option>
        <option value="tomorrow">tomorrow</option>
        <option value="week">the week</option>
      </Select>
    </div>
  );
}

/** How much room this place has, whatever the window is. */
function useWidth() {
  const [width, setWidth] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    const watch = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  return [ref, width] as const;
}

const RAIL = 160;

function Calendar() {
  const tz = useTz();
  const today = todayKey(useNow(), tz);
  const weekend = useMe().data?.weekend_days ?? [6, 7];
  const [ref, width] = useWidth();
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  // The week starts right after the weekend, wherever the weekend is.
  const firstDay = (Math.max(...weekend.filter((d) => !weekend.includes((d % 7) + 1)), 0) % 7) + 1;
  const weekStart = addDays(day, -((isoWeekday(day) - firstDay + 7) % 7));
  const rail = width >= 640;
  const fits = Math.floor((width - (rail ? RAIL + 64 : 48)) / 74);
  const count = !rail ? 1 : fits >= 7 ? 7 : fits >= 3 ? 3 : 1;
  const days = count === 7 ? span(weekStart, 7) : span(day, count);
  const week = span(weekStart, 7);
  const [from, to] = [
    days[0]! < week[0]! ? days[0]! : week[0]!,
    days.at(-1)! > week[6]! ? days.at(-1)! : week[6]!,
  ];
  const plan = useQuery({
    queryKey: [...keys.planner, from, to],
    queryFn: () => calls.planner(from, to),
    placeholderData: keepPreviousData,
  });
  const grid = useGrid();
  const step = count === 7 ? 7 : count;
  const placed = new Set(
    (plan.data?.blocks ?? []).flatMap((b) =>
      b.status === "planned" && b.task_id ? [b.task_id] : [],
    ),
  );
  const title =
    count === 1
      ? longDay(day)
      : monthName(days[0]!) === monthName(days.at(-1)!)
        ? `${dayNumber(days[0]!)} to ${dayNumber(days.at(-1)!)} ${monthName(days[0]!)}`
        : `${dayNumber(days[0]!)} ${monthName(days[0]!)} to ${dayNumber(days.at(-1)!)} ${monthName(days.at(-1)!)}`;
  return (
    <div ref={ref}>
      <div className="mb-3 flex items-center gap-1">
        <h2 className="num mr-auto text-heading font-semibold">{title}</h2>
        {!days.includes(today) && (
          <Button small look="bare" onClick={() => setPicked(null)}>
            Today
          </Button>
        )}
        <IconButton
          label={step === 7 ? "Previous week" : step === 1 ? "Previous day" : "Earlier"}
          onClick={() => setPicked(addDays(day, -step))}
        >
          <ChevronLeft size={18} aria-hidden />
        </IconButton>
        <IconButton
          label={step === 7 ? "Next week" : step === 1 ? "Next day" : "Later"}
          onClick={() => setPicked(addDays(day, step))}
        >
          <ChevronRight size={18} aria-hidden />
        </IconButton>
      </div>
      {!rail && width > 0 && (
        <WeekStrip
          week={week}
          day={day}
          today={today}
          pick={setPicked}
          busy={
            new Set(
              plan.data?.capacity.filter((c) => c.planned > 0 || c.open === 0).map((c) => c.day),
            )
          }
        />
      )}
      {plan.isError && !plan.data ? (
        <Trouble error={plan.error} retry={() => void plan.refetch()} />
      ) : !plan.data || !width ? (
        <Loading lines={6} label="Loading your calendar" />
      ) : (
        <div
          className="grid gap-4"
          style={{ gridTemplateColumns: rail ? `${RAIL}px minmax(0, 1fr)` : "minmax(0, 1fr)" }}
        >
          {rail && <Rail grid={grid} placed={placed} />}
          <WeekGrid plan={plan.data} days={days} grid={grid} />
        </div>
      )}
      {plan.data && count === 1 && !rail && (
        <p className="sr-only">
          {plan.data.capacity.filter((c) => c.day === day).map((c) => freeText(c))}
        </p>
      )}
    </div>
  );
}

function WeekStrip({
  week,
  day,
  today,
  pick,
  busy,
}: {
  week: string[];
  day: string;
  today: string;
  pick: (day: string) => void;
  busy: Set<string>;
}) {
  return (
    <div role="group" aria-label="Pick a day" className="mb-3 grid grid-cols-7">
      {week.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={d === day}
          onClick={() => pick(d)}
          className="flex min-h-14 flex-col items-center justify-center gap-1 rounded-control text-caption text-muted"
        >
          <span className="sr-only">
            {longDay(d)}
            {d === today && ", today"}
          </span>
          <span aria-hidden>{weekday(d, "narrow")}</span>
          <span
            aria-hidden
            className={cx(
              "num inline-flex size-8 items-center justify-center rounded-full text-label",
              d === day
                ? "bg-ink text-bg"
                : d === today
                  ? "border border-faint text-ink"
                  : "text-ink",
            )}
          >
            {dayNumber(d)}
          </span>
          <span
            className={cx("size-1 rounded-full", busy.has(d) ? "bg-faint" : "bg-transparent")}
          />
        </button>
      ))}
    </div>
  );
}
