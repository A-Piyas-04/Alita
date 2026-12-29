import { LANGUAGES, MESSAGE_CHARS, inParts, withSpoken } from "@alita/api-client";
import * as Haptics from "expo-haptics";
import { ArrowUp, Check, Sparkles } from "@/components/icons";
import { type ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Linking, StyleSheet, TextInput, View } from "react-native";
import { router } from "expo-router";
import { composer, focusWish, voiceWish } from "@/lib/ask";
import { useLife, useMe } from "@/lib/data";
import { NO_LANGUAGE, NO_MICROPHONE, fetchLanguage } from "@/lib/ear";
import { useOnline } from "@/lib/online";
import { FONTS, TOUCH, radius, type, useColors, useDepth } from "@/lib/theme";
import type { Thread } from "@/lib/thread";
import { type Listening, speaker, useListening, useSpeaking, voiceDraft } from "@/lib/voice";
import { OrbitButton, type OrbitState } from "../orbit";
import { Sheet } from "../sheet";
import { useUsage } from "../status";
import { T } from "../text";
import { Alert, Button, IconButton, Wrap } from "../ui";

/** More than this and the recogniser stops caring. */
const MOST_NAMES = 100;

function useNames() {
  const life = useLife().data;
  return useMemo(
    () =>
      life
        ? [
            ...life.people.filter((p) => !p.archived_at).map((p) => p.name),
            ...life.projects.filter((p) => p.status === "active").map((p) => p.title),
          ].slice(0, MOST_NAMES)
        : [],
    [life],
  );
}

export function Composer({ thread }: { thread: Thread }) {
  const c = useColors();
  const { well, lit } = useDepth();
  const [here, setHere] = useState(false);
  const me = useMe().data;
  const online = useOnline();
  const speaking = useSpeaking();
  const usage = useUsage().data;
  const names = useNames();
  const box = useRef<ComponentRef<typeof TextInput>>(null);
  const text = composer.useValue()[thread.thread] ?? "";
  const [spoken, setSpoken] = useState(false);
  const [harder, setHarder] = useState(false);
  const key = thread.thread;
  const setText = useCallback(
    (value: string) => composer.write({ ...composer.read(), [key]: value }),
    [key],
  );
  useEffect(() => focusWish.onMade(() => box.current?.focus()), []);

  const submit = (value: string, voice: boolean) => {
    const clean = value.trim();
    if (!clean) return;
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    for (const part of inParts(clean)) thread.send(part, { voice, harder });
    setText("");
    setSpoken(false);
    setHarder(false);
  };
  const lang = me?.voice_lang ?? "en-US";
  // The recogniser holds on to this for a whole recording, so it always finds the latest one here.
  const heard = useRef<(said: string) => void>(() => undefined);
  useEffect(() => {
    heard.current = (said) => {
      const all = withSpoken(composer.read()[key], said);
      if (me?.voice_send_immediately) return submit(all, true);
      setText(all);
      setSpoken(true);
    };
  });
  const onText = useCallback((said: string) => heard.current(said), []);
  const listening = useListening(lang, names, onText);
  const { start } = listening;
  useEffect(() => voiceWish.onMade(() => void start()), [start]);

  const asleep = usage?.status.state === "out_of_quota" || usage?.status.state === "unavailable";
  const state: OrbitState = listening.active
    ? "listening"
    : thread.thinking
      ? "thinking"
      : speaking
        ? "speaking"
        : !online || asleep
          ? "off"
          : "idle";
  const smart = usage?.models.find((m) => m.role === "smart");
  const canThinkHarder = Boolean(smart?.available) && usage?.status.state === "ready";
  const parts = inParts(text).length;
  const kept = voiceDraft.useValue();

  return (
    <View style={styles.around}>
      {listening.problem && (
        <Wrap style={{ alignItems: "center", paddingBottom: 8 }}>
          <Alert>{listening.problem}</Alert>
          {listening.problem === NO_MICROPHONE && (
            <Button small onPress={() => void Linking.openSettings()}>
              Open settings
            </Button>
          )}
          {listening.problem === NO_LANGUAGE && <NoLanguage lang={lang} />}
        </Wrap>
      )}
      {!listening.active && kept && (
        <Wrap style={{ alignItems: "center", paddingBottom: 8 }}>
          <T size="label" tone="muted" style={{ flexGrow: 1, flexShrink: 1 }}>
            You said “{kept.text.slice(-120)}” and didn’t send it.
          </T>
          <Button
            small
            onPress={() => {
              voiceDraft.write(null);
              heard.current(kept.text);
            }}
          >
            Bring it back
          </Button>
          <Button small look="bare" onPress={() => voiceDraft.write(null)}>
            Delete it
          </Button>
        </Wrap>
      )}
      <View style={[styles.box, here ? lit : well]}>
        <OrbitButton
          label={state === "off" ? "Talk to ALITA. She'll answer later" : "Talk to ALITA"}
          state={state}
          size={48}
          onPress={() => void start()}
        />
        <TextInput
          ref={box}
          accessibilityLabel="Message to ALITA"
          multiline
          value={text}
          maxFontSizeMultiplier={2}
          placeholder="Tell me what's on your plate"
          placeholderTextColor={c.textFaint}
          selectionColor={c.accent}
          cursorColor={c.text}
          onChangeText={(v) => {
            speaker.stop();
            setText(v);
          }}
          onFocus={() => setHere(true)}
          onBlur={() => setHere(false)}
          style={[styles.input, { color: c.text }]}
        />
        <IconButton
          icon={ArrowUp}
          label="Send"
          disabled={!text.trim()}
          filled={Boolean(text.trim())}
          tone={text.trim() ? "bg" : "muted"}
          onPress={() => submit(text, spoken)}
        />
      </View>
      {Boolean(text.trim()) && (canThinkHarder || parts > 1) && (
        <Wrap style={{ alignItems: "center", paddingTop: 6 }}>
          {canThinkHarder && (
            <Button
              small
              look={harder ? "quiet" : "bare"}
              icon={harder ? Check : Sparkles}
              on={harder}
              onPress={() => setHarder(!harder)}
            >
              Think harder
            </Button>
          )}
          {harder && (
            <T size="caption" tone="muted">
              Slower, up to a minute
            </T>
          )}
          {parts > 1 && (
            <T size="caption" tone="muted" num style={{ marginLeft: "auto" }}>
              Longer than {MESSAGE_CHARS.toLocaleString()} characters, so it goes in {parts} parts
            </T>
          )}
        </Wrap>
      )}
      {listening.active && <ListeningSheet listening={listening} lang={lang} />}
    </View>
  );
}

