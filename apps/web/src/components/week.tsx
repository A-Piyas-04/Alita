"use client";

import {
  DAY,
  type Life,
  type Profile,
  type Purpose,
  PURPOSES,
  rhythmWords,
  saidTime,
  weekOf,
} from "@alita/api-client";
import { Plus } from "lucide-react";
import { useAsk } from "@/lib/ask";
import { useDialog } from "./dialogs/context";
import { Button, Rows, Section, cx } from "./ui";

/** The same materials as the planner: a job is solid, open time a frame, free time is hatched. */
const LOOK: Record<Purpose, string> = {
  own: "block-event",
  any: "block-work",
  none: "protected",
  busy: "block-event opacity-60",
  sleep: "bg-line opacity-60",
};
const HOURS = [0, 6, 12, 18] as const;
const percent = (minutes: number) => `${(minutes / DAY) * 100}%`;

/** An ordinary week: when each job has the user, when anything goes, and when nothing does. */
export function OrdinaryWeek({ life, me }: { life: Life; me: Profile }) {
  const open = useDialog();
  const ask = useAsk();
  const known = life.rhythms.length > 0;
  return (
    <div className="space-y-8">
      <div>
        <p className="max-w-prose text-muted">
          {known
            ? "This is how I understand your ordinary week. I plan each job's work in its own hours, and leave your free time alone."
            : `I don't know your ordinary week yet. Until you tell me, I plan between ${saidTime(me.work_start)} and ${saidTime(me.work_end)}. Tell me about each job, and when you're free.`}
        </p>
        <div className="mt-4 flex flex-wrap gap-2.5">
          <Button
            look={known ? "quiet" : "primary"}
            onClick={() =>
              ask(known ? "Something changed in my week: " : "Here's my ordinary week: ")
            }
          >
            {known ? "Tell ALITA what changed" : "Tell ALITA about my week"}
          </Button>
          <Button onClick={() => open({ kind: "life", type: "rhythms" })}>
            <Plus size={18} aria-hidden /> Add a time
          </Button>
        </div>
      </div>
      {known && <Bars life={life} me={me} />}
      {known && (
        <Section title="Your times">
          <Rows>
            {life.rhythms.map((r) => {
              const { when, what } = rhythmWords(r, life);
              return (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => open({ kind: "life", type: "rhythms", id: r.id })}
                    className="block min-h-16 w-full py-3 text-left"
                  >
                    <span className="block font-medium wrap-anywhere">{r.title}</span>
                    <span className="num block text-label text-muted">{when}</span>
                    <span className="block text-label text-faint">{what}</span>
                  </button>
                </li>
              );
            })}
          </Rows>
        </Section>
      )}
    </div>
  );
}

/** Said in full in the list below, so for screen readers this is one picture. */
function Bars({ life, me }: { life: Life; me: Profile }) {
  const week = weekOf(life.rhythms, me);
  const used = [...new Set(week.flatMap((d) => d.stretches.map((s) => s.purpose)))];
  return (
    <div className="plate rounded-card p-4 sm:p-5" role="img" aria-label="Your week as a picture">
      <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 gap-y-1.5">
        <span />
        <div className="relative h-4 text-caption text-faint">
          {HOURS.map((h) => (
            <span key={h} className="num absolute" style={{ left: percent(h * 60) }}>
              {saidTime(`${String(h).padStart(2, "0")}:00`)}
            </span>
          ))}
        </div>
        {week.map((d) => (
          <div key={d.value} className="contents">
            <span className="self-center text-label text-muted">{d.label}</span>
            <div className="well relative h-9 overflow-hidden rounded-[8px]">
              {d.stretches.map((s) => (
                <span
                  key={`${s.id}-${s.from}`}
                  title={s.title}
                  className={cx(
                    "@container absolute inset-y-0.5 flex items-center overflow-hidden rounded-[6px] text-caption",
                    LOOK[s.purpose],
                  )}
                  style={{ left: percent(s.from), width: percent(s.to - s.from) }}
                >
                  {s.purpose !== "sleep" && (
                    <span className="hidden truncate px-1.5 @[3.25rem]:block">{s.title}</span>
                  )}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-caption text-muted">
        {used.map((p) => (
          <li key={p} className="flex items-center gap-2">
            <span className={cx("h-3 w-5 rounded-[4px]", LOOK[p])} />
            {PURPOSES[p]}
          </li>
        ))}
      </ul>
    </div>
  );
}
