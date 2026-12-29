"use client";

import { type Specialist, type Thinking, keys, teamNow, thinkingWords } from "@alita/api-client";
import { useQuery } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { calls } from "@/lib/data";
import { Orbit } from "../orbit";
import { cx } from "../ui";

const secondsSince = (then: string) =>
  Math.max(0, Math.floor((Date.now() - Date.parse(then)) / 1000));

/** Everyone who has been asked about this message so far. */
function useTeam(): readonly Specialist[] {
  const working = useQuery({
    queryKey: [...keys.runs, "working"],
    queryFn: calls.working,
    refetchInterval: 1_500,
    staleTime: 0,
    gcTime: 0,
  }).data;
  const [team, setTeam] = useState<readonly Specialist[]>([]);
  const now = working ? teamNow(team, working) : team;
  if (now !== team) setTeam(now);
  return now;
}

/** Stands where the answer will be. The seconds show that something is happening. */
export function ThinkingRow({ thinking: { since, harder, step } }: { thinking: Thinking }) {
  const [seconds, setSeconds] = useState(() => secondsSince(since));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(secondsSince(since)), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const team = useTeam();
  const { doing, more } = thinkingWords(harder, seconds, team, step);
  return (
    <li className="arrive flex items-start gap-3 py-1">
      <Orbit state="thinking" size={36} flat />
      <div className="min-w-0 pt-1.5">
        <p className="font-medium">
          <span className="sr-only">ALITA: </span>
          {doing}
          {seconds >= 3 && (
            <span aria-hidden className="num ml-2 font-normal text-muted">
              {seconds} s
            </span>
          )}
        </p>
        {more && <p className="text-label text-muted">{more}</p>}
        {team.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-2" aria-label="Looking at this">
            {team.map((s) => (
              <li
                key={s.slug}
                className={cx(
                  "arrive well inline-flex min-h-8 items-center gap-2 rounded-full px-3 text-caption transition-colors duration-(--motion-base)",
                  s.done ? "text-ink" : "text-muted",
                )}
              >
                {s.done ? (
                  <Check size={12} aria-label="Done:" role="img" />
                ) : (
                  <span aria-hidden className="busy size-1.5 rounded-full bg-steel" />
                )}
                {s.name}
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  );
}
