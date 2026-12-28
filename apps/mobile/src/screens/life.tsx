import {
  type Area,
  type Habit,
  LIFE_TYPES,
  type Life,
  type LifeForm,
  type LifeGroup,
  addDays,
  insideOf,
  lifeNow,
  midSentence,
  monthName,
  relativeDay,
  todayKey,
  when,
} from "@alita/api-client";
import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { ChevronDown, Plus, Shield } from "@/components/icons";
import { useDialog } from "@/components/dialogs/context";
import { Page, Title } from "@/components/page";
import { CheckCircle } from "@/components/planner/lists";
import { Sheet } from "@/components/sheet";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import {
  Button,
  Empty,
  Fold,
  Item,
  List,
  Plate,
  RowButton,
  Section,
  Swap,
  Tabs,
  Wrap,
} from "@/components/ui";
import { OrdinaryWeek } from "@/components/week";
import { calls, useAction, useLife, useMe, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useNow } from "@/lib/now";
import { EASE, MAKES_ROOM } from "@/lib/motion";
import { motion, radius, useColors, useDepth } from "@/lib/theme";

const VIEWS = [
  { value: "now", label: "Now" },
  { value: "week", label: "Week" },
  { value: "decisions", label: "Decisions" },
  { value: "chapters", label: "Chapters" },
] as const;

