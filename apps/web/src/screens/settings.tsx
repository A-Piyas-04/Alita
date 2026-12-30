"use client";

import {
  ANSWERS,
  FOLLOW_UP,
  LANGUAGES,
  LIVE_PRIVACY,
  LIVE_VOICES,
  NUDGES,
  PRIVACY,
  PUSHBACK,
  type Profile,
  type ProfilePatch,
  REPEAT_DAYS,
  SETTINGS_PARTS,
  type Style,
  TONES,
  type SettingsPart,
  isCalendar,
  isSettingsPart,
  VOICE_PRIVACY,
  WEEKDAYS,
  ago,
  clock,
  keys,
  messageOf,
  pickVoice,
  relativeDay,
  midSentence,
  whereItWent,
} from "@alita/api-client";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { ConnectionsPart } from "@/components/connections";
import { Chips } from "@/components/form";
import { LookPicker } from "@/components/look";
import { Back, Page } from "@/components/shell";
import { Show } from "@/components/show";
import { SkillsPart } from "@/components/skills";
import { useUsage } from "@/components/status";
import { useToast } from "@/components/toast";
import {
  Button,
  Field,
  Input,
  PageTitle,
  Section,
  Select,
  Swap,
  Switch,
  useThumb,
} from "@/components/ui";
import { calls, useAction, useLife, useMe } from "@/lib/data";
import { useWide } from "@/lib/browser";
import { allowDesktop, canDesktop, onDesktop } from "@/lib/news";
import { useSave } from "@/lib/save";
import { signOut, unsent } from "@/lib/session";
import { speaker, useVoices } from "@/lib/voice";
import { useWakeSetting } from "@/lib/wake";

interface Part {
  me: Profile;
  save: (patch: ProfilePatch) => void;
}

const VIEWS: Record<SettingsPart, React.FC<Part>> = {
  profile: ProfileAndTime,
  voice: VoicePart,
  notifications: NotificationsPart,
  autonomy: AutonomyPart,
  calendar: CalendarPart,
  connections: ConnectionsPart,
  skills: SkillsPart,
  ai: AiPart,
  privacy: PrivacyPart,
};
const at = (id: SettingsPart) => SETTINGS_PARTS.findIndex((p) => p.id === id);

/** On a wide screen the subjects stay beside what they open. On a small one they take turns. */
export function SettingsScreen() {
  const me = useMe();
  const save = useSave();
  const wide = useWide();
  const asked = useSearchParams().get("tab");
  const part = isSettingsPart(asked) ? asked : null;
  const shown = part ?? (wide ? "profile" : null);
  const detail = (profile: Profile, id: SettingsPart) => {
    const View = VIEWS[id];
    return (
      <div className="plate rounded-card p-5 sm:p-6">
        <h2 className="mb-5 text-heading font-semibold">{SETTINGS_PARTS[at(id)]!.label}</h2>
        <View me={profile} save={save.mutate} />
      </div>
    );
  };
  return (
    <Page width="broad">
      {part && !wide ? (
        <Back href="/settings">All settings</Back>
      ) : (
        <Back href="/profile" small>
          More
        </Back>
      )}
      <PageTitle action={(wide || !shown) && <LookPicker />}>Settings</PageTitle>
      <Show query={me} lines={8} label="Loading your settings">
        {(profile) =>
          wide ? (
            <div className="grid grid-cols-[17rem_minmax(0,1fr)] items-start gap-7">
              <Subjects me={profile} shown={shown} />
              <Swap id={shown!} order={at(shown!)}>
                {detail(profile, shown!)}
              </Swap>
            </div>
          ) : (
            <Swap id={shown ?? "all"} level={shown ? 1 : 0}>
              {shown ? detail(profile, shown) : <Subjects me={profile} shown={null} />}
            </Swap>
          )
        }
      </Show>
    </Page>
  );
}

