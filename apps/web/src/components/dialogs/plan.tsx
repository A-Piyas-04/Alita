"use client";

import {
  type PlanChange,
  type PlanOption,
  type Proposal,
  type Unplaced,
  clock,
  midSentence,
  when,
} from "@alita/api-client";
import { ArrowRight } from "lucide-react";
import { useRecover, useAsk } from "@/lib/ask";
import { PLAN, calls, useAction, useTz } from "@/lib/data";
import { Actions } from "../form";
import { useToast } from "../toast";
import { Button, Dialog } from "../ui";
import { useDialog } from "./context";

/** Before and after, side by side. Nothing changes until Apply. */
export function PlanDialog({
  proposal,
  message,
  approval,
  onClose,
}: {
  proposal: Proposal;
  message?: string;
  approval?: string | null;
  onClose: () => void;
}) {
  const open = useDialog();
  const toast = useToast();
  const onward = () => (approval ? open({ kind: "approval", id: approval }) : onClose());
  const apply = useAction(() => calls.applyPlan(proposal.id!), {
    refresh: PLAN,
    onDone: (out) => {
      toast({ text: "Done. Your plan is updated.", undo: out.activity_id });
      onward();
    },
  });
  const changes = proposal.move.length + proposal.add.length + proposal.remove.length;
  return (
    <Dialog title={message ? "Here's what I found" : "A new plan"} onClose={onClose} wide>
      <div className="space-y-6">
        <p className={message ? "" : "text-muted"}>{message ?? proposal.summary}</p>
        <Group title="Moves" items={proposal.move} />
        <Group title="Gets a place" items={proposal.add} />
        <Group title="Comes off the calendar" items={proposal.remove} off />
        {proposal.unplaced.length > 0 && (
          <section>
            <h3 className="mb-2 text-label font-semibold">Doesn&apos;t fit</h3>
            <ul className="divide-y divide-line">
              {proposal.unplaced.map((u) => (
                <NoRoom key={u.task_id} item={u} />
              ))}
            </ul>
          </section>
        )}
        {proposal.conflicts.length > 0 && <Clashes proposal={proposal} />}
        <Actions>
          {changes > 0 && proposal.id && (
            <Button look="accent" busy={apply.isPending} onClick={() => apply.mutate()}>
              Apply
            </Button>
          )}
          {approval && (
            <Button onClick={() => open({ kind: "approval", id: approval })}>
              Read the message
            </Button>
          )}
          <Button look="bare" onClick={onClose}>
            {changes > 0 ? "Leave it as it is" : "Close"}
          </Button>
        </Actions>
      </div>
    </Dialog>
  );
}

function Group({ title, items, off }: { title: string; items: PlanChange[]; off?: boolean }) {
  const tz = useTz();
  if (!items.length) return null;
  return (
    <section>
      <h3 className="mb-2 text-label font-semibold">{title}</h3>
      <ul className="divide-y divide-line">
        {items.map((c, i) => (
          <li
            key={`${c.task_id}-${i}`}
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5"
          >
            <span>{c.title}</span>
            <span className="num flex flex-wrap items-baseline gap-x-2 text-label">
              {c.from_start && !off && (
                <>
                  <span className="text-faint line-through">{when(c.from_start, tz)}</span>
                  <ArrowRight size={14} className="self-center text-faint" aria-label="moves to" />
                </>
              )}
              <span className={off ? "text-faint line-through" : ""}>
                {when(c.starts_at, tz)} to {clock(c.ends_at, tz)}
              </span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function NoRoom({ item }: { item: Unplaced }) {
  const open = useDialog();
  const ask = useAsk();
  const recover = useRecover();
  const drop = useAction(() => calls.updateTask(item.task_id, { status: "cancelled" }), {
    refresh: PLAN,
    say: `Dropped “${item.title}”.`,
    onDone: () => open(null),
  });
  const choose = (o: PlanOption) => {
    if (o.kind === "drop") drop.mutate();
    else if (o.kind === "renegotiate") recover.mutate({ task: item.task_id });
    else if (o.kind === "shorten") open({ kind: "task", id: item.task_id });
    else {
      open(null);
      ask(`${o.label} to make room for "${item.title}".`);
    }
  };
  return (
    <li className="py-3">
      <p>{item.title}</p>
      <p className="mt-0.5 text-label text-muted">{item.reason}</p>
      {item.options.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {item.options.map((o) => (
            <Button key={o.kind} small onClick={() => choose(o)}>
              {o.label}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

function Clashes({ proposal }: { proposal: Proposal }) {
  const tz = useTz();
  return (
    <section>
      <h3 className="mb-2 text-label font-semibold">Overlaps</h3>
      <ul className="space-y-2">
        {proposal.conflicts.map((c) => (
          <li key={`${c.first_id}-${c.second_id}`} className="text-warning">
            “{c.first_title}” and “{c.second_title}” overlap{" "}
            <span className="num">{midSentence(when(c.starts_at, tz))}</span>.
          </li>
        ))}
      </ul>
    </section>
  );
}
