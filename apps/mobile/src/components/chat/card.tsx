import { CARD_STATE, type Card, type CardAction, messageOf, sentence } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useState } from "react";
import { Linking, View } from "react-native";
import Animated from "react-native-reanimated";
import { calls } from "@/lib/data";
import { dealt } from "@/lib/motion";
import { radius, useColors, useDepth } from "@/lib/theme";
import { useDialog } from "../dialogs/context";
import { Lines } from "../lines";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, More, Wrap } from "../ui";
import { HowDidItGo, QuestionBody } from "./question";

/** One line of what, one line of detail, and a way back. It shows what code did, not what was said. */
export function ResultCard({
  card,
  said,
  answer,
  order,
}: {
  card: Card;
  said?: string;
  /** Says it in this conversation, as the answer to that question. */
  answer: (question: string, text: string) => void;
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
  // Work can be looked at while it goes on and long after.
  const over = Boolean(card.state) && card.type !== "work";
  if (card.type === "team") return <Team card={card} />;
  const question = card.type === "question" && !over;
  const checkIn = card.type === "check_in" && !over;
  return (
    <Animated.View
      entering={dealing}
      style={[
        plate,
        { borderRadius: radius.card, paddingHorizontal: 16, paddingVertical: 12, gap: 4 },
        asks && !over && { boxShadow: `inset 0 0 0 1.5px ${c.accent}, ${plate.boxShadow}` },
      ]}
    >
      {question ? (
        <QuestionBody
          id={card.entity_id!}
          question={card.title}
          why={card.detail}
          options={card.actions.filter((a) => a.kind === "answer").map((a) => a.label)}
          onAnswer={(text) => answer(card.entity_id!, text)}
        />
      ) : (
        <T
          weight="500"
          tone={card.state === "undone" ? "faint" : "text"}
          struck={card.state === "undone"}
        >
          {card.title}
        </T>
      )}
      {card.detail && !question && (
        <T size="label" tone="muted" num>
          {sentence(card.detail)}
        </T>
      )}
      {card.lines.length > 0 && (
        <View style={{ paddingTop: 4 }}>
          <Lines lines={card.lines} />
        </View>
      )}
      {card.type === "work" && card.state && (
        <T size="label" tone="faint">
          {CARD_STATE[card.state]}
        </T>
      )}
      {over ? (
        <T size="label" tone="faint" style={{ paddingTop: 4 }}>
          {CARD_STATE[card.state!]}
          {card.answer ? `: ${card.answer}` : ""}
        </T>
      ) : checkIn ? (
        <HowDidItGo block={card.entity_id!} quietly />
      ) : question ? null : (
        (card.actions.length > 0 || card.undo_activity_id) && (
          <Wrap gap={4} style={{ marginLeft: asks ? 0 : -14, marginTop: 4 }}>
            {card.actions.map((a) => (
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

/** Who looked at this, and what each of them saw. For whoever wonders how she got there. */
const Team = ({ card }: { card: Card }) => (
  <More label={card.title}>
    <T size="label" tone="muted">
      {card.detail}
    </T>
    {card.lines.map((l) => (
      <View key={l.label}>
        <T size="label" weight="500">
          {l.label}
        </T>
        <T size="label" tone="muted" num>
          {l.after}
        </T>
      </View>
    ))}
  </More>
);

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
        case "edit_reminder":
          return open({ kind: "reminder", id });
        case "decide":
          return open({ kind: "life", type: "decisions", id });
        case "open_memory":
          return open({ kind: "memory", id });
        case "quick_add":
          return open({ kind: "task", draft: { title: (a.target ?? said ?? "").slice(0, 300) } });
        case "fulfil":
          await calls.updateCommitment(id!, { status: "fulfilled" });
          toast({ text: "Good. That promise is closed." });
          return void client.invalidateQueries();
        case "open_file":
          return open({ kind: "file", id: id! });
        case "open_work":
          return open({ kind: "work", id: id! });
        case "open_link":
          return void (await Linking.openURL(a.target!));
        case "open_planner":
          return router.navigate("/planner");
        case "open_week":
          return router.navigate("/life?tab=week");
        case "open_settings":
          return router.navigate("/settings");
      }
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
}
