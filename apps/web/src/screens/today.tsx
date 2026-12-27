"use client";

import { keys, messageOf, unwrap } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { Loading } from "@/components/ui";
import { api } from "@/lib/api";

export function TodayScreen() {
  const today = useQuery({ queryKey: keys.today, queryFn: () => unwrap(api.GET("/v1/today")) });
  if (today.isPending) return <Loading />;
  if (today.isError) return <p role="alert">{messageOf(today.error)}</p>;
  return (
    <h1 className="font-display text-hero font-semibold">
      {today.data.greeting}, {today.data.name}.
    </h1>
  );
}
