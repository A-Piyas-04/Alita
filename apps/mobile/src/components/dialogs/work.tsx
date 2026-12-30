import {
  HOOK_HELP,
  NOTIFY,
  OCCASIONS,
  OUTPUTS,
  REPEAT_DAYS,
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
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { View } from "react-native";
import { calls, useAction, useTz } from "@/lib/data";
import { useColors } from "@/lib/theme";
import { Chips, Select, TimeInput } from "../form";
import { Check, Circle, CircleDashed, Hand, type LucideIcon, Minus, X } from "../icons";
import { Sheet } from "../sheet";
import { Show } from "../show";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, Field, Input, More, Stack, Wrap } from "../ui";
import { useDialog } from "./context";

const TOUCHES = ["work", "messages"] as const;
const MONTH = Array.from({ length: 31 }, (_, i) => ({ value: i + 1, label: `${i + 1}` }));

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
  const skills = useQuery({ queryKey: keys.skills, queryFn: calls.skills }).data ?? [];
  const [form, setForm] = useState(() => emptyWork(draft));
  const set = (patch: Partial<typeof form>) => setForm({ ...form, ...patch });
  const timed = ["day", "week", "month"].includes(form.rhythm);
  const create = useAction(() => calls.createWork(workFrom(form)), {
    refresh: TOUCHES,
    say: (w) => (w.repeats === "once" ? "I'm on it." : `I'll do it ${w.when}.`),
    onDone: (w) => open({ kind: "work", id: w.id }),
  });
  const complete =
    form.title.trim() && form.goal.trim() && (form.rhythm !== "week" || form.days.length);
  return (
    <Sheet title="Hand me work" onClose={onClose}>
      <Stack>
        <Field label="Name">
          <Input
            accessibilityLabel="Name"
            maxLength={200}
            value={form.title}
            onChangeText={(title) => set({ title })}
          />
        </Field>
        <Field
          label="What should come out?"
          hint="As you'd tell a person: for whom, from where, how long, what to leave out."
        >
          <Input
            long
            accessibilityLabel="What should come out?"
            maxLength={8000}
            value={form.goal}
            onChangeText={(goal) => set({ goal })}
          />
        </Field>
        <Select
          label="When"
          value={form.rhythm}
          onChange={(rhythm) => set({ rhythm })}
          options={OCCASIONS}
        />
        {timed && <TimeInput label="At" value={form.at} onChange={(at) => set({ at })} />}
        {form.rhythm === "week" && (
          <Chips
            label="On"
            options={REPEAT_DAYS}
            value={form.days}
            onChange={(days) => set({ days: [...days].sort((a, b) => a - b) })}
          />
        )}
        {form.rhythm === "month" && (
          <Select
            label="Day of the month"
            hint="Shorter months use their last day."
            value={form.month_day}
            onChange={(month_day) => set({ month_day })}
            options={MONTH}
          />
        )}
        <Select
          label="What you get"
          value={form.output}
          onChange={(output) => set({ output })}
          options={OUTPUTS}
        />
        <Select
          label="Skill"
          hint="How this kind of work is done well."
          value={form.skill}
          onChange={(skill) =>
            set({ skill, output: skills.find((s) => s.slug === skill)?.output ?? form.output })
          }
          options={[
            { value: "", label: "None" },
            ...skills.filter((s) => s.enabled).map((s) => ({ value: s.slug, label: s.name })),
          ]}
        />
        <Wrap>
          <Button
            look="primary"
            disabled={!complete}
            busy={create.isPending}
            onPress={() => create.mutate()}
          >
            {form.rhythm === "once" ? "Start now" : "Take it on"}
          </Button>
        </Wrap>
      </Stack>
    </Sheet>
  );
}

function Existing({ id, onClose }: { id: string; onClose: () => void }) {
  const work = useQuery({ queryKey: [...keys.work, id], queryFn: () => calls.work(id) });
  return (
    <Sheet title={work.data?.title ?? "Work"} onClose={onClose}>
      <Show query={work}>{(w) => <Opened work={w} />}</Show>
    </Sheet>
  );
}

