"use client";

import { ApiError, messageOf, offlineError } from "@alita/api-client";
import type { UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { Button, Loading } from "./ui";

/** Loading, trouble or the data. Old data beats an error: the banner already says we're offline. */
export function Show<T>({
  query,
  lines,
  label,
  children,
}: {
  query: UseQueryResult<T>;
  lines?: number;
  label?: string;
  children: (data: T) => React.ReactNode;
}) {
  // Only what was waited for arrives. What was already here is simply here.
  const [waited] = useState(query.data === undefined);
  if (query.data !== undefined)
    return waited ? <div className="arrive">{children(query.data)}</div> : children(query.data);
  if (query.isError) return <Trouble error={query.error} retry={() => void query.refetch()} />;
  if (query.fetchStatus === "paused")
    return <Trouble error={offlineError()} retry={() => void query.refetch()} />;
  return <Loading lines={lines} label={label} />;
}

export function Trouble({ error, retry }: { error: unknown; retry: () => void }) {
  const final = error instanceof ApiError && (error.status === 403 || error.status === 404);
  return (
    <div role="alert" className="py-8">
      <p className="max-w-prose">{messageOf(error)}</p>
      {!final && (
        <Button className="mt-4" onClick={retry}>
          Try again
        </Button>
      )}
    </div>
  );
}
