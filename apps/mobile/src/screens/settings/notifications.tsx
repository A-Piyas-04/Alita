import { FOLLOW_UP, NUDGES, WEEKDAYS, clock, midSentence, relativeDay } from "@alita/api-client";
import { useState } from "react";
import { Linking, View } from "react-native";
import { Select, TimeInput } from "@/components/form";
import { T } from "@/components/text";
import { useToast } from "@/components/toast";
import { Button, Stack, Toggle } from "@/components/ui";
import { device, turnOn } from "@/lib/notifications";
import { useNow } from "@/lib/now";
import { Pair } from "./profile";
import type { Part } from "@/lib/save";

const HOW = {
  remote: "This phone gets notifications even when the app is closed.",
  local:
    "This phone reminds you on its own. It checks for changes while the app is open, and about once an hour when it's closed.",
  none: "This phone doesn't show my notifications yet.",
};

function ThisPhone() {
  const { mode } = device.useValue();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const allow = async () => {
    setBusy(true);
    try {
      if ((await turnOn()) === "blocked") await Linking.openSettings();
    } catch {
      toast({ text: "That didn't work. Try again in a moment.", bad: true });
    }
    setBusy(false);
  };
  return (
    <Stack gap={12} style={{ alignItems: "flex-start" }}>
      <T tone="muted">{HOW[mode]}</T>
      {mode === "none" && (
        <Button small look="primary" busy={busy} onPress={() => void allow()}>
          Allow notifications
        </Button>
      )}
    </Stack>
  );
}

export function NotificationsPart({ me, save }: Part) {
  const now = useNow();
  const until = me.proactive_paused_until;
  const paused = until && Date.parse(until) > now.getTime();
  const prefs = me.notification_prefs;
  return (
    <Stack>
      <ThisPhone />
      {paused ? (
        <Stack gap={12} style={{ alignItems: "flex-start" }}>
          <T num>
            Quiet until {midSentence(relativeDay(until, me.timezone))} at{" "}
            {clock(until, me.timezone)}.
          </T>
          <Button small onPress={() => save({ proactive_paused_until: null })}>
            Start again
          </Button>
        </Stack>
      ) : (
        <Button
          small
          style={{ alignSelf: "flex-start" }}
          onPress={() =>
            save({ proactive_paused_until: new Date(Date.now() + 86_400_000).toISOString() })
          }
        >
          Pause for a day
        </Button>
      )}
      <Select
        label="How closely should I follow up?"
        hint={FOLLOW_UP.find((f) => f.value === me.follow_up)!.hint}
        value={me.follow_up}
        onChange={(follow_up) => save({ follow_up })}
        options={FOLLOW_UP}
      />
      <Pair>
        <TimeInput
          label="Quiet from"
          value={me.quiet_start}
          onChange={(v) => save({ quiet_start: v })}
        />
        <TimeInput
          label="Quiet until"
          value={me.quiet_end}
          onChange={(v) => save({ quiet_end: v })}
        />
      </Pair>
      <Pair>
        <TimeInput
          label="Morning brief"
          value={me.briefing_time}
          onChange={(v) => save({ briefing_time: v })}
        />
        <TimeInput
          label="Evening review"
          value={me.evening_review_time}
          onChange={(v) => save({ evening_review_time: v })}
        />
      </Pair>
      <Pair>
        <Select
          label="Weekly review"
          value={me.weekly_review_dow}
          onChange={(weekly_review_dow) => save({ weekly_review_dow })}
          options={WEEKDAYS.map((label, i) => ({ value: i + 1, label }))}
        />
        <TimeInput
          label="At"
          value={me.weekly_review_time}
          onChange={(v) => save({ weekly_review_time: v })}
        />
      </Pair>
      <Select
        label="Most nudges in a day"
        hint="Reminders you asked for don't count."
        value={me.max_daily_nudges}
        onChange={(max_daily_nudges) => save({ max_daily_nudges })}
        options={[...new Set([0, 1, 2, 3, 5, 8, 12, me.max_daily_nudges])]
          .sort((a, b) => a - b)
          .map((n) => ({ value: n, label: n ? String(n) : "None" }))}
      />
      <View>
        {NUDGES.map((n) => (
          <Toggle
            key={n.label}
            ruled
            label={n.label}
            hint={n.hint}
            on={n.kinds.every((k) => prefs[k] !== false)}
            set={(on) =>
              save({
                notification_prefs: {
                  ...prefs,
                  ...Object.fromEntries(n.kinds.map((k) => [k, on])),
                },
              })
            }
          />
        ))}
        <Toggle
          ruled
          label="Show details on the lock screen"
          hint="Off shows only “ALITA has an update”."
          on={me.lock_screen_detail}
          set={(on) => save({ lock_screen_detail: on })}
        />
      </View>
    </Stack>
  );
}
