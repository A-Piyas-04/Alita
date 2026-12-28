"use client";

import { messageOf } from "@alita/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import Link from "next/link";
import { createContext, use, useCallback, useRef, useState } from "react";
import { api } from "@/lib/api";
import { useLeaving } from "@/lib/motion";
import { unwrap } from "@alita/api-client";
import { Button, IconButton, Notes, cx } from "./ui";

export interface Toast {
  text: string;
  bad?: boolean;
  undo?: string | null;
  /** Where it is told in full. */
  go?: { label: string; href: string };
}
type Shown = Toast & { id: number };

const Context = createContext<(toast: Toast) => void>(() => undefined);
export const useToast = () => use(Context);

let next = 1;

function Note({ bad, children }: { bad?: boolean; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLeaving(ref, "note-out", { layer: "70" });
  return (
    <div
      ref={ref}
      className={cx(
        "note float pointer-events-auto flex max-w-md items-center gap-3 rounded-card py-1.5 pr-1.5 pl-4 text-label",
        bad && "outline outline-danger",
      )}
    >
      {children}
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState<Shown[]>([]);
  const client = useQueryClient();
  const drop = useCallback((id: number) => setShown((all) => all.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (toast: Toast) => {
      const id = next++;
      setShown((all) => [...all.slice(-1), { ...toast, id }]);
      setTimeout(() => drop(id), toast.undo || toast.bad || toast.go ? 9000 : 5000);
    },
    [drop],
  );
  const undo = async (toast: Shown) => {
    drop(toast.id);
    try {
      await unwrap(
        api.POST("/v1/activity/{activity_id}/undo", {
          params: { path: { activity_id: toast.undo! } },
        }),
      );
      show({ text: "Undone." });
    } catch (error) {
      show({ text: messageOf(error), bad: true });
    }
    void client.invalidateQueries();
  };
  const notes = (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-28 z-50 flex flex-col items-center gap-2 lg:bottom-8"
    >
      {shown.map((t) => (
        <Note key={t.id} bad={t.bad}>
          <span className="py-1.5">{t.text}</span>
          {t.go && (
            <Link
              href={t.go.href}
              onClick={() => drop(t.id)}
              className="key inline-flex min-h-9 shrink-0 items-center rounded-control px-3.5 font-medium [--deep:2px] pointer-coarse:min-h-12"
            >
              {t.go.label}
            </Link>
          )}
          {t.undo && (
            <Button small look="quiet" onClick={() => void undo(t)}>
              Undo
            </Button>
          )}
          <IconButton label="Close this note" onClick={() => drop(t.id)}>
            <X size={16} aria-hidden />
          </IconButton>
        </Note>
      ))}
    </div>
  );
  return (
    <Context value={show}>
      <Notes value={notes}>
        {children}
        {notes}
      </Notes>
    </Context>
  );
}
