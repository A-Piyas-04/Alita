"use client";

import {
  type Approval,
  type Area,
  type Habit,
  type Life,
  addDays,
  ago,
  monthName,
  relativeDay,
  todayKey,
  when,
  midSentence,
} from "@alita/api-client";
import { Check, Plus } from "lucide-react";
import { useState } from "react";
import { type LifeForm, useDialog } from "@/components/dialogs/context";
import { Page } from "@/components/shell";
import { Show } from "@/components/show";
import { Button, Dialog, Empty, PageTitle, Section, Tabs, cx } from "@/components/ui";
import { calls, useAction, useLife, useTz } from "@/lib/data";
import { useOpenFromLink } from "@/lib/link";
import { useNow } from "@/components/planner/grid";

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
    <Page>
      <PageTitle
        action={
          <Button onClick={() => setAdding(true)}>
            <Plus size={18} aria-hidden /> Add
          </Button>
        }
      >
        Life Hub
      </PageTitle>
      <Show query={life} lines={8} label="Loading your life">
        {(data) => (
          <>
            {data.proposals.length > 0 && <Proposals items={data.proposals} />}
            <div className="mb-6">
              <Tabs label="Show" value={view} onChange={setView} options={VIEWS} />
            </div>
            {view === "now" && <Now life={data} />}
            {view === "decisions" && <Decisions life={data} />}
            {view === "chapters" && <Chapters life={data} />}
          </>
        )}
      </Show>
      {adding && <Add onClose={() => setAdding(false)} />}
    </Page>
  );
}

const TYPES: { type: LifeForm; label: string; hint: string }[] = [
  { type: "responsibilities", label: "Role", hint: "Student, intern, older sibling" },
  { type: "goals", label: "Goal", hint: "Something you want to reach" },
  { type: "projects", label: "Project", hint: "Work with an end" },
  { type: "people", label: "Person", hint: "Someone who matters" },
  { type: "habits", label: "Habit", hint: "Something you do regularly" },
  { type: "decisions", label: "Decision", hint: "A question you're weighing" },
  { type: "areas", label: "Area", hint: "A part of your life" },
];

