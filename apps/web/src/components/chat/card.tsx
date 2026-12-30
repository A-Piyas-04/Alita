"use client";

import { CARD_STATE, type Card, type CardAction, messageOf, sentence } from "@alita/api-client";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { calls } from "@/lib/data";
import { useDialog } from "../dialogs/context";
import { More } from "../form";
import { Lines } from "../lines";
import { useToast } from "../toast";
import { Button, cx } from "../ui";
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
  if (card.type === "question" && !over)
    return (
      <Laid order={order}>
        <QuestionBody
          id={card.entity_id!}
          question={card.title}
          why={card.detail}
          options={card.actions.filter((a) => a.kind === "answer").map((a) => a.label)}
          onAnswer={(text) => answer(card.entity_id!, text)}
        />
      </Laid>
    );
  if (card.type === "check_in" && !over)
    return (
      <Laid order={order}>
        <p className="font-medium">{card.title}</p>
        {card.detail && <p className="num mt-0.5 text-label text-muted">{sentence(card.detail)}</p>}
        <HowDidItGo block={card.entity_id!} quietly />
      </Laid>
    );
  return (
    <Laid order={order} asks={asks && !over}>
      <p className={cx("font-medium", card.state === "undone" && "text-faint line-through")}>
        {card.title}
      </p>
      {card.detail && <p className="mt-0.5 text-label text-muted">{sentence(card.detail)}</p>}
      {card.lines.length > 0 && (
        <div className="mt-2">
          <Lines lines={card.lines} />
        </div>
      )}
      {card.type === "work" && card.state && (
        <p className="mt-0.5 text-label text-faint">{CARD_STATE[card.state]}</p>
      )}
      {over ? (
        <p className="mt-2 text-label text-faint">
          {CARD_STATE[card.state!]}
          {card.answer && `: ${card.answer}`}
        </p>
      ) : (
        (card.actions.length > 0 || card.undo_activity_id) && (
          <div className="mt-2 -ml-3 flex flex-wrap items-center gap-1">
            {card.actions.map((a) => (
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
    </Laid>
  );
}

/** One card on the table, or one that is being dealt. */
function Laid({
  order,
  asks,
  children,
}: {
  order?: number;
  asks?: boolean;
  children: React.ReactNode;
}) {
  return (
    <li
      className={cx(
        "plate rounded-card px-4 py-3",
        asks && "outline-2 outline-accent",
        order !== undefined && "dealt",
      )}
      style={{ "--i": order } as React.CSSProperties}
    >
      {children}
    </li>
  );
}

/** Who looked at this, and what each of them saw. For whoever wonders how she got there. */
function Team({ card }: { card: Card }) {
  return (
    <li>
      <More label={card.title}>
        <p className="text-label text-muted">{card.detail}</p>
        <dl className="grooves -mt-1">
          {card.lines.map((l) => (
            <div key={l.label} className="grid gap-x-4 py-2.5 text-label sm:grid-cols-[7rem_1fr]">
              <dt className="font-medium">{l.label}</dt>
              <dd className="text-muted">{l.after}</dd>
            </div>
          ))}
        </dl>
      </More>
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
          return void window.open(a.target!, "_blank", "noopener,noreferrer");
        case "open_planner":
          return router.push("/planner");
        case "open_week":
          return router.push("/life?tab=week");
        case "open_settings":
          return router.push("/settings");
      }
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
}
