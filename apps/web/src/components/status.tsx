"use client";

import { type AiStatus, clock, keys, relativeDay } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { useOnline } from "@/lib/browser";
import { calls, useTz } from "@/lib/data";

export const useUsage = () =>
  useQuery({ queryKey: keys.usage, queryFn: calls.usage, staleTime: 60_000 });

const words = (ai: AiStatus, tz: string) => {
  if (ai.state === "out_of_quota") {
    const back = ai.resets_at
      ? ` I'm back ${relativeDay(ai.resets_at, tz).toLowerCase()} at ${clock(ai.resets_at, tz)}.`
      : "";
    return `I've used today's free AI requests.${back} Planning and reminders still work.`;
  }
  return ai.message;
};

/** One line at the top when ALITA can't do everything she normally can. */
export function StatusBanner() {
  const online = useOnline();
  const ai = useUsage().data?.status;
  const tz = useTz();
  const text = !online
    ? "You're offline. You can read what's here, and messages will send when you're back."
    : ai && ai.state !== "ready"
      ? words(ai, tz)
      : null;
  return (
    <div role="status">
      {text && (
        <p className="border-b border-line bg-surface px-5 py-2.5 text-center text-label text-muted">
          {text}
        </p>
      )}
    </div>
  );
}