function Subjects({ me, shown }: { me: Profile; shown: SettingsPart | null }) {
  const [track, thumb] = useThumb(shown ?? "");
  return (
    <nav aria-label="Settings" className="plate rounded-card p-2">
      <div ref={track} className="relative">
        {thumb && (
          <span
            aria-hidden
            style={thumb}
            className="key pointer-events-none absolute top-0 left-0 rounded-[13px] !transition-transform !duration-(--motion-base)"
          />
        )}
        {SETTINGS_PARTS.map((p) => (
          <Link
            key={p.id}
            href={`/settings?tab=${p.id}`}
            scroll={false}
            aria-current={p.id === shown ? "true" : undefined}
            data-on={p.id === shown || undefined}
            className="relative flex min-h-16 items-center gap-3 rounded-[13px] px-3.5 py-2.5"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-medium">{p.label}</span>
              <span className="num block text-label text-muted">{p.now(me)}</span>
            </span>
            <ChevronRight size={16} aria-hidden className="shrink-0 text-faint lg:hidden" />
          </Link>
        ))}
      </div>
    </nav>
  );
}

const Row = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) => (
  <div className="flex min-h-16 items-center justify-between gap-4 py-2">
    <div className="min-w-0">
      <p>{label}</p>
      {hint && <p className="text-label text-muted">{hint}</p>}
    </div>
    {children}
  </div>
);

const short = (time: string) => time.slice(0, 5);

function Time({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [text, setText] = useState(short(value));
  return (
    <Field label={label}>
      {(p) => (
        <Input
          {...p}
          type="time"
          required
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => (text ? text !== short(value) && onChange(text) : setText(short(value)))}
        />
      )}
    </Field>
  );
}

const Grid = ({ children }: { children: React.ReactNode }) => (
  <div className="grid gap-4 sm:grid-cols-2">{children}</div>
);

export const zones = () => {
  const known = Intl.supportedValuesOf("timeZone");
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return known.includes(mine) ? known : [mine, ...known];
};

function ProfileAndTime({ me, save }: Part) {
  const [name, setName] = useState(me.display_name);
  const [all] = useState(zones);
  const [here] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const known = useLife().data?.rhythms.length !== 0;
  return (
    <div className="space-y-4">
      <Grid>
        <Field label="What should I call you?">
          {(p) => (
            <Input
              {...p}
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => name.trim() !== me.display_name && save({ display_name: name.trim() })}
            />
          )}
        </Field>
        <Field
          label="Time zone"
          hint={here === me.timezone ? undefined : `This device is in ${here.replace("_", " ")}.`}
        >
          {(p) => (
            <Select {...p} value={me.timezone} onChange={(e) => save({ timezone: e.target.value })}>
              {[...new Set([me.timezone, ...all])].map((z) => (
                <option key={z}>{z}</option>
              ))}
            </Select>
          )}
        </Field>
        <Time
          label="Asleep from"
          value={me.sleep_start}
          onChange={(v) => save({ sleep_start: v })}
        />
        <Time label="Awake from" value={me.sleep_end} onChange={(v) => save({ sleep_end: v })} />
      </Grid>
      <Chips
        label="Your weekend"
        options={REPEAT_DAYS}
        value={me.weekend_days}
        onChange={(days) => save({ weekend_days: [...days].sort((a, b) => a - b) })}
      />
      <Link
        href="/life?tab=week"
        className="key flex min-h-16 items-center gap-3 rounded-control px-4 py-2.5"
      >
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Your ordinary week</span>
          <span className="block text-label text-muted">
            The hours of each job, and the time that stays free
          </span>
        </span>
        <ChevronRight size={16} aria-hidden className="shrink-0 text-faint" />
      </Link>
      {!known && (
        <fieldset>
          <legend className="mb-3 text-label text-muted">
            Until I know your week, I plan between these hours.
          </legend>
          <Grid>
            <Time label="From" value={me.work_start} onChange={(v) => save({ work_start: v })} />
            <Time label="Until" value={me.work_end} onChange={(v) => save({ work_end: v })} />
          </Grid>
        </fieldset>
      )}
      <Row label="Plan work on weekends too" hint="Off means weekends stay yours.">
        <Switch
          label="Plan work on weekends too"
          checked={me.work_on_weekends}
          onChange={(on) => save({ work_on_weekends: on })}
        />
      </Row>
    </div>
  );
}

