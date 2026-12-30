import { type Message, aloud, clock, messageOf } from "@alita/api-client";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";
import { useMe, useTz } from "@/lib/data";
import { SAID } from "@/lib/motion";
import { type Waiting, forget } from "@/lib/outbox";
import { radius, useDepth } from "@/lib/theme";
import { speaker, useSpeaking } from "@/lib/voice";
import { useDialog } from "../dialogs/context";
import { Sheet } from "../sheet";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, RowButton, Wrap } from "../ui";
import { FileKeys } from "./attach";
import { ResultCard } from "./card";

function Bubble({ children, faded }: { children: string; faded?: boolean }) {
  const { plate } = useDepth();
  return (
    <View
      style={[
        plate,
        {
          alignSelf: "flex-end",
          maxWidth: "85%",
          borderRadius: radius.card,
          borderBottomRightRadius: 6,
          paddingHorizontal: 16,
          paddingVertical: 10,
          opacity: faded ? 0.6 : 1,
        },
      ]}
    >
      <T>{children}</T>
    </View>
  );
}

/** Older than this, and it was already here when you came. */
const JUST_NOW = 8_000;

export function MessageRow({
  message: m,
  said,
  again,
  answer,
}: {
  message: Message;
  /** What the user had said, for cards that offer to save it by hand. */
  said?: string;
  again: (m: Message) => Promise<void>;
  answer: (question: string, text: string) => void;
}) {
  const tz = useTz();
  const mine = m.role === "user";
  const [tools, setTools] = useState(false);
  const [fresh] = useState(() => Date.now() - Date.parse(m.created_at) < JUST_NOW);
  const show = () => {
    void Haptics.selectionAsync();
    setTools(true);
  };
  return (
    <Animated.View entering={fresh && !mine ? SAID.hers : undefined} style={{ gap: 4 }}>
      <Pressable
        onLongPress={show}
        accessibilityLabel={`${mine ? "You said" : "ALITA said"}: ${m.content}`}
        accessibilityActions={[{ name: "tools", label: "Copy and more" }]}
        onAccessibilityAction={() => setTools(true)}
      >
        {mine ? <Bubble>{m.content}</Bubble> : <T style={{ maxWidth: "94%" }}>{m.content}</T>}
      </Pressable>
      <FileKeys files={m.files} />
      {m.cards.length > 0 && (
        <View style={{ gap: 12, paddingTop: 8 }} accessibilityLabel="What changed">
          {m.cards.map((c, i) => (
            <ResultCard
              key={i}
              card={c}
              said={said}
              answer={answer}
              order={fresh ? i : undefined}
            />
          ))}
        </View>
      )}
      <Wrap style={{ alignItems: "center", justifyContent: mine ? "flex-end" : "flex-start" }}>
        <T size="caption" tone="faint" num>
          {clock(m.created_at, tz)}
          {mine && m.status === "queued" ? ", saved for later" : ""}
        </T>
        {mine && m.status === "failed" && <Failed message={m} again={again} />}
      </Wrap>
      {tools && <Tools message={m} onClose={() => setTools(false)} />}
    </Animated.View>
  );
}

function Failed({ message, again }: { message: Message; again: (m: Message) => Promise<void> }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    try {
      await again(message);
    } catch (error) {
      toast({ text: messageOf(error), bad: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <T size="caption" tone="danger">
        I couldn’t answer this.
      </T>
      <Button small look="bare" busy={busy} onPress={() => void retry()}>
        Try again
      </Button>
    </>
  );
}

function Tools({ message: m, onClose }: { message: Message; onClose: () => void }) {
  const toast = useToast();
  const open = useDialog();
  const me = useMe().data;
  const speaking = useSpeaking();
  const row = (label: string, run: () => void) => (
    <RowButton
      onPress={() => {
        onClose();
        run();
      }}
    >
      <T>{label}</T>
    </RowButton>
  );
  return (
    <Sheet title="This message" onClose={onClose}>
      {row("Copy", () => {
        void Clipboard.setStringAsync(m.content).then(() => toast({ text: "Copied." }));
      })}
      {m.role === "alita" &&
        row(speaking ? "Stop reading" : "Read aloud", () =>
          speaking
            ? speaker.stop()
            : void speaker.say(aloud(m), me?.voice_lang ?? "en-US", me?.tts_voice),
        )}
      {m.role === "user" &&
        row("Remember this", () =>
          open({ kind: "memory", draft: { content: m.content.slice(0, 2000) } }),
        )}
    </Sheet>
  );
}

export function WaitingRow({
  message: w,
  go,
}: {
  message: Waiting;
  go: (w: Waiting) => Promise<unknown>;
}) {
  return (
    <Animated.View entering={SAID.mine} style={{ gap: 4 }}>
      <Bubble faded={w.state !== "refused"}>{w.text}</Bubble>
      <FileKeys files={w.files ?? []} loose />
      {w.state !== "sending" && (
        <Wrap gap={4} style={{ alignItems: "center", justifyContent: "flex-end" }}>
          <T size="caption" tone={w.state === "refused" ? "danger" : "muted"}>
            {w.state === "refused" ? w.problem : "Saved here. I'll send it when I can."}
          </T>
          <Button small look="bare" onPress={() => void go(w)}>
            Send now
          </Button>
          <Button small look="bare" onPress={() => forget(w.id)}>
            Delete
          </Button>
        </Wrap>
      )}
    </Animated.View>
  );
}