function Opened({ work: w }: { work: Work }) {
  const tz = useTz();
  const [last, ...earlier] = w.recent;
  return (
    <Stack gap={24}>
      <View>
        <T weight="500" num accessibilityLiveRegion="polite">
          {workWords(w, tz)}
        </T>
        {w.repeats !== "once" && (
          <T size="label" tone="muted" num>
            {sentence(w.when)}
          </T>
        )}
      </View>
      <Controls work={w} />
      {last && <Run run={last} />}
      {w.event === "hook" && goesOn(w) && <Hook work={w} />}
      <More label="What I was asked to do">
        <T>{w.goal}</T>
        {w.repeats !== "once" && goesOn(w) && <Telling work={w} />}
      </More>
      {earlier.length > 0 && (
        <More label={`Earlier, ${earlier.length}`}>
          {earlier.map((r) => (
            <View key={r.id} style={{ gap: 4 }}>
              <T weight="500">{r.headline ?? r.because}</T>
              <T size="label" tone="muted" num>
                {runWords(r, tz)}
              </T>
              {r.result && (
                <T size="label" tone="muted" selectable>
                  {r.result}
                </T>
              )}
              <Kept id={r.file_id} />
            </View>
          ))}
        </More>
      )}
    </Stack>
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
  const rests = w.status === "active" || w.status === "finished";
  return (
    <Wrap>
      {rests && !isUnderWay(w.recent[0]) && (
        <Button small busy={run.isPending} onPress={() => run.mutate()}>
          {w.status === "finished" ? "Do it again" : "Do it now"}
        </Button>
      )}
      {w.status === "active" && (
        <Button small busy={pause.isPending} onPress={() => pause.mutate()}>
          Pause
        </Button>
      )}
      {w.status === "paused" && (
        <Button small look="primary" busy={resume.isPending} onPress={() => resume.mutate()}>
          Go on
        </Button>
      )}
      {goesOn(w) && (
        <Button small look="danger" busy={stop.isPending} onPress={() => stop.mutate()}>
          Stop for good
        </Button>
      )}
    </Wrap>
  );
}

const ICONS: Record<WorkStep["status"], LucideIcon> = {
  waiting: Circle,
  running: CircleDashed,
  asking: Hand,
  done: Check,
  failed: X,
  skipped: Minus,
};

function Run({ run: r }: { run: WorkRun }) {
  const c = useColors();
  const open = useDialog();
  return (
    <Stack accessibilityLabel="The latest run">
      {!isUnderWay(r) && r.headline && (
        <View style={{ gap: 4 }}>
          <T weight="500" accessibilityRole="header">
            {r.headline}
          </T>
          {r.result && <T selectable>{r.result}</T>}
          <Kept id={r.file_id} />
        </View>
      )}
      {r.steps.map((s) => {
        const Icon = ICONS[s.status];
        const color =
          s.status === "failed" ? c.warning : s.status === "asking" ? c.accent : c.textMuted;
        return (
          <View key={s.id} style={{ flexDirection: "row", gap: 12 }}>
            <Icon size={18} color={color} style={{ marginTop: 3 }} />
            <View style={{ flex: 1 }}>
              <T
                tone={s.status === "skipped" ? "faint" : "text"}
                accessibilityLabel={`${s.title}. ${STEP_STATE[s.status]}`}
              >
                {s.title}
              </T>
              {s.said && (
                <T size="label" tone="muted">
                  {sentence(s.said)}
                </T>
              )}
              {s.status === "asking" && s.approval_id && (
                <Button
                  small
                  look="review"
                  style={{ alignSelf: "flex-start", marginTop: 8 }}
                  onPress={() => open({ kind: "approval", id: s.approval_id! })}
                >
                  Review
                </Button>
              )}
            </View>
          </View>
        );
      })}
      {r.calls > 0 && (
        <T size="label" tone="faint" num>
          {costWords(r.calls, r.tokens_in, r.tokens_out)}
        </T>
      )}
    </Stack>
  );
}

function Kept({ id }: { id: string | null }) {
  const open = useDialog();
  if (!id) return null;
  return (
    <Button
      small
      style={{ alignSelf: "flex-start", marginTop: 4 }}
      onPress={() => open({ kind: "file", id })}
    >
      Open the file
    </Button>
  );
}

function Telling({ work: w }: { work: Work }) {
  const set = useAction((notify: Work["notify"]) => calls.updateWork(w.id, { notify }), {
    refresh: ["work"],
  });
  return (
    <Select
      label="Tell me about it"
      disabled={set.isPending}
      value={set.isPending ? set.variables : w.notify}
      onChange={(notify) => set.mutate(notify)}
      options={NOTIFY}
    />
  );
}

/** The address is shown once. A new one makes the old one worthless. */
function Hook({ work: w }: { work: Work }) {
  const toast = useToast();
  const make = useAction(() => calls.hookFor(w.id), { refresh: ["work"] });
  const url = make.data?.url;
  return (
    <Stack gap={8}>
      <T weight="500" accessibilityRole="header">
        Address for the other app
      </T>
      <T size="label" tone="muted">
        {url
          ? HOOK_HELP
          : w.has_hook
            ? "There is one already. A new one replaces it, and the old one stops working."
            : "The other app calls it with a POST request, and I start."}
      </T>
      {url && <T selectable>{url}</T>}
      <Wrap>
        {url ? (
          <Button
            small
            onPress={() =>
              void Clipboard.setStringAsync(url).then(() => toast({ text: "Copied." }))
            }
          >
            Copy
          </Button>
        ) : (
          <Button small busy={make.isPending} onPress={() => make.mutate()}>
            {w.has_hook ? "Make a new address" : "Make an address"}
          </Button>
        )}
      </Wrap>
    </Stack>
  );
}
