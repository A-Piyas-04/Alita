import {
  type Commitment,
  type Task,
  byUrgency,
  dayKey,
  daysBetween,
  duration,
  keys,
  messageOf,
  midSentence,
  todayKey,
  when,
} from "@alita/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import { Check, Plus } from "@/components/icons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import {
  PLAN,
  calls,
  useAction,
  useLife,
  useOpenTasks,
  usePromises,
  useRefresh,
  useTz,
} from "@/lib/data";
import { useNow } from "@/lib/now";
import { addTask, newTasks } from "@/lib/outbox";
import { TOUCH, useColors } from "@/lib/theme";
import { useDialog } from "../dialogs/context";
import { Select } from "../form";
import { Show } from "../show";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, Empty, IconButton, Input, Item, List, RowButton, Section } from "../ui";

/** The circle that finishes something. */
export function CheckCircle({
  label,
  done,
  busy,
  onPress,
}: {
  label: string;
  done?: boolean;
  busy?: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: Boolean(done), disabled: busy }}
      disabled={busy}
      onPress={() => {
        void Haptics.selectionAsync();
        onPress();
      }}
      style={{ width: TOUCH, height: TOUCH, alignItems: "center", justifyContent: "center" }}
    >
      {({ pressed }) => (
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: done || pressed ? c.text : c.textFaint,
            backgroundColor: done ? c.text : undefined,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {(done || pressed || busy) && <Check size={14} color={done ? c.bg : c.text} />}
        </View>
      )}
    </Pressable>
  );
}

const GROUPS = ["Late", "Today", "Next 7 days", "Later", "No deadline"] as const;
function groupOf(t: Task, today: string, now: Date, tz: string): (typeof GROUPS)[number] {
  if (!t.due_at) return "No deadline";
  if (Date.parse(t.due_at) < now.getTime()) return "Late";
  const gap = daysBetween(today, dayKey(t.due_at, tz));
  return gap <= 0 ? "Today" : gap <= 7 ? "Next 7 days" : "Later";
}

export function TaskList() {
  const tz = useTz();
  const now = useNow();
  const tasks = useOpenTasks();
  const waiting = newTasks.useValue();
  const areas = useLife().data?.areas.filter((a) => !a.archived_at) ?? [];
  const [area, setArea] = useState("");
  // Whatever filters the list stays in sight, however short the list gets.
  const filtered = area !== "";
  const [finished, setFinished] = useState(false);
  const today = todayKey(now, tz);
  return (
    <View style={{ gap: 20 }}>
      <QuickAdd />
      {waiting.length > 0 && (
        <Section title="Not sent yet">
          <List>
            {waiting.map((t) => (
              <Item key={t.id} style={{ paddingVertical: 12 }}>
                <T>{t.title}</T>
                <T size="label" tone="muted">
                  Saved here. I’ll add it when I can.
                </T>
              </Item>
            ))}
          </List>
        </Section>
      )}
      {areas.length > 0 && (filtered || (tasks.data?.length ?? 0) > 8) && (
        <Select
          bare
          label="Show tasks from"
          value={area}
          onChange={setArea}
          options={[
            { value: "", label: "All areas" },
            ...areas.map((a) => ({ value: a.id, label: a.name })),
          ]}
        />
      )}
      <Show query={tasks} lines={6} label="Loading your tasks">
        {(all) => {
          const list = all.filter((t) => !area || t.area_id === area).sort(byUrgency);
          if (!list.length)
            return filtered ? (
              <Empty action={<Button onPress={() => setArea("")}>Show all areas</Button>}>
                Nothing open in this area.
              </Empty>
            ) : waiting.length ? null : (
              <Empty>Nothing open here. Add something above, or just tell me about it.</Empty>
            );
          return (
            <View style={{ gap: 24 }}>
              {GROUPS.map((g) => {
                const inside = list.filter((t) => groupOf(t, today, now, tz) === g);
                return (
                  inside.length > 0 && (
                    <Section key={g} title={g}>
                      <List>
                        {inside.map((t) => (
                          <TaskRow key={t.id} task={t} />
                        ))}
                      </List>
                    </Section>
                  )
                );
              })}
            </View>
          );
        }}
      </Show>
      <View style={{ alignItems: "flex-start" }}>
        <Button small look="bare" onPress={() => setFinished(!finished)}>
          {finished ? "Hide finished tasks" : "Show finished tasks"}
        </Button>
      </View>
      {finished && <Finished />}
    </View>
  );
}

function Finished() {
  const done = useQuery({
    queryKey: [...keys.tasks, "done"],
    queryFn: () => calls.tasks({ status: ["done"], limit: 50 }),
  });
  return (
    <Show query={done}>
      {({ items }) =>
        items.length ? (
          <List>
            {items.map((t) => (
              <TaskRow key={t.id} task={t} />
            ))}
          </List>
        ) : (
          <Empty>Nothing finished yet.</Empty>
        )
      }
    </Show>
  );
}

