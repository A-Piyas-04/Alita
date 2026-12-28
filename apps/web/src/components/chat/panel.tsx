"use client";

import { History, Maximize2, PanelRightClose, SquarePen } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { focusComposer, panel } from "@/lib/ask";
import { useTz } from "@/lib/data";
import { useLeaving } from "@/lib/motion";
import { type AgentSlug, relativeDay } from "@alita/api-client";
import { Dialog, IconButton } from "../ui";
import type { Thread } from "./thread";
import { ChatView } from "./view";

export function ChatTools({ thread }: { thread: Thread }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {thread.conversations.length > 0 && (
        <IconButton label="Earlier conversations" onClick={() => setOpen(true)}>
          <History size={18} aria-hidden />
        </IconButton>
      )}
      <IconButton
        label="New conversation"
        onClick={() => {
          thread.choose(null);
          focusComposer();
        }}
      >
        <SquarePen size={18} aria-hidden />
      </IconButton>
      {open && <Earlier thread={thread} onClose={() => setOpen(false)} />}
    </>
  );
}

function Earlier({ thread, onClose }: { thread: Thread; onClose: () => void }) {
  const tz = useTz();
  return (
    <Dialog title="Earlier conversations" onClose={onClose}>
      <ul className="-mx-3">
        {thread.conversations.map((c) => (
          <li key={c.id}>
            <button
              type="button"
              aria-current={c.id === thread.conversation || undefined}
              onClick={() => {
                thread.choose(c.id);
                onClose();
              }}
              className="block min-h-14 w-full rounded-control px-3 py-2 text-left hover:bg-raised aria-current:bg-raised"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="truncate font-medium">{c.title ?? "Conversation"}</span>
                <span className="shrink-0 text-caption text-faint">
                  {relativeDay(c.last_message_at ?? c.created_at, tz)}
                </span>
              </span>
              <span className="block truncate text-label text-muted">{c.preview}</span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

/** ALITA beside whatever is open. */
export function ChatPanel() {
  const agent: AgentSlug | null = null;
  const ref = useRef<HTMLElement>(null);
  useLeaving(ref, "panel-out");
  return (
    <aside
      ref={ref}
      aria-label="Chat with ALITA"
      className="panel plate sticky top-0 hidden h-dvh w-[380px] lg:block"
    >
      <ChatView
        agent={agent}
        header={(thread) => (
          <div className="flex items-center justify-between gap-2 py-2.5 pr-2 pl-5">
            <h2 className="text-label font-semibold">Chat</h2>
            <div className="flex">
              <ChatTools thread={thread} />
              <Link
                href="/chat"
                aria-label="Open the full chat"
                title="Open the full chat"
                className="inline-flex size-10 items-center justify-center rounded-control text-muted hover:bg-raised hover:text-ink"
              >
                <Maximize2 size={18} aria-hidden />
              </Link>
              <IconButton label="Hide the chat" onClick={() => panel.write(false)}>
                <PanelRightClose size={18} aria-hidden />
              </IconButton>
            </div>
          </div>
        )}
      />
    </aside>
  );
}
