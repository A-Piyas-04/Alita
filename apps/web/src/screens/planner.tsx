"use client";

import {
  addDays,
  dayNumber,
  freeText,
  isoWeekday,
  keys,
  longDay,
  monthName,
  newEventAt,
  span,
  todayKey,
  weekday,
} from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { Trouble } from "@/components/show";
import { useDialog } from "@/components/dialogs/context";
import { WeekGrid, useGrid, useNow } from "@/components/planner/grid";
import { ReminderList } from "@/components/planner/reminders";
import { PromiseList, Rail, TaskList } from "@/components/planner/tasks";
import { Page } from "@/components/shell";
import {
  Button,
  IconButton,
  KEY,
  Loading,
  Menu,
  PageTitle,
  Swap,
  Tabs,
  cx,
  useThumb,
} from "@/components/ui";
import { calls, useMe, useTz } from "@/lib/data";
import { useDay, useOpenFromLink, useTab } from "@/lib/link";
import { usePlanToday } from "./today";

const VIEWS = [
  { value: "calendar", label: "Calendar" },
  { value: "tasks", label: "Tasks" },
  { value: "promises", label: "Promises" },
  { value: "reminders", label: "Reminders" },
] as const;

export function PlannerScreen() {
  useOpenFromLink();
  const open = useDialog();
  const [view, setView] = useTab(VIEWS);
  const tz = useTz();
  const [picked, setPicked] = useDay();
  const today = usePlanToday("today");
  const tomorrow = usePlanToday("tomorrow");
  const week = usePlanToday("week");
  const planning = today.isPending || tomorrow.isPending || week.isPending;
  return (
    <Page width="full">
      <PageTitle
        action={
          <div className="flex gap-2.5">
            <Menu
              className={KEY}
              button={
                <>
                  {planning ? "Planning" : "Plan for me"}
                  <ChevronDown size={16} aria-hidden className="-mr-1 text-muted" />
                </>
              }
              items={[
                { label: "Today", onSelect: () => today.mutate() },
                { label: "Tomorrow", onSelect: () => tomorrow.mutate() },
                { label: "This week", onSelect: () => week.mutate() },
              ]}
            />
            <Button
              look="primary"
              className="max-sm:px-3.5"
              onClick={() =>
                open(
                  view === "promises"
                    ? { kind: "promise" }
                    : view === "reminders"
                      ? { kind: "reminder" }
                      : view === "tasks"
                        ? { kind: "task" }
                        : {
                            kind: "event",
                            draft: {
                              starts_at: newEventAt(picked ?? todayKey(new Date(), tz), tz),
                            },
                          },
                )
              }
            >
              <Plus size={18} aria-hidden />
              <span className="max-sm:sr-only">
                {
                  { calendar: "Event", tasks: "Task", promises: "Promise", reminders: "Reminder" }[
                    view
                  ]
                }
              </span>
            </Button>
          </div>
        }
      >
        Planner
      </PageTitle>
      <div className="mb-5">
        <Tabs label="View" value={view} onChange={setView} options={VIEWS} />
      </div>
      <Swap id={view} order={VIEWS.findIndex((v) => v.value === view)}>
        {view === "calendar" && <Calendar picked={picked} setPicked={setPicked} />}
        {view === "tasks" && <TaskList />}
        {view === "promises" && <PromiseList />}
        {view === "reminders" && <ReminderList />}
      </Swap>
    </Page>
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

const RAIL = 176;
const dayOrder = (day: string) => Date.parse(day) / 86_400_000;

function Calendar({
  picked,
  setPicked,
}: {
  picked: string | null;
  setPicked: (day: string | null) => void;
}) {
  const tz = useTz();
  const today = todayKey(useNow(), tz);
  const weekend = useMe().data?.weekend_days ?? [6, 7];
  const [ref, width] = useWidth();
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
          <Swap id={days.join()} order={dayOrder(days[0]!)}>
            <WeekGrid plan={plan.data} days={days} grid={grid} />
          </Swap>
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
  const [track, thumb] = useThumb(day);
  return (
    <div
      ref={track}
      role="group"
      aria-label="Pick a day"
      className="plate relative mb-4 grid grid-cols-7 rounded-card p-1"
    >
      {thumb && (
        <span
          aria-hidden
          style={thumb}
          className="key key-ink pointer-events-none absolute top-0 left-0 rounded-[15px] [--deep:2px] !transition-[transform,width] !duration-(--motion-base)"
        />
      )}
      {week.map((d) => (
        <button
          key={d}
          type="button"
          aria-pressed={d === day}
          data-on={d === day || undefined}
          onClick={() => pick(d)}
          className={cx(
            "relative flex min-h-16 flex-col items-center justify-center gap-0.5 rounded-[15px] text-caption transition-colors duration-(--motion-base)",
            d === day ? "text-bg" : "text-muted",
          )}
        >
          <span className="sr-only">
            {longDay(d)}
            {d === today && ", today"}
          </span>
          <span aria-hidden>{weekday(d, "narrow")}</span>
          <span
            aria-hidden
            className={cx(
              "num text-heading font-semibold",
              d !== day && "text-ink",
              d === today && "underline decoration-2 underline-offset-4",
            )}
          >
            {dayNumber(d)}
          </span>
          <span
            className={cx("size-1 rounded-full", busy.has(d) ? "bg-current" : "bg-transparent")}
          />
        </button>
      ))}
    </div>
  );
}