export function LifeScreen() {
  useOpenFromLink();
  const life = useLife();
  const me = useMe();
  // In the address, so a card or a setting can lead straight to one of them.
  const asked = useLocalSearchParams<{ tab?: string }>().tab;
  const view = (VIEWS.find((v) => v.value === asked) ?? VIEWS[0]).value;
  const setView = (tab: (typeof VIEWS)[number]["value"]) => router.setParams({ tab });
  const [adding, setAdding] = useState(false);
  return (
    <Page>
      <Title
        action={
          <Button small icon={Plus} onPress={() => setAdding(true)}>
            Add
          </Button>
        }
      >
        Life Hub
      </Title>
      <Show query={life} lines={8} label="Loading your life">
        {(data) => (
          <View style={{ gap: 24 }}>
            {data.proposals.length > 0 && <Proposals life={data} />}
            <Tabs label="Show" value={view} onChange={setView} options={VIEWS} />
            <Swap id={view} order={VIEWS.findIndex((v) => v.value === view)}>
              {view === "now" && <Now life={data} />}
              {view === "week" && (
                <Show query={me} label="Loading your week">
                  {(profile) => <OrdinaryWeek life={data} me={profile} />}
                </Show>
              )}
              {view === "decisions" && <Decisions life={data} />}
              {view === "chapters" && <Chapters life={data} />}
            </Swap>
          </View>
        )}
      </Show>
      {adding && <Add onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Add({ onClose }: { onClose: () => void }) {
  const open = useDialog();
  return (
    <Sheet title="What would you like to add?" onClose={onClose}>
      {LIFE_TYPES.map((t) => (
        <RowButton
          key={t.type}
          onPress={() => {
            onClose();
            open({ kind: "life", type: t.type });
          }}
        >
          <T weight="500">{t.label}</T>
          <T size="label" tone="muted">
            {t.hint}
          </T>
        </RowButton>
      ))}
    </Sheet>
  );
}

function Proposals({ life }: { life: Life }) {
  const open = useDialog();
  return (
    <Section title="Is this right?">
      <List>
        {life.proposals.map((a) => (
          <Item key={a.id} style={{ paddingVertical: 16, gap: 4, alignItems: "flex-start" }}>
            <T weight="500">{a.title}</T>
            <T size="label" tone="muted">
              {a.rationale}
            </T>
            <Button
              small
              look="review"
              style={{ marginTop: 8 }}
              onPress={() => open({ kind: "approval", id: a.id })}
            >
              Review
            </Button>
          </Item>
        ))}
      </List>
    </Section>
  );
}

function Now({ life }: { life: Life }) {
  const dialog = useDialog();
  const { habits, full, empty } = lifeNow(life);
  const [open, setOpen] = useState(() => new Set(full.slice(0, 1).map((p) => p.id)));
  const flip = (id: string) =>
    setOpen((was) => {
      const now = new Set(was);
      if (!now.delete(id)) now.add(id);
      return now;
    });
  return (
    <View style={{ gap: 32 }}>
      {habits.length > 0 && (
        <Section title="Habits">
          <List>
            {habits.map((r) => (
              <Item key={r.id}>
                <Row row={r} type="habits" />
              </Item>
            ))}
          </List>
        </Section>
      )}
      <Section title="Areas">
        <View style={{ gap: 12 }}>
          {full.map((p) => (
            <AreaBlock key={p.id} {...p} open={open.has(p.id)} onFlip={() => flip(p.id)} />
          ))}
        </View>
        {empty.length > 0 && (
          <Animated.View layout={MAKES_ROOM} style={{ marginTop: full.length ? 24 : 0, gap: 10 }}>
            <T size="label" tone="muted">
              Nothing in these yet
            </T>
            <Wrap gap={10}>
              {empty.map((a) => (
                <Button
                  key={a.id}
                  small
                  onPress={() => dialog({ kind: "life", type: "areas", id: a.id })}
                >
                  {a.name}
                </Button>
              ))}
            </Wrap>
          </Animated.View>
        )}
      </Section>
    </View>
  );
}

function AreaBlock({
  area,
  name,
  groups,
  open,
  onFlip,
}: {
  area: Area | null;
  name: string;
  groups: LifeGroup[];
  open: boolean;
  onFlip: () => void;
}) {
  const c = useColors();
  const { plate } = useDepth();
  const dialog = useDialog();
  const turn = useSharedValue(open ? 1 : 0);
  useEffect(
    () => turn.set(withTiming(open ? 1 : 0, { duration: motion.base, easing: EASE })),
    [turn, open],
  );
  const turns = useAnimatedStyle(() => ({ transform: [{ rotateX: `${turn.get() * 180}deg` }] }));
  return (
    <Animated.View
      layout={MAKES_ROOM}
      style={[plate, { borderRadius: radius.card, overflow: "hidden" }]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={onFlip}
        style={styles.area}
      >
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <T weight="500" style={{ flexShrink: 1 }}>
              {name}
            </T>
            {area?.is_protected && (
              <Shield size={14} color={c.textFaint} accessibilityLabel="Protected" />
            )}
          </View>
          <T size="label" tone="muted" num>
            {insideOf(groups)}
          </T>
        </View>
        <Animated.View style={turns}>
          <ChevronDown size={18} color={c.textFaint} />
        </Animated.View>
      </Pressable>
      <Fold open={open}>
        <View style={{ paddingHorizontal: 18, paddingBottom: 10 }}>
          {area?.is_protected && (
            <T size="label" tone="muted" style={{ marginBottom: 8 }}>
              Protected: work is never planned over it.
            </T>
          )}
          <Groups groups={groups} />
          {area && (
            <Button
              small
              look="bare"
              label={`Edit this area: ${area.name}`}
              style={{ alignSelf: "flex-start", marginLeft: -14 }}
              onPress={() => dialog({ kind: "life", type: "areas", id: area.id })}
            >
              Edit this area
            </Button>
          )}
        </View>
      </Fold>
    </Animated.View>
  );
}

function Groups({ groups }: { groups: LifeGroup[] }) {
  const c = useColors();
  return groups.map((g) => (
    <View
      key={g.label}
      style={{ paddingTop: 12, paddingBottom: 4, borderTopWidth: 1, borderColor: `${c.border}B3` }}
    >
      <T size="label" tone="faint">
        {g.label}
      </T>
      {g.rows.map((r) => (
        <Row key={r.id} row={r} type={g.type} />
      ))}
    </View>
  ));
}

function Row({ row, type }: { row: LifeGroup["rows"][number]; type: LifeForm }) {
  const open = useDialog();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <RowButton
        style={{ flex: 1, minHeight: 48, paddingVertical: 10 }}
        onPress={() => open({ kind: "life", type, id: row.id })}
      >
        <T>{row.name}</T>
        {row.note && (
          <T size="label" tone="muted" num numberOfLines={2}>
            {row.note}
          </T>
        )}
      </RowButton>
      {row.habit && <Ticks habit={row.habit} />}
    </View>
  );
}

/** The last seven days and today's tick. No streaks, no scores. */
function Ticks({ habit }: { habit: Habit }) {
  const c = useColors();
  const tz = useTz();
  const today = todayKey(useNow(), tz);
  const done = new Set(habit.done_dates);
  const on = done.has(today);
  const log = useAction((yes: boolean) => calls.logHabit(habit.id, yes), {
    refresh: ["life", "planner", "today"],
  });
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      {Array.from({ length: 6 }, (_, i) => addDays(today, i - 6)).map((d) => (
        <View
          key={d}
          style={{
            width: 6,
            height: 6,
            borderRadius: 3,
            backgroundColor: done.has(d) ? c.steelMid : c.border,
          }}
        />
      ))}
      <CheckCircle
        label={`${habit.title} today`}
        done={on}
        busy={log.isPending}
        onPress={() => log.mutate(!on)}
      />
    </View>
  );
}

function Decisions({ life }: { life: Life }) {
  const tz = useTz();
  const open = useDialog();
  const list = life.decisions.filter((d) => d.status !== "dropped");
  if (!list.length)
    return (
      <Empty>
        No decisions yet. Tell me what you’re torn about, and I’ll lay out the options and remember
        what you chose.
      </Empty>
    );
  return (
    <List>
      {list.map((d) => {
        const decided = d.decided_at ? `, ${midSentence(relativeDay(d.decided_at, tz))}` : "";
        return (
          <Item key={d.id}>
            <RowButton onPress={() => open({ kind: "life", type: "decisions", id: d.id })}>
              <T weight="500">{d.title}</T>
              <T size="label" tone="muted" num>
                {d.status === "open"
                  ? "Still open"
                  : `You chose ${d.choice ?? "something"}${decided}`}
                {d.reasoning && `. ${d.reasoning}`}
                {d.revisit_at && `. Look again ${midSentence(when(d.revisit_at, tz))}`}
              </T>
            </RowButton>
          </Item>
        );
      })}
    </List>
  );
}

const monthYear = (day: string) => `${monthName(day)} ${day.slice(0, 4)}`;

function Chapters({ life }: { life: Life }) {
  const c = useColors();
  const open = useDialog();
  const past = life.responsibilities
    .filter((r) => r.status === "archived")
    .sort((a, b) => (b.ended_on ?? b.updated_at).localeCompare(a.ended_on ?? a.updated_at));
  if (!past.length)
    return (
      <Empty>
        No finished chapters yet. When a role ends, it moves here with its history. Nothing gets
        deleted.
      </Empty>
    );
  return (
    <Plate>
      <View style={{ borderLeftWidth: 1, borderColor: c.border, marginLeft: 4 }}>
        {past.map((r) => (
          <RowButton
            key={r.id}
            style={{ paddingLeft: 20 }}
            onPress={() => open({ kind: "life", type: "responsibilities", id: r.id })}
          >
            <View
              style={{
                position: "absolute",
                left: -5,
                top: 18,
                width: 9,
                height: 9,
                borderRadius: 5,
                backgroundColor: c.steelMid,
              }}
            />
            <T size="label" tone="faint" num>
              {r.started_on && `${monthYear(r.started_on)} to `}
              {monthYear(r.ended_on ?? r.updated_at.slice(0, 10))}
            </T>
            <T weight="500">{r.title}</T>
            {r.notes && (
              <T size="label" tone="muted">
                {r.notes}
              </T>
            )}
          </RowButton>
        ))}
      </View>
    </Plate>
  );
}

const styles = StyleSheet.create({
  area: {
    minHeight: 68,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
});
