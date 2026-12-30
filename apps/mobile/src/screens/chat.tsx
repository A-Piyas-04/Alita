import { type AgentSlug, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ChevronLeft } from "@/components/icons";
import { useEffect } from "react";
import { View } from "react-native";
import { ChatView } from "@/components/chat/view";
import { Screen } from "@/components/page";
import { T } from "@/components/text";
import { IconButton } from "@/components/ui";
import { threadOf } from "@/lib/ask";
import { calls } from "@/lib/data";
import { talk } from "@/lib/talk";
import { chosen } from "@/lib/thread";

export function ChatScreen() {
  const params = useLocalSearchParams<{
    agent?: AgentSlug;
    conversation?: string;
    talk?: string;
  }>();
  const slug = params.agent ?? null;
  const asked = params.conversation;
  // A notification points at the conversation it is about.
  useEffect(() => {
    if (!asked) return;
    chosen.write({ ...chosen.read(), [threadOf(slug)]: asked });
    router.setParams({ conversation: undefined });
  }, [asked, slug]);
  // The assistant button and the notifications ask for a conversation out loud.
  const aloud = Boolean(params.talk);
  useEffect(() => {
    if (!aloud) return;
    router.setParams({ talk: undefined });
    void talk.start();
  }, [aloud]);
  const agents = useQuery({ queryKey: keys.agents, queryFn: calls.agents, enabled: Boolean(slug) });
  const name = slug ? (agents.data?.find((a) => a.slug === slug)?.name ?? "Agent") : "Chat";
  return (
    <Screen>
      <ChatView
        key={slug ?? "main"}
        agent={slug}
        header={(tools) => (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              minHeight: 60,
              paddingLeft: slug ? 6 : 20,
              paddingRight: 8,
            }}
          >
            {slug && (
              <IconButton
                icon={ChevronLeft}
                size={24}
                tone="text"
                label="Back to the main chat"
                onPress={() => router.setParams({ agent: undefined })}
              />
            )}
            <T
              display
              size="title"
              numberOfLines={1}
              accessibilityRole="header"
              style={{ flex: 1 }}
            >
              {name}
            </T>
            {tools}
          </View>
        )}
      />
    </Screen>
  );
}
