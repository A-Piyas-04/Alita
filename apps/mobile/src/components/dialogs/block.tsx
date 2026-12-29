import { type Block, clock, duration, midSentence, minutesBetween, when } from "@alita/api-client";
import { useState } from "react";
import { useRecover } from "@/lib/ask";
import { PLAN, calls, useAction, useTz } from "@/lib/data";
import { DurationSelect, MomentInput } from "../form";
import { Sheet } from "../sheet";
import { T } from "../text";
import { Button, Stack, Toggle, Wrap } from "../ui";
import { useDialog } from "./context";

/** Work that has a place on the calendar. */
export function BlockDialog({ block, onClose }: { block: Block; onClose: () => void }) {
  const tz = useTz();
  const open = useDialog();
  const recover = useRecover();
  const length = minutesBetween(block.starts_at, block.ends_at);
  const [from, setFrom] = useState(block.starts_at);
  const [minutes, setMinutes] = useState(length);
  const [started] = useState(() => Date.parse(block.starts_at) <= Date.now());
  const moved = from !== block.starts_at || minutes !== length;
  const settle = useAction((status: "done" | "missed") => calls.updateBlock(block.id, { status }), {
    refresh: PLAN,
    say: (_, status) => (status === "done" ? "Nice. I've counted that time." : null),
    onDone: (_, status) =>
      status === "missed" && block.task_id ? recover.mutate({ task: block.task_id }) : onClose(),
  });
  const move = useAction(
    () =>
      calls.updateBlock(block.id, {
        starts_at: from,
        ends_at: new Date(Date.parse(from) + minutes * 60_000).toISOString(),
      }),
    { refresh: PLAN, say: `Moved to ${midSentence(when(from, tz))}.`, onDone: onClose },
  );
  const pin = useAction((is_locked: boolean) => calls.updateBlock(block.id, { is_locked }), {
    refresh: PLAN,
    say: (_, on) => (on ? "Pinned. I'll plan around it." : "Unpinned. I may move it."),
    onDone: onClose,
  });
  const remove = useAction(() => calls.deleteBlock(block.id), {
    refresh: PLAN,
    say: "Taken off the calendar. The task is still on your list.",
    onDone: onClose,
  });
  const openTask = block.task_id && (
    <Button small onPress={() => open({ kind: "task", id: block.task_id! })}>
      Open the task
    </Button>
  );
  return (
    <Sheet title={block.title} onClose={onClose}>
      <Stack gap={20}>
        <T tone="muted" num>
          {when(block.starts_at, tz)} to {clock(block.ends_at, tz)}, {duration(length)}
        </T>
        {block.status !== "planned" ? (
          <>
            <T>{block.status === "done" ? "You got this done." : "This didn't happen."}</T>
            <Wrap>{openTask}</Wrap>
          </>
        ) : (
          <>
            <Wrap>
              <Button
                small
                look={started ? "primary" : "quiet"}
                busy={settle.isPending}
                onPress={() => settle.mutate("done")}
              >
                Got it done
              </Button>
              <Button small busy={settle.isPending} onPress={() => settle.mutate("missed")}>
                Didn’t happen
              </Button>
              {openTask}
            </Wrap>
            <MomentInput
              label="Starts"
              required
              tz={tz}
              value={from}
              onChange={(v) => v && setFrom(v)}
            />
            <DurationSelect
              label="How long?"
              value={minutes}
              onChange={(m) => m && setMinutes(m)}
            />
            <Toggle
              label="Keep it here"
              hint="I won't move pinned work."
              on={block.is_locked}
              set={pin.mutate}
            />
            <Wrap>
              <Button
                look="primary"
                disabled={!moved}
                busy={move.isPending}
                onPress={() => move.mutate()}
              >
                Move it
              </Button>
              <Button look="danger" busy={remove.isPending} onPress={() => remove.mutate()}>
                Take it off the calendar
              </Button>
            </Wrap>
          </>
        )}
      </Stack>
    </Sheet>
  );
}
