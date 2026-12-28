import { type Card, type CardAction, messageOf, sentence } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
import { calls } from "@/lib/data";
import { dealt } from "@/lib/motion";
import { radius, useColors, useDepth } from "@/lib/theme";
import { useDialog } from "../dialogs/context";
import { Lines } from "../lines";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, Wrap } from "../ui";

const STATE: Record<NonNullable<Card["state"]>, string> = {
  undone: "Undone",
  approved: "You said yes",
  rejected: "You said no",
  expired: "Out of date",
};

/** One line of what, one line of detail, and a way back. It shows what code did, not what was said. */
export function ResultCard({
  card,
  said,
  order,
}: {
  card: Card;
  said?: string;
  /** Its place in a hand that is being dealt. None means it was already on the table. */
  order?: number;
}) {
  const c = useColors();
  const { plate } = useDepth();
  const [dealing] = useState(() => (order === undefined ? undefined : dealt(order)));
  const client = useQueryClient();
  const toast = useToast();
  const act = useCardAction(said);
  const undo = useMutation({
    mutationFn: () => calls.undo(card.undo_activity_id!),
    onSuccess: () => client.invalidateQueries(),
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
  const asks = card.actions.some((a) => a.kind === "review");
  const over = Boolean(card.state);
  return (
    <Animated.View
      entering={dealing}
      style={[
        plate,
        { borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
        asks && !over && { boxShadow: `inset 0 0 0 1.5px ${c.accent}, ${plate.boxShadow}` },
      ]}
    >
      <T
        weight="500"
        tone={card.state === "undone" ? "faint" : "text"}
        struck={card.state === "undone"}
      >
        {card.title}
      </T>
      {card.detail && (
        <T size="label" tone="muted" num>
          {sentence(card.detail)}
        </T>
      )}
      {card.lines.length > 0 && (
        <View style={{ paddingTop: 4 }}>
          <Lines lines={card.lines} />
        </View>
      )}
      {over ? (
        <T size="label" tone="faint" style={{ paddingTop: 4 }}>
          {STATE[card.state!]}
        </T>
      ) : (
        (card.actions.length > 0 || card.undo_activity_id) && (
          <Wrap gap={4} style={{ marginLeft: asks ? 0 : -14, marginTop: 4 }}>
            {card.actions.slice(0, 2).map((a) => (
              <Button
                key={a.kind}
                small
                look={a.kind === "review" ? "review" : "bare"}
                busy={act.isPending && act.variables?.kind === a.kind}
                onPress={() => act.mutate(a)}
              >
                {a.label}
              </Button>
            ))}
            {card.undo_activity_id && (
              <Button small look="bare" busy={undo.isPending} onPress={() => undo.mutate()}>
                Undo
              </Button>
            )}
          </Wrap>
        )
      )}
    </Animated.View>
  );
}

function useCardAction(said?: string) {
  const open = useDialog();
  const toast = useToast();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (a: CardAction) => {
      const id = a.target ?? undefined;
      switch (a.kind) {
        case "review":
          return open({ kind: "approval", id: id! });
        case "reject":
          await calls.reject(id!);
          return void client.invalidateQueries();
        case "edit_task":
          return open({ kind: "task", id });
        case "edit_event":
          return open({ kind: "event", id });
        case "decide":
          return open({ kind: "life", type: "decisions", id });
        case "open_memory":
          return open({ kind: "memory", id });
        case "quick_add":
          return open({ kind: "task", draft: { title: said?.slice(0, 300) ?? "" } });
        case "fulfil":
          await calls.updateCommitment(id!, { status: "fulfilled" });
          toast({ text: "Good. That promise is closed." });
          return void client.invalidateQueries();
        case "open_planner":
          return router.navigate("/planner");
      }
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
}
