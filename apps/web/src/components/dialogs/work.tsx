"use client";

import {
  HOOK_HELP,
  NOTIFY,
  OUTPUTS,
  REPEAT_DAYS,
  OCCASIONS,
  STEP_STATE,
  type Work,
  type WorkIn,
  type WorkRun,
  type WorkStep,
  costWords,
  emptyWork,
  goesOn,
  isUnderWay,
  keys,
  runWords,
  sentence,
  workFrom,
  workWords,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { Check, Circle, CircleDashed, Hand, Minus, X } from "lucide-react";
import { useState } from "react";
import { calls, useAction, useTz } from "@/lib/data";
import { Actions, Chips, More } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Input, Select, Textarea, cx } from "../ui";
import { useDialog } from "./context";

const TOUCHES = ["work", "messages"] as const;

export function WorkDialog({
  id,
  draft,
  onClose,
}: {
  id?: string;
  draft?: Partial<WorkIn>;
  onClose: () => void;
}) {
  return id ? <Existing id={id} onClose={onClose} /> : <Fresh draft={draft} onClose={onClose} />;
}

function Fresh({ draft, onClose }: { draft?: Partial<WorkIn>; onClose: () => void }) {
  const open = useDialog();
  const skills = useQuery({ queryKey: keys.skills, queryFn: calls.skills });
  const [form, setForm] = useState(() => emptyWork(draft));
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const timed = ["day", "week", "month"].includes(form.rhythm);
  const create = useAction(() => calls.createWork(workFrom(form)), {
    refresh: TOUCHES,
    say: (w) => (w.repeats === "once" ? "I'm on it." : `I'll do it ${w.when}.`),
    onDone: (w) => open({ kind: "work", id: w.id }),
  });
  return (
    <Dialog title="Hand me work" onClose={onClose} wide>
      <form
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Name">
          {(p) => (
            <Input
              {...p}
              required
              maxLength={200}
              value={form.title}
              onChange={(e) => set({ title: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="What should come out?"
          hint="As you'd tell a person: for whom, from where, how long, what to leave out."
        >
          {(p) => (
            <Textarea
              {...p}
              required
              rows={5}
              maxLength={8000}
              value={form.goal}
              onChange={(e) => set({ goal: e.target.value })}
            />
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="When">
            {(p) => (
              <Select
                {...p}
                value={form.rhythm}
                onChange={(e) => set({ rhythm: e.target.value as typeof form.rhythm })}
              >
                {OCCASIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {timed && (
            <Field label="At">
              {(p) => (
                <Input
                  {...p}
                  type="time"
                  required
                  value={form.at}
                  onChange={(e) => set({ at: e.target.value })}
                />
              )}
            </Field>
          )}
          {form.rhythm === "month" && (
            <Field label="Day of the month" hint="Shorter months use their last day.">
              {(p) => (
                <Input
                  {...p}
                  type="number"
                  min={1}
                  max={31}
                  required
                  value={form.month_day}
                  onChange={(e) => set({ month_day: Number(e.target.value) })}
                />
              )}
            </Field>
          )}
        </div>
        {form.rhythm === "week" && (
          <Chips
            label="On"
            options={REPEAT_DAYS}
            value={form.days}
            onChange={(days) => set({ days: [...days].sort((a, b) => a - b) })}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What you get">
            {(p) => (
              <Select
                {...p}
                value={form.output}
                onChange={(e) => set({ output: e.target.value as Work["output"] })}
              >
                {OUTPUTS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Skill" hint="How this kind of work is done well.">
            {(p) => (
              <Select
                {...p}
                value={form.skill}
                onChange={(e) => {
                  const chosen = skills.data?.find((s) => s.slug === e.target.value);
                  set({ skill: e.target.value, output: chosen?.output ?? form.output });
                }}
              >
                <option value="">None</option>
                {skills.data
                  ?.filter((s) => s.enabled)
                  .map((s) => (
                    <option key={s.slug} value={s.slug}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        </div>
        <Actions>
          <Button type="submit" look="primary" busy={create.isPending}>
            {form.rhythm === "once" ? "Start now" : "Take it on"}
          </Button>
        </Actions>
      </form>
    </Dialog>
  );
}

function Existing({ id, onClose }: { id: string; onClose: () => void }) {
  const work = useQuery({ queryKey: [...keys.work, id], queryFn: () => calls.work(id) });
  return (
    <Dialog title={work.data?.title ?? "Work"} onClose={onClose} wide>
      <Show query={work}>{(w) => <Opened work={w} />}</Show>
    </Dialog>
  );
}

function Opened({ work: w }: { work: Work }) {
  const tz = useTz();
  const [last, ...earlier] = w.recent;
  return (
    <div className="space-y-6">
      <div>
        <p className="num font-medium" role="status">
          {workWords(w, tz)}
        </p>
        {w.repeats !== "once" && <p className="num text-label text-muted">{sentence(w.when)}</p>}
      </div>
      <Controls work={w} />
      {last && <Run key={last.id} run={last} />}
      {w.event === "hook" && goesOn(w) && <Hook work={w} />}
      <More label="What I was asked to do">
        <p className="whitespace-pre-wrap wrap-anywhere">{w.goal}</p>
        {w.repeats !== "once" && goesOn(w) && <Telling work={w} />}
      </More>
      {earlier.length > 0 && (
        <More label={`Earlier, ${earlier.length}`}>
          <ul className="grooves -mt-1">
            {earlier.map((r) => (
              <li key={r.id} className="py-3">
                <p>{r.headline ?? r.because}</p>
                <p className="num text-label text-muted">{runWords(r, tz)}</p>
                {r.result && (
                  <p className="mt-1 text-label whitespace-pre-wrap wrap-anywhere text-muted">
                    {r.result}
                  </p>
                )}
                <Kept id={r.file_id} />
              </li>
            ))}
          </ul>
        </More>
      )}
    </div>
  );
}

function Controls({ work: w }: { work: Work }) {
  const run = useAction(() => calls.runWork(w.id), { refresh: TOUCHES, say: "I'm on it." });
  const pause = useAction(() => calls.pauseWork(w.id), { refresh: TOUCHES, say: "Paused." });
  const resume = useAction(() => calls.resumeWork(w.id), { refresh: TOUCHES, say: "Going on." });
  const stop = useAction(() => calls.cancelWork(w.id), {
    refresh: [...TOUCHES, "approvals"],
    say: "Stopped. What's done stays.",
  });
  const busy = isUnderWay(w.recent[0]);
  return (
    <div className="flex flex-wrap gap-2">
      {w.status !== "cancelled" && w.status !== "paused" && !busy && (
        <Button small busy={run.isPending} onClick={() => run.mutate()}>
          {w.status === "finished" ? "Do it again" : "Do it now"}
        </Button>
      )}
      {w.status === "active" && (
        <Button small busy={pause.isPending} onClick={() => pause.mutate()}>
          Pause
        </Button>
      )}
      {w.status === "paused" && (
        <Button small look="primary" busy={resume.isPending} onClick={() => resume.mutate()}>
          Go on
        </Button>
      )}
      {goesOn(w) && (
        <Button small look="danger" busy={stop.isPending} onClick={() => stop.mutate()}>
          Stop for good
        </Button>
      )}
    </div>
  );
}

const ICONS = {
  waiting: Circle,
  running: CircleDashed,
  asking: Hand,
  done: Check,
  failed: X,
  skipped: Minus,
} satisfies Record<WorkStep["status"], unknown>;

function Run({ run: r }: { run: WorkRun }) {
  const open = useDialog();
  return (
    <section aria-label="The latest run" className="space-y-4">
      {!isUnderWay(r) && r.headline && (
        <div>
          <h3 className="font-medium">{r.headline}</h3>
          {r.result && (
            <p className="mt-1 max-w-prose whitespace-pre-wrap wrap-anywhere">{r.result}</p>
          )}
          <Kept id={r.file_id} />
        </div>
      )}
      {r.steps.length > 0 && (
        <ol className="grooves" aria-label="Steps">
          {r.steps.map((s) => {
            const Icon = ICONS[s.status];
            const bad = s.status === "failed";
            return (
              <li key={s.id} className="flex gap-3 py-3">
                <Icon
                  size={18}
                  aria-hidden
                  className={cx(
                    "mt-0.5 shrink-0",
                    s.status === "running" && "animate-spin motion-reduce:animate-none",
                    bad ? "text-warning" : s.status === "asking" ? "text-accent" : "text-muted",
                  )}
                />
                <div className="min-w-0 flex-1">
                  <p className={cx(s.status === "skipped" && "text-faint")}>
                    {s.title}
                    <span className="sr-only">. {STEP_STATE[s.status]}</span>
                  </p>
                  {s.said && (
                    <p className="text-label wrap-anywhere text-muted">{sentence(s.said)}</p>
                  )}
                  {s.status === "asking" && s.approval_id && (
                    <Button
                      small
                      className="mt-2"
                      onClick={() => open({ kind: "approval", id: s.approval_id! })}
                    >
                      Review
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {r.calls > 0 && (
        <p className="num text-label text-faint">{costWords(r.calls, r.tokens_in, r.tokens_out)}</p>
      )}
    </section>
  );
}

function Kept({ id }: { id: string | null }) {
  const open = useDialog();
  if (!id) return null;
  return (
    <Button small className="mt-2" onClick={() => open({ kind: "file", id })}>
      Open the file
    </Button>
  );
}

function Telling({ work: w }: { work: Work }) {
  const set = useAction((notify: Work["notify"]) => calls.updateWork(w.id, { notify }), {
    refresh: ["work"],
  });
  return (
    <div className="mt-4 max-w-xs">
      <Field label="Tell me about it">
        {(p) => (
          <Select
            {...p}
            disabled={set.isPending}
            value={set.isPending ? set.variables : w.notify}
            onChange={(e) => set.mutate(e.target.value as Work["notify"])}
          >
            {NOTIFY.map((n) => (
              <option key={n.value} value={n.value}>
                {n.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </div>
  );
}

/** The address is shown once. A new one makes the old one worthless. */
function Hook({ work: w }: { work: Work }) {
  const make = useAction(() => calls.hookFor(w.id), { refresh: ["work"] });
  const [copied, setCopied] = useState(false);
  const url = make.data?.url;
  return (
    <section className="space-y-2">
      <h3 className="font-medium">Address for the other app</h3>
      {url ? (
        <>
          <p className="max-w-prose text-label text-muted">{HOOK_HELP}</p>
          <div className="flex flex-wrap gap-2">
            <div className="min-w-60 flex-1">
              <Input readOnly aria-label="Address" value={url} onFocus={(e) => e.target.select()} />
            </div>
            <Button
              onClick={() => void navigator.clipboard.writeText(url).then(() => setCopied(true))}
            >
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="max-w-prose text-label text-muted">
            {w.has_hook
              ? "There is one already. A new one replaces it, and the old one stops working."
              : "The other app calls it with a POST request, and I start."}
          </p>
          <Button small busy={make.isPending} onClick={() => make.mutate()}>
            {w.has_hook ? "Make a new address" : "Make an address"}
          </Button>
        </>
      )}
    </section>
  );
}
