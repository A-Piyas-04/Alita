import {
  type Approval,
  type CheckIn,
  type NextItem,
  type Question,
  type Review,
  type Today,
  clock,
  duration,
  keys,
  longDay,
  relativeDay,
  roughly,
} from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Bell, ChevronRight, Volume2, VolumeX } from "@/components/icons";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { CheckInRow, QuestionBody } from "@/components/chat/question";
import { useDialog } from "@/components/dialogs/context";
import { InsightRow } from "@/components/insight";
import { OrbitButton } from "@/components/orbit";
import { Page } from "@/components/page";
import { CheckCircle } from "@/components/planner/lists";
import { Show } from "@/components/show";
import { T } from "@/components/text";
import { useToast } from "@/components/toast";
import { Button, Empty, Item, List, Plate, RowButton, Section, Wrap } from "@/components/ui";
import { ask, goTo, startTalking } from "@/lib/ask";
import { PLAN, calls, useAction, useMe, useTz } from "@/lib/data";
import { device, turnOn } from "@/lib/notifications";
import { useOnline } from "@/lib/online";
import { usePlan } from "@/lib/plan";
import { TOUCH, radius, useColors } from "@/lib/theme";
import { useAnswer } from "@/lib/thread";
import { speaker, useSpeaking } from "@/lib/voice";

/** More than this and nobody reads any of it. The rest is one press away. */
const FIRST = 2;
const SOON = 5;

export function TodayScreen() {
  const today = useQuery({
    queryKey: keys.today,
    queryFn: calls.today,
    refetchInterval: 5 * 60_000,
  });
  const [pulled, setPulled] = useState(false);
  const refresh = () => {
    setPulled(true);
    void today.refetch().finally(() => setPulled(false));
  };
  return (
    <Page refresh={{ busy: pulled, run: refresh }}>
      <Show query={today} label="Loading your day">
        {(day) => <Day day={day} />}
      </Show>
    </Page>
  );
}

function Day({ day }: { day: Today }) {
  const needs = day.approvals.length + day.attention.length > 0;
  const [question] = day.questions;
  const checks = day.check_ins.length;
  const quiet = !needs && !checks && !day.next.length && !day.brief;
  return (
    <View style={{ gap: 32 }}>
      <Hero day={day} quiet={quiet} />
      {checks > 0 && <HowItWent items={day.check_ins} />}
      {needs && <NeedsYou day={day} />}
      {!quiet && (
        <Section
          title="Next"
          action={
            day.next.length > 0 && (
              <Button
                small
                look="bare"
                style={{ marginRight: -14 }}
                onPress={() => router.navigate("/planner")}
              >
                Whole day
              </Button>
            )
          }
        >
          {day.next.length ? (
            <List>
              {day.next.slice(0, SOON).map((n) => (
                <Next key={`${n.kind}-${n.id}`} item={n} today={day.day} />
              ))}
            </List>
          ) : (
            <Empty>Nothing planned. Tell me what’s on your plate.</Empty>
          )}
        </Section>
      )}
      {question && <Curious question={question} />}
      {day.next.length > 0 && <Offer />}
      {day.weekly && <YourWeek review={day.weekly} />}
      {day.suggestion && (
        <Section title="ALITA suggests">
          <Plate>
            <InsightRow insight={day.suggestion} lead />
          </Plate>
        </Section>
      )}
    </View>
  );
}

/** The review of the week, while it is news. After that it is under Activity. */
function YourWeek({ review }: { review: Review }) {
  const [all, setAll] = useState(false);
  return (
    <Section title="Your week">
      <Plate>
        <View style={{ gap: 12 }}>
          <T weight="500">{review.headline}</T>
          <T num numberOfLines={all ? undefined : 3}>
            {review.body}
          </T>
          {all && review.next_week_focus.length > 0 && (
            <View style={{ gap: 4 }}>
              <T size="label" tone="muted">
                Next week
              </T>
              {review.next_week_focus.map((f) => (
                <T key={f}>{f}</T>
              ))}
            </View>
          )}
          <Wrap>
            <Button small look="bare" onPress={() => setAll(!all)}>
              {all ? "Show less" : "Read all of it"}
            </Button>
            <Listen brief={review} />
          </Wrap>
        </View>
      </Plate>
    </Section>
  );
}

