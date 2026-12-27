import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useToast } from "@/components/toast";
import { PLAN, useRefresh } from "./data";
import { useOnline } from "./online";
import { flushTasks, outbox } from "./outbox";
import { useDelivery } from "./thread";

const EVERY = 30_000;

/** Back online, or back from a restart: deliver what's still here, in order. */
export function useOutboxes() {
  const online = useOnline();
  const { go } = useDelivery();
  const refresh = useRefresh();
  const toast = useToast();
  const client = useQueryClient();
  const [started] = useState(() => new Date().toISOString());
  useEffect(() => {
    if (!online) return;
    const flush = async () => {
      for (const w of outbox.read())
        if (w.state === "waiting" || (w.state === "sending" && w.at < started)) await go(w);
      const { sent, refused } = await flushTasks();
      for (const title of refused) toast({ text: `I couldn't add “${title}”.`, bad: true });
      if (sent) await refresh(...PLAN, "activity");
    };
    void flush();
    const timer = setInterval(() => void flush(), EVERY);
    return () => clearInterval(timer);
    // `refresh` and `toast` never change what they do, so they don't restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, go, started, client]);
}
