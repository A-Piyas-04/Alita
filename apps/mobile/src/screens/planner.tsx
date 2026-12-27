import {
  addDays,
  dayNumber,
  isoWeekday,
  keys,
  longDay,
  span,
  todayKey,
  weekday,
} from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, WandSparkles } from "@/components/icons";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useDialog } from "@/components/dialogs/context";
import { Screen, Title } from "@/components/page";
import { DayView } from "@/components/planner/day";
import { PromiseList, TaskList } from "@/components/planner/lists";
import { Sheet } from "@/components/sheet";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, IconButton, RowButton, Tabs } from "@/components/ui";
import { calls, useMe, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useNow } from "@/lib/now";
import { usePlan } from "@/lib/plan";
import { useColors } from "@/lib/theme";

const VIEWS = [
  { value: "calendar", label: "Calendar" },
  { value: "tasks", label: "Tasks" },
  { value: "promises", label: "Promises" },
] as const;
type Showing = (typeof VIEWS)[number]["value"];
const ADD = {
  calendar: { label: "Event", open: { kind: "event" } },
  tasks: { label: "Task", open: { kind: "task" } },
  promises: { label: "Promise", open: { kind: "promise" } },
} as const;

export function PlannerScreen() {
  useOpenFromLink();
  const open = useDialog();
  const [view, setView] = useState<Showing>("calendar");
  return (
    <Screen>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <Title
          action={
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Replan />
              <Button look="primary" small icon={Plus} onPress={() => open(ADD[view].open)}>
                {ADD[view].label}
              </Button>
            </View>
          }
        >
          Planner
        </Title>
        <View style={{ marginTop: -8, marginBottom: 12 }}>
          <Tabs label="View" value={view} onChange={setView} options={VIEWS} />
        </View>
      </View>
      {view === "calendar" ? (
        <Calendar />
      ) : (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 40 }}
        >
          {view === "tasks" ? <TaskList /> : <PromiseList />}
        </ScrollView>
      )}
    </Screen>
  );
}

const SCOPES = [
  { scope: "today", label: "Plan today" },
  { scope: "tomorrow", label: "Plan tomorrow" },
  { scope: "week", label: "Plan the week" },
] as const;

function Replan() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button small icon={WandSparkles} onPress={() => setOpen(true)}>
        Plan
      </Button>
      {open && (
        <Sheet title="What should I plan?" onClose={() => setOpen(false)}>
          <T tone="muted" style={{ marginBottom: 8 }}>
            I’ll show you the changes first. Nothing moves until you say so.
          </T>
          {SCOPES.map((s) => (
            <Scope key={s.scope} {...s} onDone={() => setOpen(false)} />
          ))}
        </Sheet>
      )}
    </>
  );
}

function Scope({ scope, label, onDone }: (typeof SCOPES)[number] & { onDone: () => void }) {
  const plan = usePlan(scope);
  return (
    <RowButton onPress={() => plan.mutate(undefined, { onSettled: onDone })}>
      <T tone={plan.isPending ? "muted" : "text"}>
        {plan.isPending ? "Looking at your time" : label}
      </T>
    </RowButton>
  );
}

function Calendar() {
  const tz = useTz();
  const today = todayKey(useNow(), tz);
  const weekend = useMe().data?.weekend_days ?? [6, 7];
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked ?? today;
  // The week starts right after the weekend, wherever the weekend is.
  const firstDay = (Math.max(...weekend.filter((d) => !weekend.includes((d % 7) + 1)), 0) % 7) + 1;
  const week = span(addDays(day, -((isoWeekday(day) - firstDay + 7) % 7)), 7);
  const [from, to] = [week[0]!, week[6]!];
  const plan = useQuery({
    queryKey: [...keys.planner, from, to],
    queryFn: () => calls.planner(from, to),
    placeholderData: keepPreviousData,
  });
  const busy = new Set(
    plan.data?.capacity.filter((x) => x.planned > 0 || x.open === 0).map((x) => x.day),
  );
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{ flexDirection: "row", alignItems: "center", paddingLeft: 20, paddingRight: 8 }}
      >
        <T size="heading" num accessibilityRole="header" style={{ flex: 1 }}>
          {longDay(day)}
        </T>
        {day !== today && (
          <Button small look="bare" onPress={() => setPicked(null)}>
            Today
          </Button>
        )}
        <IconButton
          icon={ChevronLeft}
          label="Previous week"
          onPress={() => setPicked(addDays(day, -7))}
        />
        <IconButton
          icon={ChevronRight}
          label="Next week"
          onPress={() => setPicked(addDays(day, 7))}
        />
      </View>
      <WeekStrip week={week} day={day} today={today} busy={busy} pick={setPicked} />
      {plan.data ? (
        <DayView plan={plan.data} day={day} today={today} />
      ) : (
        <View style={{ paddingHorizontal: 20 }}>
          <Show query={plan} lines={6} label="Loading your calendar">
            {() => null}
          </Show>
        </View>
      )}
    </View>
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
  const c = useColors();
  return (
    <View style={{ flexDirection: "row", paddingHorizontal: 12, paddingBottom: 4 }}>
      {week.map((d) => (
        <Pressable
          key={d}
          accessibilityRole="button"
          accessibilityLabel={`${longDay(d)}${d === today ? ", today" : ""}${busy.has(d) ? ", has work planned" : ""}`}
          accessibilityState={{ selected: d === day }}
          onPress={() => pick(d)}
          style={{ flex: 1, minHeight: 60, alignItems: "center", justifyContent: "center", gap: 3 }}
        >
          <T size="caption" tone="muted" maxFontSizeMultiplier={1.3}>
            {weekday(d, "narrow")}
          </T>
          <View
            style={{
              minWidth: 32,
              minHeight: 32,
              borderRadius: 999,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: d === day ? c.text : undefined,
              borderWidth: d === today && d !== day ? 1 : 0,
              borderColor: c.textFaint,
            }}
          >
            <T size="label" num tone={d === day ? "bg" : "text"} maxFontSizeMultiplier={1.3}>
              {dayNumber(d)}
            </T>
          </View>
          <View
            style={{
              width: 4,
              height: 4,
              borderRadius: 2,
              backgroundColor: busy.has(d) ? c.textFaint : undefined,
            }}
          />
        </Pressable>
      ))}
    </View>
  );
}
