import {
  ANSWERS,
  LANGUAGES,
  LIVE_PRIVACY,
  LIVE_VOICES,
  PUSHBACK,
  type Profile,
  TONES,
  VOICE_PRIVACY,
  pickVoice,
} from "@alita/api-client";
import { View } from "react-native";
import { Select } from "@/components/form";
import { T } from "@/components/text";
import { Button, Stack, Toggle } from "@/components/ui";
import { speaker, useVoices } from "@/lib/voice";
import type { Part } from "@/lib/save";
import { canWait, openAssistantSettings, useIsAssistant, useWakeSetting } from "@/lib/wake";

export function VoicePart({ me, save }: Part) {
  const voices = useVoices();
  const base = me.voice_lang.slice(0, 2);
  const fitting = voices.filter((v) => v.lang.toLowerCase().startsWith(base));
  const best = pickVoice(voices, me.voice_lang);
  const sample =
    base === "bn" ? "আমি আলিটা। আজ কী কী করার আছে?" : "I'm ALITA. What's on your plate today?";
  return (
    <Stack>
      <Select
        label="Language you speak to me"
        value={me.voice_lang}
        onChange={(voice_lang) => save({ voice_lang, tts_voice: null })}
        options={LANGUAGES.map((l) => ({ value: l.code as string, label: l.label }))}
      />
      <Select<string>
        label="My voice"
        hint={fitting.length ? undefined : "This phone has no voice for that language."}
        disabled={!fitting.length}
        value={me.tts_voice ?? ""}
        onChange={(voice) => {
          save({ tts_voice: voice || null });
          void speaker.say(sample, me.voice_lang, voice || null);
        }}
        options={[
          { value: "", label: best ? `Best match (${best.name})` : "Best match" },
          ...fitting.map((v) => ({ value: v.id, label: v.name })),
        ]}
      />
      <Button
        small
        disabled={!fitting.length}
        style={{ alignSelf: "flex-start" }}
        onPress={() => void speaker.say(sample, me.voice_lang, me.tts_voice)}
      >
        Hear it
      </Button>
      <View>
        <Toggle
          ruled
          label="Talk through Google's live voice"
          hint="Quicker, and you can interrupt me mid-sentence. Off, this phone does the hearing and speaking."
          on={me.style.live ?? true}
          set={(live) => save({ style: { ...me.style, live } })}
        />
        {canWait && <WakeRows />}
        <Toggle
          ruled
          label="Read my answers aloud"
          hint="Only what I say, never the cards."
          on={me.tts_enabled}
          set={(on) => save({ tts_enabled: on })}
        />
        <Toggle
          ruled
          label="Send what I say straight away"
          hint="Off lets you check the words before they go."
          on={me.voice_send_immediately}
          set={(on) => save({ voice_send_immediately: on })}
        />
      </View>
      <StylePick
        label="My voice in a conversation"
        of="voice"
        options={LIVE_VOICES}
        me={me}
        save={save}
      />
      <StylePick label="My answers" of="answers" options={ANSWERS} me={me} save={save} />
      <StylePick label="My tone" of="tone" options={TONES} me={me} save={save} />
      <StylePick
        label="When I think you’re wrong"
        of="pushback"
        options={PUSHBACK}
        me={me}
        save={save}
      />
      <T size="label" tone="muted">
        {VOICE_PRIVACY} {LIVE_PRIVACY}
      </T>
    </Stack>
  );
}

/** Ways to reach her without looking for the app first. */
function WakeRows() {
  const { on, set } = useWakeSetting();
  const assistant = useIsAssistant();
  return (
    <>
      <Toggle
        ruled
        label="Listen for “Hey ALITA”"
        hint="All day, also with the screen off. Only this phone listens, and it uses some battery."
        on={on}
        set={(to) => void set(to)}
      />
      <View style={{ paddingVertical: 12, gap: 8 }}>
        <T>Assistant button</T>
        <T size="label" tone="muted">
          {assistant
            ? "Your phone’s assistant button and the button on your headset open a conversation with me."
            : "Choose ALITA as the assistant app, and your phone’s assistant button opens a conversation with me."}
        </T>
        <Button small style={{ alignSelf: "flex-start" }} onPress={openAssistantSettings}>
          Open the phone’s settings
        </Button>
      </View>
    </>
  );
}

type Style = Profile["style"];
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
    <Select<string>
      label={label}
      hint={options.find((o) => o.value === now)?.hint}
      value={now}
      onChange={(value) => save({ style: { ...me.style, [of]: value } })}
      options={options.map((o) => ({ value: o.value, label: o.label }))}
    />
  );
}