/** Two ways out: get the language, or speak another one. */
function NoLanguage({ lang }: { lang: string }) {
  const [stuck, setStuck] = useState(false);
  return (
    <>
      {!stuck && (
        <Button small onPress={() => void fetchLanguage(lang).then((ok) => setStuck(!ok))}>
          Get the language
        </Button>
      )}
      <Button
        small
        look="bare"
        onPress={() => router.push({ pathname: "/settings", params: { tab: "voice" } })}
      >
        Use another one
      </Button>
    </>
  );
}

/** The live transcript, large, with one obvious way to finish. */
export function ListeningSheet({
  listening: l,
  lang,
}: {
  listening: Pick<Listening, "text" | "level" | "quiet"> & {
    stop: (keep?: boolean) => Promise<void>;
  };
  lang: string;
}) {
  const language = LANGUAGES.find((x) => x.code === lang)?.label ?? lang;
  return (
    <Sheet title="I'm listening" onClose={() => void l.stop(false)}>
      <T
        accessibilityLiveRegion="polite"
        tone={l.text ? "text" : "faint"}
        style={{ fontSize: 24, lineHeight: 36, minHeight: 160 }}
      >
        {l.text || "Say whatever's on your mind."}
      </T>
      <View style={{ alignItems: "center", gap: 16, paddingTop: 16 }}>
        <OrbitButton
          label="Done"
          state="listening"
          level={l.level}
          size={132}
          dial={168}
          onPress={() => void l.stop(true)}
        />
        <T size="label" tone="muted" style={{ textAlign: "center" }}>
          {l.quiet && l.text ? "Finished? Tap Done, or keep talking." : `Listening in ${language}`}
        </T>
        <Wrap>
          <Button look="primary" onPress={() => void l.stop(true)}>
            Done
          </Button>
          <Button onPress={() => void l.stop(false)}>Cancel</Button>
        </Wrap>
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  around: { paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12 },
  box: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 4,
    borderRadius: radius.sheet,
    padding: 5,
  },
  input: {
    flex: 1,
    minHeight: TOUCH,
    maxHeight: 200,
    paddingHorizontal: 6,
    paddingVertical: 12,
    fontFamily: FONTS["400"],
    fontSize: type.body[0],
    textAlignVertical: "center",
  },
});