/** What today is about in one line, and ALITA herself, ready to listen. */
function Hero({ day, quiet }: { day: Today; quiet: boolean }) {
  const plan = usePlan();
  const online = useOnline();
  const asleep = !online || day.ai.state === "out_of_quota";
  return (
    <Plate style={{ borderRadius: radius.sheet }}>
      <View style={{ position: "absolute", top: 8, right: 14, zIndex: 1 }}>
        <BellLink count={day.unread_notifications} />
      </View>
      <T size="label" tone="muted" style={{ paddingRight: 60 }}>
        {longDay(day.day)}
      </T>
      <T tone="muted">
        {day.greeting}
        {day.name && `, ${day.name}`}.
      </T>
      <T display size="hero" accessibilityRole="header" style={{ marginTop: 8 }}>
        {day.brief?.headline ??
          (day.next.length ? `${day.next[0]!.title} is next.` : "Nothing planned.")}
      </T>
      {day.brief ? (
        <Brief brief={day.brief} asked={day.check_ins.length > 0} />
      ) : (
        <T tone="muted" num style={{ marginTop: 10 }}>
          {quiet
            ? "Tell me what's on your plate."
            : day.usable_minutes
              ? `You have ${roughly(day.free_minutes)} free today.`
              : "No work time today."}
        </T>
      )}
      <Wrap gap={10} style={{ marginTop: 20 }}>
        {quiet ? (
          <Button look="primary" onPress={() => ask("Here's what's on my plate: ")}>
            Tell ALITA
          </Button>
        ) : (
          <Button look="primary" busy={plan.isPending} onPress={() => plan.mutate()}>
            Plan my day
          </Button>
        )}
        {day.brief && <Listen brief={day.brief} />}
      </Wrap>
      <View style={{ alignItems: "center", gap: 8, marginTop: 24 }}>
        <OrbitButton
          label={asleep ? "Talk to ALITA. She'll answer later" : "Talk to ALITA"}
          state={asleep ? "off" : "idle"}
          size={148}
          dial={184}
          follow
          onPress={startTalking}
        />
        <T size="label" tone="muted" accessible={false} importantForAccessibility="no">
          {asleep ? "Resting. She’ll answer later" : "Tap to talk"}
        </T>
      </View>
    </Plate>
  );
}

/** Work whose time is over. One at a time, the latest first: that one is still fresh. */
function HowItWent({ items }: { items: CheckIn[] }) {
  const [first, ...rest] = [...items].reverse();
  return (
    <Section title="How did it go?">
      <List>
        <CheckInRow key={first!.block_id} item={first!} />
      </List>
      {rest.length > 0 && (
        <T size="label" tone="muted" style={{ marginTop: 8 }}>
          {rest.length === 1 ? "One more after this." : `${rest.length} more after this.`}
        </T>
      )}
    </Section>
  );
}

/** What she'd like to know. Answering opens the chat, because she has something to say to it. */
function Curious({ question: q }: { question: Question }) {
  const answer = useAnswer();
  return (
    <Section title="I'd like to know">
      <Plate>
        <QuestionBody
          key={q.id}
          id={q.id}
          question={q.question}
          why={q.why}
          options={q.options}
          onAnswer={(text) => {
            answer(q.id, text);
            goTo(null);
          }}
        />
      </Plate>
    </Section>
  );
}

