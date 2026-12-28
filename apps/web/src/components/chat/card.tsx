"use client";

import { type Card, type CardAction, messageOf, sentence } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { calls } from "@/lib/data";
import { useDialog } from "../dialogs/context";
import { Lines } from "../lines";
import { useToast } from "../toast";
import { Button, cx } from "../ui";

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
    <li
      className={cx(
        "plate rounded-card px-4 py-3",
        asks && !over && "outline-2 outline-accent",
        order !== undefined && "dealt",
      )}
      style={{ "--i": order } as React.CSSProperties}
    >
      <p className={cx("font-medium", card.state === "undone" && "text-faint line-through")}>
        {card.title}
      </p>
      {card.detail && <p className="mt-0.5 text-label text-muted">{sentence(card.detail)}</p>}
      {card.lines.length > 0 && (
        <div className="mt-2">
          <Lines lines={card.lines} />
        </div>
      )}
      {over ? (
        <p className="mt-2 text-label text-faint">{STATE[card.state!]}</p>
      ) : (
        (card.actions.length > 0 || card.undo_activity_id) && (
          <div className="mt-2 -ml-3 flex flex-wrap items-center gap-1">
            {card.actions.slice(0, 2).map((a) => (
              <Button
                key={a.kind}
                small
                look="bare"
                className={a.kind === "review" ? "text-accent hover:text-accent" : "text-ink"}
                busy={act.isPending && act.variables?.kind === a.kind}
                onClick={() => act.mutate(a)}
              >
                {a.label}
              </Button>
            ))}
            {card.undo_activity_id && (
              <Button small look="bare" busy={undo.isPending} onClick={() => undo.mutate()}>
                Undo
              </Button>
            )}
          </div>
        )
      )}
    </li>
  );
}

function useCardAction(said?: string) {
  const open = useDialog();
  const router = useRouter();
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
          return router.push("/planner");
      }
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
}
