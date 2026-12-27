"use client";

import { TABLE_TOPICS, type Topic, keys, topicsFor } from "@alita/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useSession } from "./session";
import { supabase } from "./supabase";

/** Listens for "something changed" and asks the API again. The change itself is never used. */
export function useRealtime() {
  const client = useQueryClient();
  const session = useSession().session;
  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) return;
    const waiting = new Set<Topic>();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const flush = () => {
      timer = undefined;
      for (const topic of waiting) void client.invalidateQueries({ queryKey: keys[topic] });
      waiting.clear();
    };
    const channel = supabase.channel(`user:${userId}`);
    for (const table of Object.keys(TABLE_TOPICS)) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table, filter: `user_id=eq.${userId}` },
        () => {
          for (const topic of topicsFor(table)) waiting.add(topic);
          timer ??= setTimeout(flush, 250);
        },
      );
    }
    let dropped = false;
    channel.subscribe((status) => {
      // Whatever happened while the line was down is caught up in one go.
      if (status === "SUBSCRIBED" && dropped) void client.invalidateQueries();
      dropped = status !== "SUBSCRIBED";
    });
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [client, userId]);
}
