import {
  addDays,
  dayNumber,
  isoWeekday,
  keys,
  longDay,
  newEventAt,
  span,
  todayKey,
  weekday,
} from "@alita/api-client";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, WandSparkles } from "@/components/icons";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { type LayoutRectangle, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDialog } from "@/components/dialogs/context";
import { Screen, Title } from "@/components/page";
import { DayView } from "@/components/planner/day";
import { PromiseList, TaskList } from "@/components/planner/lists";
import { ReminderList } from "@/components/planner/reminders";
import { Sheet } from "@/components/sheet";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, IconButton, Stack, Swap, Tabs, Thumb } from "@/components/ui";
import { calls, useMe, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useNow } from "@/lib/now";
import { nowOn } from "@/lib/place";
import { usePlan } from "@/lib/plan";
import { DOCK, radius, useColors, useDepth } from "@/lib/theme";

const VIEWS = [
  { value: "calendar", label: "Calendar" },
  { value: "tasks", label: "Tasks" },
  { value: "promises", label: "Promises" },
  { value: "reminders", label: "Reminders" },
] as const;
type Showing = (typeof VIEWS)[number]["value"];
const ADD = {
  calendar: { label: "New event", open: { kind: "event" } },
  tasks: { label: "New task", open: { kind: "task" } },
  promises: { label: "New promise", open: { kind: "promise" } },
  reminders: { label: "New reminder", open: { kind: "reminder" } },
} as const;

export function PlannerScreen() {
  useOpenFromLink();
  const open = useDialog();
  // In the address, so she can open a list or a day and knows which one is open.
  const { tab, day } = useLocalSearchParams<{ tab?: string; day?: string }>();
  const view: Showing = VIEWS.find((v) => v.value === tab)?.value ?? "calendar";
  const setView = (to: Showing) => router.setParams({ tab: to });
  const tz = useTz();
  const picked = day && /^\d{4}-\d\d-\d\d$/.test(day) ? day : null;
  const setPicked = (to: string | null) => router.setParams({ day: to ?? undefined });
  useEffect(() => nowOn(picked), [picked]);
  const { bottom } = useSafeAreaInsets();
  return (
    <Screen>
      <View style={{ paddingHorizontal: 20, paddingTop: 12 }}>
        <Title
          action={
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Replan />
              <Button
                look="primary"
                small
                short
                icon={Plus}
                onPress={() =>
                  open(
                    view === "calendar"
                      ? {
                          kind: "event",
                          draft: { starts_at: newEventAt(picked ?? todayKey(new Date(), tz), tz) },
                        }
                      : ADD[view].open,
                  )
                }
              >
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
      <Swap id={view} order={VIEWS.findIndex((v) => v.value === view)} style={{ flex: 1 }}>
        {view === "calendar" ? (
          <Calendar picked={picked} setPicked={setPicked} />
        ) : (
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 32 + DOCK + bottom }}
          >
            {view === "tasks" && <TaskList />}
            {view === "promises" && <PromiseList />}
            {view === "reminders" && <ReminderList />}
          </ScrollView>
        )}
      </Swap>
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
        Plan for me
      </Button>
      {open && (
        <Sheet title="What should I plan?" onClose={() => setOpen(false)}>
          <T tone="muted" style={{ marginBottom: 20 }}>
            I’ll show you the changes first. Nothing moves until you say so.
          </T>
          <Stack gap={12}>
            {SCOPES.map((s) => (
              <Scope key={s.scope} {...s} onDone={() => setOpen(false)} />
            ))}
          </Stack>
        </Sheet>
      )}
    </>
  );
}

function Scope({ scope, label, onDone }: (typeof SCOPES)[number] & { onDone: () => void }) {
  const plan = usePlan(scope);
  return (
    <Button busy={plan.isPending} onPress={() => plan.mutate(undefined, { onSettled: onDone })}>
      {plan.isPending ? "Looking at your time" : label}
    </Button>
  );
}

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
        <Swap id={day} order={Date.parse(day)} style={{ flex: 1 }}>
          <DayView plan={plan.data} day={day} today={today} />
        </Swap>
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
  const { plate } = useDepth();
  const [places, setPlaces] = useState<Record<number, LayoutRectangle>>({});
  const place = places[week.indexOf(day)];
  return (
    <View
      style={[
        plate,
        {
          flexDirection: "row",
          marginHorizontal: 16,
          marginTop: 4,
          marginBottom: 12,
          padding: 4,
          borderRadius: radius.card,
        },
      ]}
    >
      {place && <Thumb place={place} kind="ink" round={radius.card - 4} />}
      {week.map((d, i) => (
        <Pressable
          key={weekday(d, "long")}
          accessibilityRole="button"
          accessibilityLabel={`${longDay(d)}${d === today ? ", today" : ""}${busy.has(d) ? ", has work planned" : ""}`}
          accessibilityState={{ selected: d === day }}
          onPress={() => pick(d)}
          onLayout={(e) => {
            const { layout } = e.nativeEvent;
            setPlaces((all) => ({ ...all, [i]: layout }));
          }}
          style={{ flex: 1, minHeight: 60, alignItems: "center", justifyContent: "center", gap: 2 }}
        >
          <T size="caption" tone={d === day ? "bg" : "muted"} maxFontSizeMultiplier={1.3}>
            {weekday(d, "narrow")}
          </T>
          <T
            size="heading"
            num
            tone={d === day ? "bg" : "text"}
            maxFontSizeMultiplier={1.3}
            style={d === today && { textDecorationLine: "underline" }}
          >
            {dayNumber(d)}
          </T>
          <View
            style={{
              width: 4,
              height: 4,
              borderRadius: 2,
              backgroundColor: busy.has(d) ? (d === day ? c.bg : c.textFaint) : undefined,
            }}
          />
        </Pressable>
      ))}
    </View>
  );
}