function TaskRow({ task: t }: { task: Task }) {
  const tz = useTz();
  const open = useDialog();
  const finish = useAction(() => calls.completeTask(t.id), {
    refresh: PLAN,
    say: `Done: ${t.title}`,
  });
  const done = t.status === "done";
  const facts = [
    t.due_at && `Due ${midSentence(when(t.due_at, tz))}`,
    t.estimate_minutes && duration(t.estimate_minutes),
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <Item style={{ flexDirection: "row", alignItems: "center", marginLeft: -12 }}>
      <CheckCircle
        label={done ? `“${t.title}” is done` : `Mark “${t.title}” as done`}
        done={done}
        busy={done || finish.isPending}
        onPress={() => finish.mutate()}
      />
      <RowButton onPress={() => open({ kind: "task", id: t.id })} style={{ flex: 1 }}>
        <T tone={done ? "muted" : "text"} struck={done}>
          {t.title}
        </T>
        {!done && Boolean(facts || t.why) && (
          <T size="label" tone="muted" num>
            <T size="label" tone={t.at_risk ? "warning" : "muted"} num>
              {facts}
            </T>
            {facts && t.why ? ". " : ""}
            {t.why}
          </T>
        )}
      </RowButton>
    </Item>
  );
}

function QuickAdd() {
  const [title, setTitle] = useState("");
  const refresh = useRefresh();
  const toast = useToast();
  const add = useMutation({
    mutationFn: (text: string) => addTask(text),
    onMutate: () => setTitle(""),
    onSuccess: (arrived) => {
      toast({ text: arrived ? "Added." : "Saved here. I'll add it when I'm back online." });
      if (arrived) void refresh(...PLAN, "activity");
    },
    onError: (error, text) => {
      setTitle(text);
      toast({ text: messageOf(error), bad: true });
    },
  });
  const submit = () => title.trim() && add.mutate(title.trim());
  return (
    <View style={{ flexDirection: "row", gap: 8 }}>
      <View style={{ flex: 1 }}>
        <Input
          accessibilityLabel="Add a task"
          placeholder="Add a task"
          maxLength={300}
          value={title}
          onChangeText={setTitle}
          onSubmitEditing={submit}
          returnKeyType="done"
          submitBehavior="submit"
        />
      </View>
      <IconButton
        icon={Plus}
        label="Add this task"
        tone="text"
        disabled={!title.trim()}
        onPress={submit}
      />
    </View>
  );
}

const LIVE = new Set(["open", "renegotiating"]);

export function PromiseList() {
  const promises = usePromises();
  const open = useDialog();
  return (
    <Show query={promises} label="Loading your promises">
      {(all) => {
        const live = all.filter((p) => LIVE.has(p.status));
        if (!live.length)
          return (
            <Empty
              action={<Button onPress={() => open({ kind: "promise" })}>Add a promise</Button>}
            >
              No open promises. When you tell me you owe someone something, I keep it here, apart
              from your tasks.
            </Empty>
          );
        return (
          <View style={{ gap: 28 }}>
            <Promises title="You promised" items={live.filter((p) => p.direction === "i_owe")} />
            <Promises
              title="Promised to you"
              items={live.filter((p) => p.direction === "they_owe")}
            />
          </View>
        );
      }}
    </Show>
  );
}

function Promises({ title, items }: { title: string; items: Commitment[] }) {
  const tz = useTz();
  const now = useNow();
  const open = useDialog();
  if (!items.length) return null;
  const at = (p: Commitment) => (p.promised_due_at ? Date.parse(p.promised_due_at) : Infinity);
  const answer = (p: Commitment) =>
    p.status !== "renegotiating"
      ? ""
      : p.proposed_due_at
        ? `. You offered ${midSentence(when(p.proposed_due_at, tz))}, no answer yet`
        : ". You asked for a new date";
  return (
    <Section title={title}>
      <List>
        {[...items]
          .sort((a, b) => at(a) - at(b))
          .map((p) => (
            <Item key={p.id}>
              <RowButton onPress={() => open({ kind: "promise", id: p.id })}>
                <T>
                  {p.title}
                  {p.who && <T tone="muted">, {p.who}</T>}
                </T>
                <T size="label" num tone={at(p) < now.getTime() ? "warning" : "muted"}>
                  {p.promised_due_at
                    ? `Agreed for ${midSentence(when(p.promised_due_at, tz))}`
                    : "No date"}
                  {answer(p)}
                </T>
              </RowButton>
            </Item>
          ))}
      </List>
    </Section>
  );
}