function NeedsYou({ day }: { day: Today }) {
  const [all, setAll] = useState(false);
  const rows = [
    ...day.approvals.map((a) => <Ask key={a.id} approval={a} />),
    ...day.attention.map((i) => (
      <Item key={i.id} style={{ paddingVertical: 16 }}>
        <InsightRow insight={i} />
      </Item>
    )),
  ];
  const hidden = rows.length - FIRST;
  return (
    <Section
      title="Needs you"
      action={
        day.pending_approvals > day.approvals.length && (
          <Button
            small
            look="bare"
            style={{ marginRight: -14 }}
            onPress={() => router.push("/activity?tab=approvals")}
          >
            {`See all ${day.pending_approvals}`}
          </Button>
        )
      }
    >
      <List>{all ? rows : rows.slice(0, FIRST)}</List>
      {hidden > 0 && (
        <Button
          small
          look="bare"
          style={{ alignSelf: "flex-start", marginTop: 4 }}
          onPress={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show ${hidden} more`}
        </Button>
      )}
    </Section>
  );
}

/** Asked once there's something worth a reminder, and only once. */
function Offer() {
  const { offered, mode } = device.useValue();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (offered || mode !== "none") return null;
  const accept = async () => {
    setBusy(true);
    try {
      const result = await turnOn();
      toast({
        text:
          result === "on"
            ? "Good. I'll only speak up when it matters."
            : "Android is blocking me. You can allow it under Settings, Notifications.",
      });
    } catch {
      toast({ text: "That didn't work. Try it under Settings, Notifications.", bad: true });
    }
    setBusy(false);
  };
  return (
    <Section title="Shall I remind you?">
      <Plate>
        <T tone="muted">
          I can tell you before events, at deadlines and with your morning brief. Never while you
          sleep.
        </T>
        <Wrap style={{ marginTop: 12 }}>
          <Button small look="primary" busy={busy} onPress={() => void accept()}>
            Yes, remind me
          </Button>
          <Button
            small
            look="bare"
            onPress={() => device.write({ ...device.read(), offered: true })}
          >
            Not now
          </Button>
        </Wrap>
      </Plate>
    </Section>
  );
}

function BellLink({ count }: { count: number }) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count ? `Notifications, ${count} unread` : "Notifications"}
      onPress={() => router.push("/activity?tab=notifications")}
      style={{
        minWidth: TOUCH,
        minHeight: TOUCH,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
        gap: 6,
      }}
    >
      <Bell size={20} color={c.textMuted} />
      {count > 0 && (
        <T size="label" num>
          {count}
        </T>
      )}
    </Pressable>
  );
}

/** `asked` when the same questions stand below with their answers beside them. */
const Brief = ({ brief, asked }: { brief: Review; asked: boolean }) => (
  <View style={{ marginTop: 12, gap: 12 }}>
    <T num>{brief.body}</T>
    {brief.suggestion && (
      <T tone="muted" num>
        {brief.suggestion}
      </T>
    )}
    {(asked ? [] : brief.questions).map((q) => (
      <T key={q} tone="muted">
        {q}
      </T>
    ))}
  </View>
);

function Listen({ brief }: { brief: Review }) {
  const me = useMe().data;
  const speaking = useSpeaking();
  const words = [brief.headline, brief.body, brief.suggestion].filter(Boolean).join(" ");
  return (
    <Button
      icon={speaking ? VolumeX : Volume2}
      onPress={() =>
        speaking ? speaker.stop() : speaker.say(words, me?.voice_lang ?? "en-US", me?.tts_voice)
      }
    >
      {speaking ? "Stop" : "Listen"}
    </Button>
  );
}

function Ask({ approval }: { approval: Approval }) {
  const c = useColors();
  const open = useDialog();
  return (
    <Item>
      <RowButton onPress={() => open({ kind: "approval", id: approval.id })}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T weight="500">{approval.title}</T>
            <T size="label" tone="muted">
              {approval.rationale}
            </T>
          </View>
          <T size="label" weight="500" tone="accent">
            Review
          </T>
          <ChevronRight size={16} color={c.accent} />
        </View>
      </RowButton>
    </Item>
  );
}

function Next({ item: n, today }: { item: NextItem; today: string }) {
  const tz = useTz();
  const open = useDialog();
  const done = useAction<void, { activity_id?: string | null } | { id: string }>(
    () => (n.task_id ? calls.completeTask(n.task_id) : calls.updateBlock(n.id, { status: "done" })),
    { refresh: PLAN, say: "Done. One less thing." },
  );
  const day = relativeDay(n.starts_at, tz, new Date(`${today}T12:00:00Z`));
  const show =
    n.kind === "event"
      ? () => open({ kind: "event", id: n.id })
      : n.task_id
        ? () => open({ kind: "task", id: n.task_id! })
        : undefined;
  const body = (
    <View style={{ flexDirection: "row", gap: 12, alignItems: "baseline" }}>
      <View style={{ minWidth: 72 }}>
        <T size="label" num>
          {clock(n.starts_at, tz)}
        </T>
        {day !== "Today" && (
          <T size="caption" tone="faint">
            {day}
          </T>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <T weight="500">{n.title}</T>
        <T size="label" tone="muted" num>
          {n.kind === "block" && n.ends_at
            ? `${duration((Date.parse(n.ends_at) - Date.parse(n.starts_at)) / 60_000)}. ${n.note}`
            : n.note}
        </T>
      </View>
    </View>
  );
  return (
    <Item style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 64 }}>
      {show ? (
        <RowButton onPress={show} style={{ flex: 1 }}>
          {body}
        </RowButton>
      ) : (
        <View style={{ flex: 1, paddingVertical: 12 }}>{body}</View>
      )}
      {n.kind !== "event" && (
        <CheckCircle
          label={`Mark “${n.title}” as done`}
          busy={done.isPending}
          onPress={() => done.mutate()}
        />
      )}
    </Item>
  );
}
