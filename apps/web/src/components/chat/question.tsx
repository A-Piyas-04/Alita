"use client";

import { type CheckIn, HOW_IT_WENT, clock, keys, messageOf } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { calls, useAction, useRefresh, useTz } from "@/lib/data";
import { useToast } from "../toast";
import { Button } from "../ui";

/** Something she'd like to know. One tap answers it, and so does anything typed below. */
export function QuestionBody({
  id,
  question,
  why,
  options,
  onAnswer,
}: {
  id: string;
  question: string;
  why?: string | null;
  options: readonly string[];
  onAnswer: (text: string) => void;
}) {
  const skip = useAction(() => calls.skipQuestion(id), {
    refresh: ["today", "messages"],
    say: "Fine. I won't ask that again soon.",
  });
  return (
    <>
      <p className="font-medium">{question}</p>
      {why && <p className="mt-0.5 text-label text-muted">{why}</p>}
      <div className="mt-3 flex flex-wrap items-center gap-2.5 pb-1">
        {options.map((o) => (
          <Button key={o} small className="h-auto py-1.5 text-left" onClick={() => onAnswer(o)}>
            {o}
          </Button>
        ))}
        <Button small look="bare" busy={skip.isPending} onClick={() => skip.mutate()}>
          Skip
        </Button>
      </div>
    </>
  );
}

/** Three honest answers to "how did it go?". She says in the chat what she did with it. */
export function HowDidItGo({ block, quietly }: { block: string; quietly?: boolean }) {
  const toast = useToast();
  const refresh = useRefresh();
  const client = useQueryClient();
  const tell = useMutation({
    mutationFn: (how: (typeof HOW_IT_WENT)[number]["value"]) => calls.checkIn(block, how),
    onSuccess: (message) => {
      void refresh("tasks", "planner", "today", "commitments", "activity", "conversations");
      void client.invalidateQueries({ queryKey: keys.messages });
      if (!quietly) toast({ text: message.content, go: { label: "Open", href: "/chat" } });
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  return (
    <div className="mt-2.5 flex flex-wrap gap-2.5 pb-1">
      {HOW_IT_WENT.map(({ value, label }) => (
        <Button
          key={value}
          small
          disabled={tell.isPending}
          busy={tell.isPending && tell.variables === value}
          onClick={() => tell.mutate(value)}
        >
          {label}
        </Button>
      ))}
    </div>
  );
}

export function CheckInRow({ item }: { item: CheckIn }) {
  const tz = useTz();
  return (
    <li className="py-4">
      <p className="font-medium">{item.title}</p>
      <p className="num text-label text-muted">
        <time dateTime={item.starts_at}>{clock(item.starts_at, tz)}</time> to{" "}
        <time dateTime={item.ends_at}>{clock(item.ends_at, tz)}</time>
      </p>
      <HowDidItGo block={item.block_id} />
    </li>
  );
}
