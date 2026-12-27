"use client";

import { type Topic, createCalls, everything, keys, messageOf } from "@alita/api-client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/components/toast";
import { api } from "./api";

export const calls = createCalls(api);

export const useMe = (enabled = true) =>
  useQuery({ queryKey: keys.me, queryFn: calls.me, staleTime: 300_000, enabled });

/** The profile's zone, so a trip abroad doesn't move the calendar until the user says so. */
export const useTz = () =>
  useMe().data?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;

export function useRefresh() {
  const client = useQueryClient();
  return (...topics: Topic[]) =>
    Promise.all(topics.map((t) => client.invalidateQueries({ queryKey: keys[t] })));
}

interface Options<A, R> {
  refresh: readonly Topic[];
  /** What to say when it worked. Nothing means the screen itself shows it. */
  say?: string | ((result: R, args: A) => string | null);
  onDone?: (result: R, args: A) => void;
}

const activityOf = (result: unknown) =>
  (result as { activity_id?: string | null } | null)?.activity_id ?? null;

/** Do something on the server, refresh what it touched, and offer the way back. */
export function useAction<A = void, R = unknown>(
  run: (args: A) => Promise<R>,
  { refresh, say, onDone }: Options<A, R>,
) {
  const toast = useToast();
  const refreshAll = useRefresh();
  return useMutation({
    mutationFn: run,
    onSuccess: (result, args) => {
      void refreshAll(...refresh, "activity");
      const text = typeof say === "function" ? say(result, args) : say;
      if (text) toast({ text, undo: activityOf(result) });
      onDone?.(result, args);
    },
    onError: (error) => toast({ text: messageOf(error), bad: true }),
  });
}

// ---------------------------------------------------------------- what several screens read
export const useLife = () => useQuery({ queryKey: keys.life, queryFn: calls.life });

export const useOpenTasks = () =>
  useQuery({
    queryKey: [...keys.tasks, "open"],
    queryFn: () =>
      everything((cursor) => calls.tasks({ status: ["todo", "in_progress"], cursor, limit: 100 })),
  });

export const usePromises = () =>
  useQuery({ queryKey: keys.commitments, queryFn: calls.commitments });

export const useApprovals = () =>
  useQuery({ queryKey: [...keys.approvals, "pending"], queryFn: () => calls.approvals("pending") });

export const useDrafts = () => useQuery({ queryKey: keys.drafts, queryFn: calls.drafts });

export const PLAN = ["tasks", "planner", "today", "commitments"] as const;
export const TRUST = ["approvals", "drafts", "today"] as const;
