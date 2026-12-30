import {
  type AgentSlug,
  type Message,
  type Thinking,
  offlineError,
  relativeDay,
} from "@alita/api-client";
import { useEffect, useState } from "react";
import { FlatList, KeyboardAvoidingView, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { History, SquarePen } from "@/components/icons";
import { composer, focusWish } from "@/lib/ask";
import { useTz } from "@/lib/data";
import type { Waiting } from "@/lib/outbox";
import { EASE } from "@/lib/motion";
import { DOCK, motion } from "@/lib/theme";
import { useTalk } from "@/lib/talk";
import { type Thread, useThread } from "@/lib/thread";
import { useKeyboardOpen } from "../dock";
import { LiveCard } from "../live";
import { Sheet } from "../sheet";
import { Trouble } from "../show";
import { Engraved } from "../surface";
import { T } from "../text";
import { Button, IconButton, Loading, RowButton, Wrap } from "../ui";
import { Composer } from "./composer";
import { MessageRow, WaitingRow } from "./message";
import { ThinkingRow } from "./thinking";

const STARTERS = ["Here's what's on my plate today: ", "I couldn't finish ", "Help me decide "];

type Line =
  | { key: string; kind: "message"; message: Message; day: string | null; said?: string }
  | { key: string; kind: "waiting"; message: Waiting }
  | { key: string; kind: "thinking"; thinking: Thinking };

export function ChatView({
  agent,
  header,
}: {
  agent: AgentSlug | null;
  header: (tools: React.ReactNode) => React.ReactNode;
}) {
  const thread = useThread(agent);
  const { messages, waiting, history, thinking } = thread;
  const tz = useTz();
  const talking = useTalk().phase !== "off";
  const start = (text: string) => {
    composer.write({ ...composer.read(), [thread.thread]: text });
    focusWish.make();
  };
  const dayOf = (m: Message) => relativeDay(m.created_at, tz);
  const lines: Line[] = [
    ...messages.map((m, i): Line => ({
      key: m.client_message_id ?? m.id,
      kind: "message",
      message: m,
      day: i === 0 || dayOf(messages[i - 1]!) !== dayOf(m) ? dayOf(m) : null,
      said: messages.find((x) => x.id === m.reply_to)?.content,
    })),
    ...waiting.map((w): Line => ({ key: w.id, kind: "waiting", message: w })),
    ...(thinking ? [{ key: `answer-${thinking.id}`, kind: "thinking", thinking } as const] : []),
  ];
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <Engraved />
      {header(<ChatTools thread={thread} />)}
      <View style={{ flex: 1 }}>
        {thread.trouble && (
          <View style={{ paddingHorizontal: 20 }}>
            <Trouble
              error={thread.trouble.error ?? offlineError()}
              retry={() => void thread.trouble!.refetch()}
            />
          </View>
        )}
        {(thread.loading || !lines.length) && !thread.trouble ? (
          <View style={{ flex: 1, paddingHorizontal: 20, justifyContent: "center" }}>
            {thread.loading ? (
              <View style={{ flex: 1 }}>
                <Loading label="Loading the conversation" />
              </View>
            ) : (
              <Opening start={start} />
            )}
          </View>
        ) : (
          <FlatList
            inverted
            data={[...lines].reverse()}
            keyExtractor={(l) => l.key}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentContainerStyle={{ paddingHorizontal: 20, paddingVertical: 16, gap: 12 }}
            ListFooterComponent={
              history.hasNextPage ? (
                <Button
                  small
                  look="bare"
                  busy={history.isFetchingNextPage}
                  onPress={() => void history.fetchNextPage()}
                >
                  Show earlier messages
                </Button>
              ) : undefined
            }
            renderItem={({ item: l }) =>
              l.kind === "thinking" ? (
                <ThinkingRow thinking={l.thinking} />
              ) : l.kind === "waiting" ? (
                <WaitingRow message={l.message} go={thread.go} />
              ) : (
                <View style={{ gap: 12 }}>
                  {l.day && (
                    <T size="caption" tone="faint" style={{ textAlign: "center", paddingTop: 8 }}>
                      {l.day}
                    </T>
                  )}
                  <MessageRow
                    message={l.message}
                    said={l.said}
                    again={thread.again}
                    answer={(question, text) => thread.send(text, { answering: question })}
                  />
                </View>
              )
            }
          />
        )}
      </View>
      {talking ? (
        <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 12 }}>
          <LiveCard />
        </View>
      ) : (
        <Composer key={thread.thread} thread={thread} />
      )}
      <DockRoom />
    </KeyboardAvoidingView>
  );
}

/** The composer stands on the dock, or on the keyboard once that has pushed the dock away. */
function DockRoom() {
  const away = useKeyboardOpen();
  const full = DOCK + useSafeAreaInsets().bottom;
  const height = useSharedValue(full);
  useEffect(
    () => height.set(withTiming(away ? 0 : full, { duration: motion.fast, easing: EASE })),
    [height, away, full],
  );
  return <Animated.View style={useAnimatedStyle(() => ({ height: height.get() }))} />;
}

const Opening = ({ start }: { start: (text: string) => void }) => (
  <View style={{ gap: 8 }}>
    <T display size="title">
      Tell me what’s on your plate.
    </T>
    <T tone="muted">Say it the way it comes out. I’ll sort it into your day.</T>
    <Wrap style={{ paddingTop: 12 }}>
      {STARTERS.map((s) => (
        <Button key={s} small onPress={() => start(s)}>
          {`${s.trim().replace(/:$/, "")}…`}
        </Button>
      ))}
    </Wrap>
  </View>
);

function ChatTools({ thread }: { thread: Thread }) {
  const tz = useTz();
  const [open, setOpen] = useState(false);
  return (
    <View style={{ flexDirection: "row" }}>
      {thread.conversations.length > 0 && (
        <IconButton icon={History} label="Earlier conversations" onPress={() => setOpen(true)} />
      )}
      <IconButton
        icon={SquarePen}
        label="New conversation"
        onPress={() => {
          thread.choose(null);
          focusWish.make();
        }}
      />
      {open && (
        <Sheet title="Earlier conversations" onClose={() => setOpen(false)} fixed>
          <FlatList
            style={{ marginHorizontal: -4 }}
            data={thread.conversations}
            keyExtractor={(c) => c.id}
            renderItem={({ item: c }) => (
              <RowButton
                onPress={() => {
                  thread.choose(c.id);
                  setOpen(false);
                }}
              >
                <View style={{ flexDirection: "row", gap: 12, alignItems: "baseline" }}>
                  <T
                    numberOfLines={1}
                    weight={c.id === thread.conversation ? "600" : "500"}
                    style={{ flex: 1 }}
                  >
                    {c.title ?? "Conversation"}
                  </T>
                  <T size="caption" tone="faint" num>
                    {relativeDay(c.last_message_at ?? c.created_at, tz)}
                  </T>
                </View>
                {c.preview && (
                  <T size="label" tone="muted" numberOfLines={1}>
                    {c.preview}
                  </T>
                )}
              </RowButton>
            )}
          />
        </Sheet>
      )}
    </View>
  );
}
