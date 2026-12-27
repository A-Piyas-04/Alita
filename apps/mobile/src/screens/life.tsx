import {
  type Area,
  type Habit,
  LIFE_TYPES,
  type Life,
  type LifeForm,
  type LifeGroup,
  addDays,
  inArea,
  midSentence,
  monthName,
  relativeDay,
  todayKey,
  when,
} from "@alita/api-client";
import { Plus } from "@/components/icons";
import { useState } from "react";
import { View } from "react-native";
import { useDialog } from "@/components/dialogs/context";
import { Page, Title } from "@/components/page";
import { CheckCircle } from "@/components/planner/lists";
import { Sheet } from "@/components/sheet";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { Button, Empty, Item, List, RowButton, Section, Tabs } from "@/components/ui";
import { calls, useAction, useLife, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useNow } from "@/lib/now";
import { useColors } from "@/lib/theme";

const VIEWS = [
  { value: "now", label: "Now" },
  { value: "decisions", label: "Decisions" },
  { value: "chapters", label: "Chapters" },
] as const;

export function LifeScreen() {
  useOpenFromLink();
  const life = useLife();
  const [view, setView] = useState<(typeof VIEWS)[number]["value"]>("now");
  const [adding, setAdding] = useState(false);
  return (
    <Page nested>
      <Title
        nested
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
            {view === "now" && <Now life={data} />}
            {view === "decisions" && <Decisions life={data} />}
            {view === "chapters" && <Chapters life={data} />}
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
  const areas = life.areas.filter((a) => !a.archived_at);
  const rest = inArea(life, null, new Set(areas.map((a) => a.id)));
  return (
    <View style={{ gap: 36 }}>
      {areas.map((a) => (
        <AreaBlock key={a.id} area={a} life={life} />
      ))}
      {rest.some((g) => g.rows.length) && (
        <Section title="Not in an area yet">
          <Groups groups={rest} />
        </Section>
      )}
    </View>
  );
}

function AreaBlock({ area, life }: { area: Area; life: Life }) {
  const open = useDialog();
  const groups = inArea(life, area.id);
  return (
    <Section
      title={area.name}
      action={
        <Button
          small
          look="bare"
          label={`Edit ${area.name}`}
          onPress={() => open({ kind: "life", type: "areas", id: area.id })}
        >
          Edit
        </Button>
      }
    >
      {area.is_protected && (
        <T size="label" tone="faint" style={{ marginTop: -8, marginBottom: 8 }}>
          Protected: work is never planned over it.
        </T>
      )}
      {groups.some((g) => g.rows.length) ? (
        <Groups groups={groups} />
      ) : (
        <T size="label" tone="muted">
          Nothing here yet.
        </T>
      )}
    </Section>
  );
}

const Groups = ({ groups }: { groups: LifeGroup[] }) => (
  <List>
    {groups.map(
      (g) =>
        g.rows.length > 0 && (
          <Item key={g.label} style={{ paddingTop: 12, paddingBottom: 4 }}>
            <T size="label" tone="faint">
              {g.label}
            </T>
            {g.rows.map((r) => (
              <Row key={r.id} row={r} type={g.type} />
            ))}
          </Item>
        ),
    )}
  </List>
);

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
  );
}
