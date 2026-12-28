import {
  type CheckIn,
  HOW_IT_WENT,
  type HowItWent,
  clock,
  keys,
  messageOf,
} from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { calls, useAction, useRefresh, useTz } from "@/lib/data";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, Item, Wrap } from "../ui";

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
      <T weight="500">{question}</T>
      {why && (
        <T size="label" tone="muted">
          {why}
        </T>
      )}
      <Wrap gap={10} style={{ marginTop: 10, marginBottom: 4 }}>
        {options.map((o) => (
          <Button key={o} small onPress={() => onAnswer(o)}>
            {o}
          </Button>
        ))}
        <Button small look="bare" busy={skip.isPending} onPress={() => skip.mutate()}>
          Skip
        </Button>
      </Wrap>
    </>
  );
}

/** Three honest answers to "how did it go?". She says in the chat what she did with it. */
export function HowDidItGo({ block, quietly }: { block: string; quietly?: boolean }) {
  const toast = useToast();
  const refresh = useRefresh();
  const client = useQueryClient();
  const tell = useMutation({
    mutationFn: (how: HowItWent) => calls.checkIn(block, how),
    onSuccess: (message) => {
      void refresh("tasks", "planner", "today", "commitments", "activity", "conversations");
      void client.invalidateQueries({ queryKey: keys.messages });
      if (!quietly) toast({ text: message.content });
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  return (
    <Wrap gap={10} style={{ marginTop: 10, marginBottom: 4 }}>
      {HOW_IT_WENT.map(({ value, label }) => (
        <Button
          key={value}
          small
          disabled={tell.isPending}
          busy={tell.isPending && tell.variables === value}
          onPress={() => tell.mutate(value)}
        >
          {label}
        </Button>
      ))}
    </Wrap>
  );
}

export function CheckInRow({ item }: { item: CheckIn }) {
  const tz = useTz();
  return (
    <Item style={{ paddingVertical: 16 }}>
      <T weight="500">{item.title}</T>
      <T size="label" tone="muted" num>
        {clock(item.starts_at, tz)} to {clock(item.ends_at, tz)}
      </T>
      <HowDidItGo block={item.block_id} />
    </Item>
  );
}
