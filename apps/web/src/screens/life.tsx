"use client";

import {
  type Approval,
  type Area,
  type Habit,
  LIFE_TYPES,
  type Life,
  type LifeForm,
  type LifeGroup,
  addDays,
  insideOf,
  lifeNow,
  monthName,
  relativeDay,
  todayKey,
  when,
  midSentence,
} from "@alita/api-client";
import { Check, ChevronDown, Plus, Shield } from "lucide-react";
import { useId, useState } from "react";
import { useDialog } from "@/components/dialogs/context";
import { Page } from "@/components/shell";
import { Show } from "@/components/show";
import {
  Button,
  Dialog,
  Empty,
  Fold,
  PageTitle,
  Rows,
  Section,
  Swap,
  Tabs,
  cx,
} from "@/components/ui";
import { calls, useAction, useLife, useMe, useTz } from "@/lib/data";
import { useOpenFromLink, useTab } from "@/lib/link";
import { useNow } from "@/components/planner/grid";
import { OrdinaryWeek } from "@/components/week";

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
  const [view, setView] = useTab(VIEWS);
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
          </>
        )}
      </Show>
      {adding && <Add onClose={() => setAdding(false)} />}
    </Page>
  );
}

function Add({ onClose }: { onClose: () => void }) {
  const open = useDialog();
  return (
    <Dialog title="What would you like to add?" onClose={onClose}>
      <ul className="-mx-3">
        {LIFE_TYPES.map((t) => (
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
      <Rows>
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
      </Rows>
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
    <div className="space-y-9">
      {habits.length > 0 && (
        <Section title="Habits">
          <Rows>
            {habits.map((r) => (
              <Row key={r.id} row={r} type="habits" />
            ))}
          </Rows>
        </Section>
      )}
      <Section title="Areas">
        <div className="space-y-3">
          {full.map((p) => (
            <AreaBlock key={p.id} {...p} open={open.has(p.id)} onFlip={() => flip(p.id)} />
          ))}
        </div>
        {empty.length > 0 && (
          <div className={full.length ? "mt-6" : ""}>
            <p className="mb-2.5 text-label text-muted">Nothing in these yet</p>
            <ul className="flex flex-wrap gap-2.5">
              {empty.map((a) => (
                <li key={a.id}>
                  <Button small onClick={() => dialog({ kind: "life", type: "areas", id: a.id })}>
                    {a.name}
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Section>
    </div>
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
  const dialog = useDialog();
  const id = useId();
  return (
    <div className="plate rounded-card">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={onFlip}
          className="flex min-h-16 w-full items-center gap-4 rounded-card px-5 py-3 text-left"
        >
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 font-medium">
              {name}
              {area?.is_protected && (
                <Shield size={14} role="img" aria-label="Protected" className="text-faint" />
              )}
            </span>
            <span className="num block text-label text-muted">{insideOf(groups)}</span>
          </span>
          <ChevronDown
            size={18}
            aria-hidden
            className={cx(
              "shrink-0 text-faint transition-transform duration-(--motion-base)",
              open && "rotate-180",
            )}
          />
        </button>
      </h3>
      <Fold open={open} id={id}>
        <div className="px-5 pb-4">
          {area?.is_protected && (
            <p className="mb-3 text-label text-muted">Protected: work is never planned over it.</p>
          )}
          <Groups groups={groups} />
          {area && (
            <Button
              small
              look="bare"
              aria-label={`Edit this area: ${area.name}`}
              className="mt-2 -ml-3.5"
              onClick={() => dialog({ kind: "life", type: "areas", id: area.id })}
            >
              Edit this area
            </Button>
          )}
        </div>
      </Fold>
    </div>
  );
}

const Groups = ({ groups }: { groups: LifeGroup[] }) => (
  <dl className="grooves">
    {groups.map((g) => (
      <div key={g.label} className="grid py-1 sm:grid-cols-[7rem_minmax(0,1fr)]">
        <dt className="pt-3 text-label text-faint">{g.label}</dt>
        <dd>
          <ul>
            {g.rows.map((r) => (
              <Row key={r.id} row={r} type={g.type} />
            ))}
          </ul>
        </dd>
      </div>
    ))}
  </dl>
);

function Row({ row, type }: { row: LifeGroup["rows"][number]; type: LifeForm }) {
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
    <Rows>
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
    </Rows>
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
    <ol className="plate rounded-card pt-6 pr-5 pl-11">
      {past.map((r) => (
        <li key={r.id} className="relative pb-6">
          <span
            aria-hidden
            className="absolute top-2 -left-6 size-3 rounded-full bg-linear-to-b from-steel-light to-steel shadow-[0_2px_3px_var(--shadow)]"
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
