"use client";

import { type AgentSlug, keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { ChatTools } from "@/components/chat/panel";
import { chosen } from "@/components/chat/thread";
import { ChatView } from "@/components/chat/view";
import { Room } from "@/components/shell";
import { threadOf } from "@/lib/ask";
import { calls } from "@/lib/data";

export function ChatScreen() {
  const params = useSearchParams();
  const router = useRouter();
  const slug = params.get("agent");
  const asked = params.get("conversation");
  // A notification points at the conversation it is about.
  useEffect(() => {
    if (!asked) return;
    chosen.write({ ...chosen.read(), [threadOf(slug as AgentSlug | null)]: asked });
    router.replace(slug ? `/chat?agent=${slug}` : "/chat");
  }, [asked, slug, router]);
  const agents = useQuery({ queryKey: keys.agents, queryFn: calls.agents, enabled: Boolean(slug) });
  const agent = agents.data?.find((a) => a.slug === slug);
  return (
    <Room className="mx-auto min-h-0 w-full max-w-3xl flex-1">
      <ChatView
        key={slug ?? "main"}
        agent={(slug as AgentSlug | null) ?? null}
        big
        header={(thread) => (
          <div className="flex min-h-16 items-center gap-2 pr-3 pl-5">
            {slug && (
              <Link
                href={`/agents/${slug}`}
                aria-label="Back to the agent"
                className="-ml-3 inline-flex size-12 items-center justify-center rounded-control text-muted hover:bg-raised hover:text-ink"
              >
                <ChevronLeft size={20} aria-hidden />
              </Link>
            )}
            <h1 className="mr-auto truncate font-display text-title font-semibold">
              {slug ? (agent?.name ?? "Agent") : "Chat"}
            </h1>
            <ChatTools thread={thread} />
          </div>
        )}
      />
    </Room>
  );
}
