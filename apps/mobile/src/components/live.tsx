import {
  DEVICE_PRIVACY,
  LIVE_PRIVACY,
  VOICE_MODES,
  type VoicePhase,
  type VoiceState,
  voiceWords,
} from "@alita/api-client";
import { usePathname } from "expo-router";
import { ScrollView, StyleSheet, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useVoiceHands } from "@/lib/hands";
import { APPEARS } from "@/lib/motion";
import { talk, useLevel, useTalk } from "@/lib/talk";
import { useWake } from "@/lib/wake";
import { DOCK, radius, useDepth } from "@/lib/theme";
import { Check, Mic, MicOff, PhoneOff, VolumeX } from "./icons";
import { TABS } from "./dock";
import { Orbit, type OrbitState } from "./orbit";
import { T } from "./text";
import { Button, IconButton, Tabs } from "./ui";

const ORBIT: Record<VoicePhase, OrbitState> = {
  off: "idle",
  connecting: "reconnecting",
  listening: "listening",
  understanding: "thinking",
  working: "working",
  speaking: "speaking",
  permission: "permission",
  reconnecting: "reconnecting",
  muted: "muted",
};
const Light = ({ phase, size }: { phase: VoicePhase; size: number }) => (
  <Orbit state={ORBIT[phase]} level={useLevel()} size={size} />
);

function Controls({ voice }: { voice: VoiceState }) {
  const muted = voice.phase === "muted";
  return (
    <View style={{ flexDirection: "row" }}>
      {voice.phase === "speaking" && (
        <IconButton icon={VolumeX} label="Stop talking" onPress={talk.hush} />
      )}
      <IconButton
        icon={muted ? MicOff : Mic}
        label={muted ? "Turn the microphone on" : "Mute the microphone"}
        onPress={() => talk.mute(!muted)}
      />
      <IconButton icon={PhoneOff} label="End the conversation" tone="danger" onPress={talk.stop} />
    </View>
  );
}

/** A conversation that is going on: how it stands, the words as they come, and the way out. */
export function LiveCard() {
  const voice = useTalk();
  const { float } = useDepth();
  const { title, text, whose } = voiceWords(voice);
  return (
    <Animated.View
      entering={APPEARS}
      accessibilityLabel="Talking with ALITA"
      style={[float, styles.card]}
    >
      <View style={styles.row}>
        <Light phase={voice.phase} size={56} />
        <T weight="500" accessibilityLiveRegion="polite" style={{ flex: 1 }}>
          {title}
        </T>
        <Controls voice={voice} />
      </View>
      <ScrollView style={{ maxHeight: 120 }}>
        <T
          tone={whose === "you" ? "text" : "muted"}
          accessibilityLabel={`${whose === "you" ? "You" : "ALITA"}: ${text}`}
          style={{ minHeight: 24 }}
        >
          {text}
        </T>
      </ScrollView>
      <Tabs label="How we talk" value={voice.mode} onChange={talk.setMode} options={VOICE_MODES} />
      {voice.mode === "dump" && (
        <Button small look="primary" icon={Check} onPress={() => void talk.finishDump()}>
          That’s it
        </Button>
      )}
      <T size="caption" tone="faint">
        {voice.engine === "device" ? DEVICE_PRIVACY : LIVE_PRIVACY}
      </T>
    </Animated.View>
  );
}

const ON_DOCK = TABS.map((t) => `/${t.name}`);
/** The same conversation, small, on every screen but the chat. */
function LiveStrip() {
  const voice = useTalk();
  const path = usePathname();
  const { bottom } = useSafeAreaInsets();
  const { float } = useDepth();
  if (voice.phase === "off" || path === "/chat") return null;
  return (
    <View
      pointerEvents="box-none"
      style={[styles.place, { bottom: bottom + (ON_DOCK.includes(path) ? DOCK : 12) }]}
    >
      <Animated.View entering={APPEARS} style={[float, styles.row, styles.strip]}>
        <Light phase={voice.phase} size={36} />
        <T size="label" numberOfLines={1} style={{ flex: 1 }}>
          {voiceWords(voice).title}
        </T>
        <Controls voice={voice} />
      </Animated.View>
    </View>
  );
}

/** Keeps a conversation going from screen to screen. */
export function Talking() {
  useVoiceHands();
  useWake();
  return <LiveStrip />;
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.sheet, padding: 14, gap: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  place: { position: "absolute", left: 12, right: 12 },
  strip: { borderRadius: radius.sheet, paddingLeft: 12 },
});
