import {
  type PlanChange,
  type PlanOption,
  type Proposal,
  type Unplaced,
  clock,
  midSentence,
  when,
} from "@alita/api-client";
import { View } from "react-native";
import { ask, useRecover } from "@/lib/ask";
import { PLAN, calls, useAction, useTz } from "@/lib/data";
import { Sheet } from "../sheet";
import { T } from "../text";
import { useToast } from "../toast";
import { Button, Item, List, Stack, Wrap } from "../ui";
import { useDialog } from "./context";

/** Before and after. Nothing changes until Apply. */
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
  const tz = useTz();
  const open = useDialog();
  const toast = useToast();
  const apply = useAction(() => calls.applyPlan(proposal.id!), {
    refresh: PLAN,
    onDone: (out) => {
      toast({ text: "Done. Your plan is updated.", undo: out.activity_id });
      if (approval) open({ kind: "approval", id: approval });
      else onClose();
    },
  });
  const changes = proposal.move.length + proposal.add.length + proposal.remove.length;
  return (
    <Sheet title={message ? "Here's what I found" : "A new plan"} onClose={onClose}>
      <Stack gap={24}>
        <T tone={message ? "text" : "muted"}>{message ?? proposal.summary}</T>
        <Group title="Moves" items={proposal.move} />
        <Group title="Gets a place" items={proposal.add} />
        <Group title="Comes off the calendar" items={proposal.remove} off />
        {proposal.unplaced.length > 0 && (
          <Part title="Doesn't fit">
            {proposal.unplaced.map((u) => (
              <NoRoom key={u.task_id} item={u} />
            ))}
          </Part>
        )}
        {proposal.conflicts.length > 0 && (
          <Part title="Overlaps">
            {proposal.conflicts.map((c) => (
              <Item key={`${c.first_id}-${c.second_id}`} style={{ paddingVertical: 10 }}>
                <T tone="warning" num>
                  “{c.first_title}” and “{c.second_title}” overlap{" "}
                  {midSentence(when(c.starts_at, tz))}.
                </T>
              </Item>
            ))}
          </Part>
        )}
        <Wrap>
          {changes > 0 && proposal.id && (
            <Button look="accent" busy={apply.isPending} onPress={() => apply.mutate()}>
              Apply
            </Button>
          )}
          {approval && (
            <Button onPress={() => open({ kind: "approval", id: approval })}>
              Read the message
            </Button>
          )}
          <Button look="bare" onPress={onClose}>
            {changes > 0 ? "Leave it as it is" : "Close"}
          </Button>
        </Wrap>
      </Stack>
    </Sheet>
  );
}

const Part = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <Stack gap={8}>
    <T size="label" weight="600" accessibilityRole="header">
      {title}
    </T>
    <List>{children}</List>
  </Stack>
);

function Group({ title, items, off }: { title: string; items: PlanChange[]; off?: boolean }) {
  const tz = useTz();
  if (!items.length) return null;
  return (
    <Part title={title}>
      {items.map((c, i) => {
        const now = `${when(c.starts_at, tz)} to ${clock(c.ends_at, tz)}`;
        const was = c.from_start && !off ? when(c.from_start, tz) : null;
        return (
          <Item key={`${c.task_id}-${i}`} style={{ paddingVertical: 10 }}>
            <View
              accessible
              accessibilityLabel={`${c.title}: ${was ? `${was} moves to ` : ""}${now}`}
            >
              <T>{c.title}</T>
              {was && (
                <T size="label" num tone="faint" struck>
                  {was}
                </T>
              )}
              <T size="label" num tone={off ? "faint" : "text"} struck={off}>
                {now}
              </T>
            </View>
          </Item>
        );
      })}
    </Part>
  );
}

function NoRoom({ item }: { item: Unplaced }) {
  const open = useDialog();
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
    <Item style={{ paddingVertical: 12, gap: 4 }}>
      <T>{item.title}</T>
      <T size="label" tone="muted">
        {item.reason}
      </T>
      {item.options.length > 0 && (
        <Wrap style={{ paddingTop: 4 }}>
          {item.options.map((o) => (
            <Button key={o.kind} small onPress={() => choose(o)}>
              {o.label}
            </Button>
          ))}
        </Wrap>
      )}
    </Item>
  );
}