function VoicePart({ me, save }: Part) {
  const voices = useVoices();
  const base = me.voice_lang.slice(0, 2);
  const fitting = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const best = pickVoice(voices, me.voice_lang, me.tts_voice);
  const sample =
    base === "bn" ? "আমি আলিটা। আজ কী কী করার আছে?" : "I'm ALITA. What's on your plate today?";
  return (
    <div className="space-y-4">
      <Grid>
        <Field label="Language you speak to me">
          {(p) => (
            <Select
              {...p}
              value={me.voice_lang}
              onChange={(e) => save({ voice_lang: e.target.value, tts_voice: null })}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          label="My voice"
          hint={fitting.length ? undefined : "This device has no voice for that language."}
        >
          {(p) => (
            <Select
              {...p}
              disabled={!fitting.length}
              value={me.tts_voice ?? ""}
              onChange={(e) => {
                save({ tts_voice: e.target.value || null });
                speaker.say(sample, me.voice_lang, e.target.value || null);
              }}
            >
              <option value="">{best ? `Best match (${best.name})` : "Best match"}</option>
              {fitting.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </Grid>
      <Button
        small
        disabled={!fitting.length}
        onClick={() => speaker.say(sample, me.voice_lang, me.tts_voice)}
      >
        Hear it
      </Button>
      <div className="grooves">
        <Row label="Read my answers aloud" hint="Only what I say, never the cards.">
          <Switch
            label="Read answers aloud"
            checked={me.tts_enabled}
            onChange={(on) => save({ tts_enabled: on })}
          />
        </Row>
        <Row
          label="Send what I say straight away"
          hint="Off lets you check the words before they go."
        >
          <Switch
            label="Send speech straight away"
            checked={me.voice_send_immediately}
            onChange={(on) => save({ voice_send_immediately: on })}
          />
        </Row>
      </div>
      <Section title="Conversations">
        <div className="space-y-4">
          <p className="max-w-prose text-label text-muted">
            Press the Orbit, or Ctrl and full stop, and just talk. {LIVE_PRIVACY}
          </p>
          <div className="grooves">
            <Row
              label="Talk through Google's live voice"
              hint="Quick, and you can interrupt me. Off: your browser hears and speaks."
            >
              <Switch
                label="Talk through Google's live voice"
                checked={me.style.live ?? true}
                onChange={(live) => save({ style: { ...me.style, live } })}
              />
            </Row>
            <WakeRow lang={me.voice_lang} />
          </div>
          <StylePick
            label="My voice in a conversation"
            of="voice"
            options={LIVE_VOICES}
            me={me}
            save={save}
          />
        </div>
      </Section>
      <Section title="How I talk to you">
        <div className="space-y-4">
          <StylePick label="My answers" of="answers" options={ANSWERS} me={me} save={save} />
          <StylePick label="My tone" of="tone" options={TONES} me={me} save={save} />
          <StylePick
            label="When I think you're wrong"
            of="pushback"
            options={PUSHBACK}
            me={me}
            save={save}
          />
        </div>
      </Section>
      <p className="max-w-prose text-label text-muted">{VOICE_PRIVACY}</p>
    </div>
  );
}

/** Only where the browser can listen for it by itself, without sending a sound anywhere. */
function WakeRow({ lang }: { lang: string }) {
  const { can, on, busy, set } = useWakeSetting(lang);
  if (!can) return null;
  return (
    <Row
      label="Listen for “Hey ALITA”"
      hint={
        busy
          ? "Getting the words ready on this device."
          : "While ALITA is open in this browser. It stays on this device."
      }
    >
      <Switch label="Listen for “Hey ALITA”" checked={on} onChange={(to) => void set(to)} />
    </Row>
  );
}

function StylePick<K extends "answers" | "tone" | "pushback" | "voice">({
  label,
  of,
  options,
  me,
  save,
}: Part & {
  label: string;
  of: K;
  options: readonly { value: NonNullable<Style[K]>; label: string; hint: string }[];
}) {
  const now = me.style[of] ?? options[0]!.value;
  return (
    <Field label={label} hint={options.find((o) => o.value === now)?.hint}>
      {(p) => (
        <Select
          {...p}
          value={now}
          onChange={(e) => save({ style: { ...me.style, [of]: e.target.value } })}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      )}
    </Field>
  );
}

function NotificationsPart({ me, save }: Part) {
  const [now] = useState(() => Date.now());
  const paused = me.proactive_paused_until && Date.parse(me.proactive_paused_until) > now;
  const focused = me.focus_until && Date.parse(me.focus_until) > now;
  const prefs = me.notification_prefs;
  const inMinutes = (n: number) => new Date(Date.now() + n * 60_000).toISOString();
  const tomorrow = () => {
    const at = new Date(Date.now() + 86_400_000);
    return at.toISOString();
  };
  return (
    <div className="space-y-4">
      {paused ? (
        <div className="flex flex-wrap items-center gap-3">
          <p>
            Quiet until {midSentence(relativeDay(me.proactive_paused_until!, me.timezone))} at{" "}
            {clock(me.proactive_paused_until!, me.timezone)}.
          </p>
          <Button small onClick={() => save({ proactive_paused_until: null })}>
            Start again
          </Button>
        </div>
      ) : focused ? (
        <div className="flex flex-wrap items-center gap-3">
          <p>
            You&apos;re concentrating until {clock(me.focus_until!, me.timezone)}. Only what you
            asked for by the minute gets through.
          </p>
          <Button small onClick={() => save({ focus_until: null })}>
            I&apos;m done
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          <Button small onClick={() => save({ focus_until: inMinutes(90) })}>
            Leave me alone for 90 minutes
          </Button>
          <Button small onClick={() => save({ proactive_paused_until: tomorrow() })}>
            Pause for a day
          </Button>
        </div>
      )}
      <Field
        label="How closely should I follow up?"
        hint={FOLLOW_UP.find((f) => f.value === me.follow_up)!.hint}
      >
        {(p) => (
          <Select
            {...p}
            value={me.follow_up}
            onChange={(e) => save({ follow_up: e.target.value as Profile["follow_up"] })}
          >
            {FOLLOW_UP.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Grid>
        <Time
          label="Quiet from"
          value={me.quiet_start}
          onChange={(v) => save({ quiet_start: v })}
        />
        <Time label="Quiet until" value={me.quiet_end} onChange={(v) => save({ quiet_end: v })} />
        <Time
          label="Morning brief at"
          value={me.briefing_time}
          onChange={(v) => save({ briefing_time: v })}
        />
        <Time
          label="Evening review at"
          value={me.evening_review_time}
          onChange={(v) => save({ evening_review_time: v })}
        />
        <Field label="Weekly review on">
          {(p) => (
            <Select
              {...p}
              value={me.weekly_review_dow}
              onChange={(e) => save({ weekly_review_dow: Number(e.target.value) })}
            >
              {WEEKDAYS.map((d, i) => (
                <option key={d} value={i + 1}>
                  {d}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Time
          label="Weekly review at"
          value={me.weekly_review_time}
          onChange={(v) => save({ weekly_review_time: v })}
        />
        <Field label="Most nudges in a day" hint="Reminders you asked for don't count.">
          {(p) => (
            <Select
              {...p}
              value={me.max_daily_nudges}
              onChange={(e) => save({ max_daily_nudges: Number(e.target.value) })}
            >
              {[...new Set([0, 1, 2, 3, 5, 8, 12, me.max_daily_nudges])]
                .sort((a, b) => a - b)
                .map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? "None" : n}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </Grid>
      <div className="grooves">
        <Desktop />
        {NUDGES.map((n) => (
          <Row key={n.label} label={n.label} hint={n.hint}>
            <Switch
              label={n.label}
              checked={n.kinds.every((k) => prefs[k] !== false)}
              onChange={(on) =>
                save({
                  notification_prefs: {
                    ...prefs,
                    ...Object.fromEntries(n.kinds.map((k) => [k, on])),
                  },
                })
              }
            />
          </Row>
        ))}
        <Row
          label="Show details on the lock screen"
          hint="Off shows only “ALITA has an update” on your phone."
        >
          <Switch
            label="Show details on the lock screen"
            checked={me.lock_screen_detail}
            onChange={(on) => save({ lock_screen_detail: on })}
          />
        </Row>
      </div>
    </div>
  );
}

/** While ALITA is open in a tab, this computer can show what she says. */
function Desktop() {
  const on = onDesktop.useValue();
  const toast = useToast();
  return (
    <Row
      label="Show them on this device"
      hint="While ALITA is open in a tab. The Android app shows them any time."
    >
      <Switch
        label="Show notifications on this device"
        checked={on}
        disabled={!canDesktop()}
        onChange={(to) =>
          void allowDesktop(to).then((allowed) => {
            if (!allowed)
              toast({
                text: "Your browser blocks notifications from this page. Allow them next to the address, then try again.",
                bad: true,
              });
          })
        }
      />
    </Row>
  );
}

function AutonomyPart({ me, save }: Part) {
  const set = (key: keyof Profile["autonomy"], alone: boolean) =>
    save({ autonomy: { ...me.autonomy, [key]: alone ? "auto" : "ask" } });
  return (
    <div>
      <div className="grooves">
        <Row
          label="Move flexible work when plans change"
          hint="Off means I ask before moving anything that already has a place."
        >
          <Switch
            label="Move flexible work without asking"
            checked={me.autonomy.move_flexible_blocks === "auto"}
            onChange={(on) => set("move_flexible_blocks", on)}
          />
        </Row>
        <Row label="Remind you before events and pinned work">
          <Switch
            label="Send reminders"
            checked={me.autonomy.send_reminders === "auto"}
            onChange={(on) => set("send_reminders", on)}
          />
        </Row>
        <Row
          label="Add events to your Google Calendar"
          hint="Off means I ask each time. Only matters once it's connected."
        >
          <Switch
            label="Add events to Google Calendar without asking"
            checked={me.autonomy.create_calendar_events === "auto"}
            onChange={(on) => set("create_calendar_events", on)}
          />
        </Row>
      </div>
      <p className="mt-4 max-w-prose text-label text-muted">
        Some things always need your yes: messages, promises, cancelling with other people, and
        changes to who you are. What I may use outside is under{" "}
        <Link className="underline" href="/settings?tab=connections">
          Connections and tools
        </Link>
        .
      </p>
    </div>
  );
}

const BACK: Record<string, string> = {
  connected: "Google Calendar is connected.",
  cancelled: "You stopped before it was connected. Nothing changed.",
  failed: "Google didn't let me in. Try connecting again.",
};

function CalendarPart({ me }: Part) {
  const list = useQuery({ queryKey: keys.integrations, queryFn: calls.integrations });
  const back = useSearchParams().get("google");
  const [url, setUrl] = useState("");
  const refresh = ["integrations", "planner", "today"] as const;
  const link = useAction(() => calls.connectIcs(url.trim()), {
    refresh,
    say: "Connected. I'll plan around it from now on.",
    onDone: () => setUrl(""),
  });
  const google = useAction(calls.googleStart, {
    refresh: [],
    onDone: ({ url: to }) => window.location.assign(to),
  });
  const sync = useAction(calls.syncNow, { refresh, say: "Checking your calendars now." });
  const choose = useAction(calls.chooseCalendars, { refresh });
  const cut = useAction(calls.disconnect, {
    refresh,
    say: "Disconnected. Its events are gone from here.",
  });
  return (
    <Show query={list} lines={2}>
      {(all) => (
        <div className="space-y-6">
          {back && BACK[back] && <p role="status">{BACK[back]}</p>}
          {all.filter(isCalendar).map((i) => {
            const isGoogle = i.provider === "google_calendar";
            const on = i.status === "connected" || i.status === "needs_reauth";
            return (
              <div key={i.provider} className="[&+&]:border-t [&+&]:border-line [&+&]:pt-5">
                <p className="font-medium">
                  {isGoogle ? "Google Calendar" : "Private calendar link"}
                </p>
                <p className="mt-0.5 max-w-prose text-label text-muted">
                  {i.status === "connected"
                    ? `${i.label ? `${i.label}. ` : ""}${i.last_synced_at ? `Checked ${ago(i.last_synced_at)}.` : "First check is on its way."}`
                    : i.status === "needs_reauth"
                      ? "Google signed me out. Connect it again to keep it up to date."
                      : i.status === "unavailable"
                        ? "Not set up on this server yet. The link below works without it."
                        : isGoogle
                          ? "Reads your events, and writes back only the ones you approve."
                          : "Reads any calendar with an “ICS” or “iCal” link. In Google Calendar it's under Settings, your calendar, “Secret address in iCal format”."}
                </p>
                {i.last_error && i.status === "connected" && (
                  <p className="mt-1 text-label text-warning">{i.last_error}</p>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {isGoogle && (i.status === "disconnected" || i.status === "needs_reauth") && (
                    <Button small busy={google.isPending} onClick={() => google.mutate()}>
                      {i.status === "needs_reauth" ? "Reconnect" : "Connect Google Calendar"}
                    </Button>
                  )}
                  {i.status === "connected" && (
                    <Button small busy={sync.isPending} onClick={() => sync.mutate()}>
                      Check now
                    </Button>
                  )}
                  {on && (
                    <Button
                      small
                      look="danger"
                      busy={cut.isPending && cut.variables === i.provider}
                      onClick={() => cut.mutate(i.provider)}
                    >
                      Disconnect
                    </Button>
                  )}
                </div>
                {isGoogle && on && i.calendars.length > 1 && (
                  <div className="mt-4">
                    <Chips
                      label="Which of them count?"
                      options={i.calendars.map((c) => ({ value: c.id, label: c.label }))}
                      value={i.calendars.filter((c) => c.on).map((c) => c.id)}
                      onChange={(ids) => choose.mutate(ids)}
                    />
                  </div>
                )}
                {!isGoogle && !on && (
                  <form
                    className="mt-1 flex flex-wrap items-end gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      link.mutate();
                    }}
                  >
                    <div className="min-w-60 flex-1">
                      <Field label="Calendar link">
                        {(p) => (
                          <Input
                            {...p}
                            required
                            inputMode="url"
                            autoComplete="off"
                            placeholder="https://"
                            value={url}
                            onChange={(e) => setUrl(e.target.value)}
                          />
                        )}
                      </Field>
                    </div>
                    <Button type="submit" busy={link.isPending}>
                      Connect
                    </Button>
                  </form>
                )}
              </div>
            );
          })}
          <p className="text-label text-faint">Times are shown in {me.timezone}.</p>
        </div>
      )}
    </Show>
  );
}

const ROLE = { main: "Everyday thinking", backup: "Backup", smart: "Hard questions" };

function AiPart({ me }: Part) {
  const usage = useUsage();
  return (
    <Show query={usage} lines={3}>
      {(u) => (
        <div>
          <p className="mb-2">
            {u.status.state === "ready" ? "Everything works." : u.status.message}
          </p>
          <dl className="grooves">
            {u.models.map((m) => (
              <div key={m.role} className="flex min-h-14 items-center justify-between gap-4 py-2">
                <dt>
                  {ROLE[m.role]}
                  <span className="block text-label text-faint">{m.model}</span>
                </dt>
                <dd className="num text-right text-label text-muted">
                  {m.used} of {m.limit} used today
                </dd>
              </div>
            ))}
          </dl>
          <p className="num mt-3 text-label text-muted">
            The free allowance starts over {midSentence(relativeDay(u.resets_at, me.timezone))} at{" "}
            {clock(u.resets_at, me.timezone)}. When it runs out, your plan, reminders and briefs
            keep working, and I answer messages later.
          </p>
          <Spent />
        </div>
      )}
    </Show>
  );
}

/** Where the thinking went lately: conversations, and work done alone. */
function Spent() {
  const talks = useQuery({ queryKey: keys.conversations, queryFn: () => calls.conversations() });
  const works = useQuery({ queryKey: keys.work, queryFn: calls.works });
  const all = whereItWent(talks.data?.items ?? [], works.data ?? []);
  if (!all.length) return null;
  return (
    <div className="mt-6">
      <h3 className="font-medium">What it went to</h3>
      <ul className="grooves mt-1">
        {all.map((x) => (
          <li key={x.id} className="flex min-h-12 items-center justify-between gap-4 py-2">
            <span className="min-w-0 truncate">{x.name}</span>
            <span className="num shrink-0 text-label text-muted">{x.words}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const WORDS = "delete everything";

function PrivacyPart({ me }: Part) {
  const toast = useToast();
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [losing, setLosing] = useState(0);
  const save = useMutation({
    mutationFn: calls.exportData,
    onSuccess: (data) => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "alita-export.json";
      a.click();
      URL.revokeObjectURL(url);
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  const leave = useMutation({
    mutationFn: calls.leave,
    onSuccess: async () => {
      await signOut();
      router.replace("/sign-in");
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  return (
    <div className="space-y-5">
      <p className="max-w-prose text-muted">{PRIVACY}</p>
      <p className="max-w-prose text-label text-muted">
        With a paid Gemini key, Google says it doesn&apos;t use your content to improve its
        products. ALITA works the same either way.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button busy={save.isPending} onClick={() => save.mutate()}>
          Download everything
        </Button>
        <Button onClick={() => (unsent() ? setLosing(unsent()) : void signOut())}>Sign out</Button>
      </div>
      {losing > 0 && (
        <div role="alert" className="flex flex-wrap items-center gap-2">
          <p className="min-w-48 flex-1">
            {losing === 1 ? "One message hasn't" : `${losing} messages haven't`} reached me yet.
            Signing out deletes {losing === 1 ? "it" : "them"} from this device.
          </p>
          <Button small onClick={() => setLosing(0)}>
            Stay signed in
          </Button>
          <Button small look="danger" onClick={() => void signOut()}>
            Sign out anyway
          </Button>
        </div>
      )}
      <p className="text-label text-faint">Signed in as {me.email}</p>
      {leaving ? (
        <form
          className="max-w-md space-y-4 border-t border-line pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            leave.mutate();
          }}
        >
          <p>
            This deletes your account and everything in it, for good. Download your data first if
            you want to keep it.
          </p>
          <Field label={`Type “${WORDS}” to go on`}>
            {(p) => (
              <Input
                {...p}
                autoComplete="off"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            )}
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              look="danger"
              disabled={typed.trim().toLowerCase() !== WORDS}
              busy={leave.isPending}
            >
              Delete my account
            </Button>
            <Button onClick={() => setLeaving(false)}>Keep my account</Button>
          </div>
        </form>
      ) : (
        <Button look="danger" onClick={() => setLeaving(true)}>
          Delete my account
        </Button>
      )}
    </div>
  );
}