function Add({ onClose }: { onClose: () => void }) {
  const open = useDialog();
  return (
    <Dialog title="What would you like to add?" onClose={onClose}>
      <ul className="-mx-3">
        {TYPES.map((t) => (
          <li key={t.type}>
            <button
              type="button"
              onClick={() => {
                onClose();
                open({ kind: "life", type: t.type });
              }}
              className="block min-h-14 w-full rounded-control px-3 py-2 text-left hover:bg-raised"
            >
              <span className="block font-medium">{t.label}</span>
              <span className="block text-label text-muted">{t.hint}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function Proposals({ items }: { items: Approval[] }) {
  const open = useDialog();
  return (
    <Section title="Is this right?" className="mb-8">
      <ul className="divide-y divide-line border-y border-line">
        {items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
            <div className="min-w-60 flex-1">
              <p className="font-medium">{a.title}</p>
              <p className="text-label text-muted">{a.rationale}</p>
            </div>
            <Button
              small
              className="text-accent"
              onClick={() => open({ kind: "approval", id: a.id })}
            >
              Review
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const LIVE = new Set(["active", "paused"]);

function Now({ life }: { life: Life }) {
  const areas = life.areas.filter((a) => !a.archived_at);
  const rest = inArea(life, null, new Set(areas.map((a) => a.id)));
  return (
    <div className="space-y-10">
      {areas.map((a) => (
        <AreaBlock key={a.id} area={a} life={life} />
      ))}
      {rest.some((g) => g.rows.length) && (
        <Section title="Not in an area yet">
          <Groups groups={rest} />
        </Section>
      )}
    </div>
  );
}

interface Group {
  label: string;
  type: LifeForm;
  rows: { id: string; name: string; note: string | null; habit?: Habit }[];
}

function inArea(life: Life, area: string | null, known?: Set<string>): Group[] {
  const here = (x: { area_id?: string | null }) =>
    area ? x.area_id === area : !x.area_id || !known?.has(x.area_id);
  const paused = (s: string) => (s === "paused" ? "Paused" : null);
  return [
    {
      label: "Roles",
      type: "responsibilities",
      rows: life.responsibilities
        .filter((r) => here(r) && LIVE.has(r.status))
        .map((r) => ({ id: r.id, name: r.title, note: paused(r.status) ?? r.notes ?? null })),
    },
    {
      label: "Goals",
      type: "goals",
      rows: life.goals
        .filter((g) => here(g) && LIVE.has(g.status))
        .map((g) => ({
          id: g.id,
          name: g.title,
          note:
            [
              paused(g.status),
              g.progress > 0 && `${g.progress}% there`,
              g.target_date && `by ${shortDate(g.target_date)}`,
            ]
              .filter(Boolean)
              .join(", ") ||
            (g.why ?? null),
        })),
    },
    {
      label: "Projects",
      type: "projects",
      rows: life.projects
        .filter((p) => here(p) && LIVE.has(p.status))
        .map((p) => ({
          id: p.id,
          name: p.title,
          note:
            paused(p.status) ??
            (p.target_date ? `By ${shortDate(p.target_date)}` : (p.notes ?? null)),
        })),
    },
    {
      label: "People",
      type: "people",
      rows: life.people
        .filter((p) => here(p) && !p.archived_at)
        .map((p) => ({
          id: p.id,
          name: p.name,
          note:
            [p.relation, p.last_contact_at && `last talked ${ago(p.last_contact_at)}`]
              .filter(Boolean)
              .join(", ") || null,
        })),
    },
    {
      label: "Habits",
      type: "habits",
      rows: life.habits
        .filter((h) => here(h) && h.active)
        .map((h) => ({ id: h.id, name: h.title, note: null, habit: h })),
    },
  ];
}

const shortDate = (day: string) => `${Number(day.slice(8))} ${monthName(day)}`;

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
          aria-label={`Edit ${area.name}`}
          onClick={() => open({ kind: "life", type: "areas", id: area.id })}
        >
          Edit
        </Button>
      }
    >
      {area.is_protected && (
        <p className="-mt-2 mb-2 text-label text-faint">
          Protected: work is never planned over it.
        </p>
      )}
      {groups.some((g) => g.rows.length) ? (
        <Groups groups={groups} />
      ) : (
        <p className="text-label text-muted">Nothing here yet.</p>
      )}
    </Section>
  );
}

const Groups = ({ groups }: { groups: Group[] }) => (
  <dl className="border-t border-line">
    {groups.map(
      (g) =>
        g.rows.length > 0 && (
          <div
            key={g.label}
            className="grid border-b border-line py-1 sm:grid-cols-[7rem_minmax(0,1fr)]"
          >
            <dt className="pt-3 text-label text-faint">{g.label}</dt>
            <dd>
              <ul>
                {g.rows.map((r) => (
                  <Row key={r.id} row={r} type={g.type} />
                ))}
              </ul>
            </dd>
          </div>
        ),
    )}
  </dl>
);

function Row({ row, type }: { row: Group["rows"][number]; type: LifeForm }) {
  const open = useDialog();
  return (
    <li className="flex items-center gap-2">
      <button
        type="button"
        onClick={() => open({ kind: "life", type, id: row.id })}
        className="min-h-12 min-w-0 flex-1 py-2.5 text-left"
      >
        <span className="wrap-anywhere">{row.name}</span>
        {row.note && <span className="block truncate text-label text-muted">{row.note}</span>}
      </button>
      {row.habit && <Ticks habit={row.habit} />}
    </li>
  );
}

/** The last seven days and today's tick. No streaks, no scores. */
function Ticks({ habit }: { habit: Habit }) {
  const tz = useTz();
  const today = todayKey(useNow(), tz);
  const done = new Set(habit.done_dates);
  const on = done.has(today);
  const log = useAction((yes: boolean) => calls.logHabit(habit.id, yes), {
    refresh: ["life", "planner", "today"],
  });
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="flex gap-1">
        {Array.from({ length: 6 }, (_, i) => addDays(today, i - 6)).map((d) => (
          <span
            key={d}
            className={cx("size-1.5 rounded-full", done.has(d) ? "bg-steel" : "bg-line")}
          />
        ))}
      </span>
      <button
        type="button"
        aria-pressed={on}
        aria-label={`${habit.title} today`}
        title={on ? "Done today" : "Mark as done today"}
        disabled={log.isPending}
        onClick={() => log.mutate(!on)}
        className="inline-flex size-12 items-center justify-center"
      >
        <span
          className={cx(
            "inline-flex size-6 items-center justify-center rounded-full border",
            on ? "border-ink bg-ink text-bg" : "border-faint text-transparent hover:text-ink",
          )}
        >
          <Check size={14} aria-hidden />
        </span>
      </button>
    </span>
  );
}

function Decisions({ life }: { life: Life }) {
  const tz = useTz();
  const open = useDialog();
  const list = life.decisions.filter((d) => d.status !== "dropped");
  if (!list.length)
    return (
      <Empty>
        No decisions yet. Tell me what you&apos;re torn about, and I&apos;ll lay out the options and
        remember what you chose.
      </Empty>
    );
  return (
    <ul className="divide-y divide-line border-y border-line">
      {list.map((d) => (
        <li key={d.id}>
          <button
            type="button"
            onClick={() => open({ kind: "life", type: "decisions", id: d.id })}
            className="flex min-h-16 w-full flex-col justify-center py-3 text-left"
          >
            <span className="font-medium">{d.title}</span>
            <span className="text-label text-muted">
              {d.status === "open"
                ? "Still open"
                : `You chose ${d.choice ?? "something"}${d.decided_at ? `, ${midSentence(relativeDay(d.decided_at, tz))}` : ""}`}
              {d.reasoning && `. ${d.reasoning}`}
              {d.revisit_at && `. Look again ${midSentence(when(d.revisit_at, tz))}`}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

const monthYear = (day: string) => `${monthName(day)} ${day.slice(0, 4)}`;

function Chapters({ life }: { life: Life }) {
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
    <ol className="border-l border-line pl-6">
      {past.map((r) => (
        <li key={r.id} className="relative pb-6">
          <span
            aria-hidden
            className="absolute top-2.5 -left-[1.7rem] size-2 rounded-full bg-steel"
          />
          <p className="num text-label text-faint">
            {r.started_on && `${monthYear(r.started_on)} to `}
            {monthYear(r.ended_on ?? r.updated_at.slice(0, 10))}
          </p>
          <button
            type="button"
            onClick={() => open({ kind: "life", type: "responsibilities", id: r.id })}
            className="min-h-10 text-left"
          >
            <span className="font-medium">{r.title}</span>
            {r.notes && <span className="block text-label text-muted">{r.notes}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}
