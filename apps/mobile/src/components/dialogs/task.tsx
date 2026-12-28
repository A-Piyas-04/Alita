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
  midSentence,
  todayKey,
  when,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useRecover } from "@/lib/ask";
import { PLAN, calls, useAction, useLife, useOpenTasks, useTz } from "@/lib/data";
import { AreaSelect, Chips, DurationSelect, MomentInput, PickOne, Select } from "../form";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { Button, Field, More, Input, Stack, Wrap } from "../ui";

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
    <Sheet title={id ? "Task" : "New task"} onClose={onClose}>
      {id ? (
        <Show query={task}>
          {(t) => (
            <Stack gap={24}>
              <About task={t} onClose={onClose} />
              <TaskForm key={t.id} start={formOf(t)} task={t} onClose={onClose} />
            </Stack>
          )}
        </Show>
      ) : (
        <TaskForm start={formOf((draft ?? {}) as Partial<Task>)} onClose={onClose} />
      )}
    </Sheet>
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
      <Stack gap={12} style={{ alignItems: "flex-start" }}>
        <T tone="muted" num>
          {task.status === "done" ? "Done" : "Dropped"}
          {task.completed_at ? ` ${midSentence(when(task.completed_at, tz))}` : ""}.
        </T>
        <Button small busy={reopen.isPending} onPress={() => reopen.mutate()}>
          Bring it back
        </Button>
      </Stack>
    );
  return (
    <Stack>
      {task.why && <T tone={task.at_risk ? "warning" : "muted"}>{task.why}</T>}
      <Wrap>
        <Button small look="primary" busy={complete.isPending} onPress={() => complete.mutate()}>
          Mark as done
        </Button>
        <Button small busy={recover.isPending} onPress={() => recover.mutate({ task: task.id })}>
          I couldn’t finish it
        </Button>
        <Button small busy={later.isPending} onPress={() => later.mutate()}>
          Not today
        </Button>
      </Wrap>
    </Stack>
  );
}

function TaskForm({ start, task, onClose }: { start: Form; task?: Task; onClose: () => void }) {
  const tz = useTz();
  const life = useLife().data;
  const others = (useOpenTasks().data ?? []).filter((t) => t.id !== task?.id);
  const [form, setForm] = useState(start);
  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => ({ ...f, [key]: value }));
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
    <Stack>
      <Field label="What needs doing?">
        <Input
          accessibilityLabel="What needs doing?"
          autoFocus={!task}
          maxLength={300}
          value={form.title}
          onChangeText={(v) => set("title", v)}
        />
      </Field>
      <MomentInput
        label="Due"
        dayOnly
        tz={tz}
        value={form.due_at}
        onChange={(v) => set("due_at", v)}
        hint={form.due_at ? undefined : "Leave it empty if there's no deadline."}
      />
      <DurationSelect
        label="How long will it take?"
        value={form.estimate_minutes}
        empty="You estimate it"
        onChange={(v) => set("estimate_minutes", v)}
      />
      <Select
        label="How important is it?"
        value={form.importance ?? 3}
        onChange={(v) => set("importance", v)}
        options={IMPORTANCE.flatMap((label, value) => (value ? [{ value, label }] : []))}
      />
      <More
        open={
          Boolean(
            start.notes ??
            start.not_before ??
            start.miss_consequence ??
            start.daily_minutes ??
            start.part_of_day,
          ) || start.depends_on.length > 0
        }
      >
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
        <Select
          label="Is the deadline firm?"
          disabled={!form.due_at}
          value={form.due_kind ?? "soft"}
          onChange={(v) => set("due_kind", v)}
          options={[
            { value: "hard", label: "Yes, it can't move" },
            { value: "soft", label: "No, there's some give" },
          ]}
        />
        <Select
          label="What happens if it slips?"
          value={form.consequence_level ?? 1}
          onChange={(v) => set("consequence_level", v)}
          options={CONSEQUENCE.map((label, value) => ({ value, label }))}
        />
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
        <MomentInput
          label="Don't start before"
          tz={tz}
          value={form.not_before}
          onChange={(v) => set("not_before", v)}
        />
        <PickOne
          label="Wait for another task"
          none="Nothing has to come first"
          value={null}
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
          <Input
            long
            accessibilityLabel="Notes"
            maxLength={5000}
            value={form.notes ?? ""}
            onChangeText={(v) => set("notes", v || null)}
          />
        </Field>
      </More>
      <Wrap>
        <Button
          look="primary"
          disabled={!form.title.trim()}
          busy={save.isPending}
          onPress={() => save.mutate()}
        >
          {task ? "Save changes" : "Add task"}
        </Button>
        {task && (
          <Button look="danger" busy={remove.isPending} onPress={() => remove.mutate()}>
            Delete
          </Button>
        )}
      </Wrap>
    </Stack>
  );
}
