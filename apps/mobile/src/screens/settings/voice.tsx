import { LANGUAGES, VOICE_PRIVACY, pickVoice } from "@alita/api-client";
import { View } from "react-native";
import { Select } from "@/components/form";
import { T } from "@/components/text";
import { Button, Stack, Toggle } from "@/components/ui";
import { speaker, useVoices } from "@/lib/voice";
import type { Part } from "@/lib/save";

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
          speaker.say(sample, me.voice_lang, voice || null);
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
        onPress={() => speaker.say(sample, me.voice_lang, me.tts_voice)}
      >
        Hear it
      </Button>
      <View>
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
      <T size="label" tone="muted">
        {VOICE_PRIVACY}
      </T>
    </Stack>
  );
}
