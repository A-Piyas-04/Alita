import { ApiError, type Topic, keys } from "@alita/api-client";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";
import { QueryClient, defaultShouldDehydrateQuery } from "@tanstack/react-query";
import type { PersistQueryClientProviderProps } from "@tanstack/react-query-persist-client";

const WEEK = 7 * 86_400_000;

/** What's worth having without a connection. Memories and people stay off the phone's disk. */
const KEPT: readonly Topic[] = ["me", "today", "tasks", "planner", "commitments", "usage"];
const kept = new Set<unknown>(KEPT.map((topic) => keys[topic][0]));

export const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: WEEK,
      // A refusal won't change its mind. A lost connection might.
      retry: (count, error) =>
        count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
    // Without a connection, say so at once instead of holding the button down.
    mutations: { networkMode: "always" },
  },
});

export const persistOptions: PersistQueryClientProviderProps["persistOptions"] = {
  persister: createAsyncStoragePersister({ storage: AsyncStorage, key: "alita-cache" }),
  maxAge: WEEK,
  buster: "1",
  dehydrateOptions: {
    shouldDehydrateQuery: (q) => defaultShouldDehydrateQuery(q) && kept.has(q.queryKey[0]),
    shouldDehydrateMutation: () => false,
  },
};
