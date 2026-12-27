import { useDialog } from "@/components/dialogs/context";
import { calls, useAction } from "./data";

/** Asks for a plan, and shows it when there is anything to change. */
export function usePlan(scope: "today" | "tomorrow" | "week" = "today") {
  const open = useDialog();
  return useAction(() => calls.replan(scope), {
    refresh: [],
    say: (p) =>
      p.add.length + p.move.length + p.remove.length + p.unplaced.length ? null : p.summary,
    onDone: (proposal) => {
      const { add, move, remove, unplaced } = proposal;
      if (add.length + move.length + remove.length + unplaced.length)
        open({ kind: "plan", proposal });
    },
  });
}
