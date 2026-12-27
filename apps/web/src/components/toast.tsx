"use client";

import { messageOf } from "@alita/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { createContext, use, useCallback, useState } from "react";
import { api } from "@/lib/api";
import { unwrap } from "@alita/api-client";
import { Button, IconButton, Notes, cx } from "./ui";

export interface Toast {
  text: string;
  bad?: boolean;
  undo?: string | null;
}
type Shown = Toast & { id: number };

const Context = createContext<(toast: Toast) => void>(() => undefined);
export const useToast = () => use(Context);

let next = 1;

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [shown, setShown] = useState<Shown[]>([]);
  const client = useQueryClient();
  const drop = useCallback((id: number) => setShown((all) => all.filter((t) => t.id !== id)), []);
  const show = useCallback(
    (toast: Toast) => {
      const id = next++;
      setShown((all) => [...all.slice(-1), { ...toast, id }]);
      setTimeout(() => drop(id), toast.undo || toast.bad ? 9000 : 5000);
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
      className="pointer-events-none fixed inset-x-4 bottom-24 z-50 flex flex-col items-center gap-2 lg:bottom-8"
    >
      {shown.map((t) => (
        <div
          key={t.id}
          className={cx(
            "pointer-events-auto flex max-w-md items-center gap-3 rounded-card border bg-raised py-1.5 pr-1.5 pl-4 text-label shadow-lg",
            t.bad ? "border-danger" : "border-line",
          )}
        >
          <span className="py-1.5">{t.text}</span>
          {t.undo && (
            <Button small look="quiet" onClick={() => void undo(t)}>
              Undo
            </Button>
          )}
          <IconButton label="Close this note" onClick={() => drop(t.id)}>
            <X size={16} aria-hidden />
          </IconButton>
        </div>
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
