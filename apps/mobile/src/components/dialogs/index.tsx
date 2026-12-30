import type { Open } from "@alita/api-client";
import { useCallback, useEffect, useState } from "react";
import { nowOpen } from "@/lib/place";
import { ApprovalDialog, SendDialog } from "./approval";
import { BlockDialog } from "./block";
import { DialogContext } from "./context";
import { EventDialog } from "./event";
import { FileDialog } from "./file";
import { LifeDialog } from "./life";
import { MemoryDialog } from "./memory";
import { PlanDialog } from "./plan";
import { PromiseDialog } from "./promise";
import { ReminderDialog } from "./reminder";
import { TaskDialog } from "./task";
import { WorkDialog } from "./work";
import { SheetHost } from "../sheet";

function Shown({ open, onClose }: { open: Open; onClose: () => void }) {
  switch (open.kind) {
    case "task":
      return <TaskDialog id={open.id} draft={open.draft} onClose={onClose} />;
    case "event":
      return <EventDialog id={open.id} event={open.event} draft={open.draft} onClose={onClose} />;
    case "block":
      return <BlockDialog block={open.block} onClose={onClose} />;
    case "approval":
      return <ApprovalDialog id={open.id} onClose={onClose} />;
    case "send":
      return <SendDialog draft={open.draft} onClose={onClose} />;
    case "plan":
      return (
        <PlanDialog
          proposal={open.proposal}
          message={open.message}
          approval={open.approval}
          onClose={onClose}
        />
      );
    case "promise":
      return <PromiseDialog id={open.id} onClose={onClose} />;
    case "life":
      return <LifeDialog type={open.type} id={open.id} onClose={onClose} />;
    case "memory":
      return <MemoryDialog id={open.id} draft={open.draft} onClose={onClose} />;
    case "reminder":
      return <ReminderDialog id={open.id} reminder={open.reminder} onClose={onClose} />;
    case "file":
      return <FileDialog id={open.id} onClose={onClose} />;
    case "work":
      return <WorkDialog id={open.id} draft={open.draft} onClose={onClose} />;
  }
}

export function DialogsProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ open: Open; turn: number } | null>(null);
  // A new key each time, so opening one thing from another starts fresh.
  const show = useCallback(
    (open: Open | null) => setState((was) => (open ? { open, turn: (was?.turn ?? 0) + 1 } : null)),
    [],
  );
  const close = useCallback(() => setState(null), []);
  useEffect(() => nowOpen(state?.open ?? null), [state]);
  return (
    <DialogContext value={show}>
      <SheetHost>
        {children}
        {state && <Shown key={state.turn} open={state.open} onClose={close} />}
      </SheetHost>
    </DialogContext>
  );
}
