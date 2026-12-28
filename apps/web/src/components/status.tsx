"use client";

import { keys } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useOnline } from "@/lib/browser";
import { calls } from "@/lib/data";

export const useUsage = () =>
  useQuery({ queryKey: keys.usage, queryFn: calls.usage, staleTime: 60_000 });

/** One line at the top when ALITA can't do everything she normally can. */
export function StatusBanner() {
  const online = useOnline();
  const ai = useUsage().data?.status;
  const text = !online
    ? "You're offline. You can read what's here, and messages will send when you're back."
    : ai && ai.state !== "ready"
      ? ai.message
      : null;
  return (
    <div role="status">
      {text && (
        <p className="arrive well mx-4 mt-3 rounded-control px-4 py-2 text-center text-label text-muted">
          {text}
        </p>
      )}
    </div>
  );
}
