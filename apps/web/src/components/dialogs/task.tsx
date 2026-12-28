"use client";

import {
  CONSEQUENCE,
  IMPORTANCE,
  PARTS_OF_DAY,
  type Task,
  type TaskIn,
  addDays,
  changed,
  fromLocal,
  keys,
  todayKey,
  when,
  midSentence,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { PLAN, calls, useAction, useLife, useOpenTasks, useTz } from "@/lib/data";
import { useRecover } from "@/lib/ask";
import { Actions, AreaSelect, Chips, DurationSelect, MomentInput, More, PickOne } from "../form";
import { Show } from "../show";
import { Button, Dialog, Field, Input, Select, Textarea } from "../ui";

type Form = TaskIn & { depends_on: string[] };
const FIELDS = [
  "title",
  "notes",
  "due_at",
  "due_kind",
  "estimate_minutes",
  "importance",
  "consequence_level",
  "miss_consequence",
  "area_id",
  "project_id",
  "goal_id",
  "not_before",
  "daily_minutes",
  "part_of_day",
  "depends_on",
] as const;

const formOf = (task: Partial<Task>): Form => {
  const values = Object.fromEntries(FIELDS.map((f) => [f, task[f] ?? null]));
  return {
    ...values,
    title: task.title ?? "",
    importance: task.importance ?? 3,
    consequence_level: task.consequence_level ?? 1,
    due_kind: task.due_kind === "none" ? undefined : task.due_kind,
    depends_on: task.depends_on ?? [],
  } as Form;
};

export function TaskDialog({
  id,
  draft,
  onClose,
}: {
  id?: string;
  draft?: Partial<TaskIn>;
  onClose: () => void;
}) {
  const task = useQuery({
    queryKey: [...keys.tasks, id],
    queryFn: () => calls.task(id!),
    enabled: Boolean(id),
  });
  return (
    <Dialog title={id ? "Task" : "New task"} onClose={onClose}>
      {id ? (
        <Show query={task}>
          {(t) => (
            <>
              <About task={t} onClose={onClose} />
              <TaskForm key={t.id} start={formOf(t)} task={t} onClose={onClose} />
            </>
          )}
        </Show>
      ) : (
        <TaskForm start={formOf((draft ?? {}) as Partial<Task>)} onClose={onClose} />
      )}
    </Dialog>
  );
}

/** Where it stands, and the things people do most, before any form. */
function About({ task, onClose }: { task: Task; onClose: () => void }) {
  const tz = useTz();
  const recover = useRecover();
  const complete = useAction(() => calls.completeTask(task.id), {
    refresh: PLAN,
    say: "Done. One less thing.",
    onDone: onClose,
  });
  const later = useAction(
    () => calls.postponeTask(task.id, fromLocal(addDays(todayKey(new Date(), tz), 1), "04:00", tz)),
    { refresh: PLAN, say: "Not before tomorrow, then.", onDone: onClose },
  );
  const reopen = useAction(() => calls.updateTask(task.id, { status: "todo" }), {
    refresh: PLAN,
    say: "It's back on your list.",
  });
  if (task.status === "done" || task.status === "cancelled")
    return (
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">
          {task.status === "done" ? "Done" : "Dropped"}
          {task.completed_at ? ` ${midSentence(when(task.completed_at, tz))}` : ""}.
        </p>
        <Button small busy={reopen.isPending} onClick={() => reopen.mutate()}>
          Bring it back
        </Button>
      </div>
    );
  return (
    <div className="mb-6 space-y-4">
      {task.why && <p className={task.at_risk ? "text-warning" : "text-muted"}>{task.why}</p>}
      <div className="flex flex-wrap gap-2">
        <Button small look="primary" busy={complete.isPending} onClick={() => complete.mutate()}>
          Mark as done
        </Button>
        <Button small busy={recover.isPending} onClick={() => recover.mutate({ task: task.id })}>
          I couldn&apos;t finish it
        </Button>
        <Button small busy={later.isPending} onClick={() => later.mutate()}>
          Not today
        </Button>
      </div>
    </div>
  );
}

function TaskForm({ start, task, onClose }: { start: Form; task?: Task; onClose: () => void }) {
  const tz = useTz();
  const life = useLife().data;
  const others = (useOpenTasks().data ?? []).filter((t) => t.id !== task?.id);
  const [form, setForm] = useState(start);
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
  const [open] = useState(
    () =>
      Boolean(
        start.notes ??
        start.not_before ??
        start.miss_consequence ??
        start.daily_minutes ??
        start.part_of_day,
      ) || start.depends_on.length > 0,
  );

  const save = useAction(
    async () => {
      const { depends_on, ...diff } = changed<Form>(start, form);
      const id = task
        ? task.id
        : (await calls.createTask({ ...diff, title: form.title } as TaskIn)).id;
      if (task && Object.keys(diff).length) await calls.updateTask(id, diff);
      if (depends_on) await calls.setDependencies(id, depends_on);
    },
    { refresh: PLAN, say: task ? "Saved." : "Added. I'll find it a place.", onDone: onClose },
  );
  const remove = useAction(async () => task && calls.deleteTask(task.id), {
    refresh: PLAN,
    say: "Deleted.",
    onDone: onClose,
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field label="What needs doing?">
        {(p) => (
          <Input
            {...p}
            required
            maxLength={300}
            data-autofocus={!task || undefined}
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
          />
        )}
      </Field>
      <MomentInput
        label="Due"
        dayOnly
        tz={tz}
        value={form.due_at}
        onChange={(v) => set("due_at", v)}
        hint={form.due_at ? undefined : "Leave it empty if there's no deadline."}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <DurationSelect
          label="How long will it take?"
          value={form.estimate_minutes}
          empty="You estimate it"
          onChange={(v) => set("estimate_minutes", v)}
        />
        <Field label="How important is it?">
          {(p) => (
            <Select
              {...p}
              value={form.importance}
              onChange={(e) => set("importance", Number(e.target.value))}
            >
              {IMPORTANCE.map(
                (word, i) =>
                  i > 0 && (
                    <option key={word} value={i}>
                      {word}
                    </option>
                  ),
              )}
            </Select>
          )}
        </Field>
      </div>
      <More open={open}>
        <div className="grid gap-4 sm:grid-cols-2">
          <DurationSelect
            label="How much of it a day?"
            value={form.daily_minutes}
            empty="As much as fits"
            onChange={(v) => set("daily_minutes", v)}
          />
          <PickOne
            label="When is it best?"
            none="Any time"
            value={form.part_of_day}
            onChange={(v) => set("part_of_day", v as Form["part_of_day"])}
            options={PARTS_OF_DAY}
          />
          <Field label="Is the deadline firm?">
            {(p) => (
              <Select
                {...p}
                disabled={!form.due_at}
                value={form.due_kind ?? "soft"}
                onChange={(e) => set("due_kind", e.target.value as "hard" | "soft")}
              >
                <option value="hard">Yes, it can&apos;t move</option>
                <option value="soft">No, there&apos;s some give</option>
              </Select>
            )}
          </Field>
          <Field label="What happens if it slips?">
            {(p) => (
              <Select
                {...p}
                value={form.consequence_level}
                onChange={(e) => set("consequence_level", Number(e.target.value))}
              >
                {CONSEQUENCE.map((word, i) => (
                  <option key={word} value={i}>
                    {word}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <AreaSelect value={form.area_id} onChange={(v) => set("area_id", v)} />
          <PickOne
            label="Project"
            none="No project"
            value={form.project_id}
            onChange={(v) => set("project_id", v)}
            options={(life?.projects ?? [])
              .filter((x) => x.status === "active" || x.id === form.project_id)
              .map((x) => ({ id: x.id, name: x.title }))}
          />
        </div>
        <MomentInput
          label="Don't start before"
          tz={tz}
          value={form.not_before}
          onChange={(v) => set("not_before", v)}
        />
        <PickOne
          label="Wait for another task"
          none="Nothing has to come first"
          value=""
          onChange={(id) => id && set("depends_on", [...new Set([...form.depends_on, id])])}
          options={others
            .filter((t) => !form.depends_on.includes(t.id))
            .map((t) => ({ id: t.id, name: t.title }))}
        />
        {form.depends_on.length > 0 && (
          <Chips
            label="Comes after"
            value={form.depends_on}
            onChange={(v) => set("depends_on", v)}
            options={form.depends_on.map((id) => ({
              value: id,
              label: others.find((t) => t.id === id)?.title ?? "A finished task",
            }))}
          />
        )}
        <Field label="Notes">
          {(p) => (
            <Textarea
              {...p}
              rows={3}
              maxLength={5000}
              value={form.notes ?? ""}
              onChange={(e) => set("notes", e.target.value || null)}
            />
          )}
        </Field>
      </More>
      <Actions>
        <Button type="submit" look="primary" busy={save.isPending}>
          {task ? "Save changes" : "Add task"}
        </Button>
        {task && (
          <Button look="danger" busy={remove.isPending} onClick={() => remove.mutate()}>
            Delete
          </Button>
        )}
      </Actions>
    </form>
  );
}
