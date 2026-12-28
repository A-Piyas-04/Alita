"use client";

import { type Thinking, thinkingWords } from "@alita/api-client";
import { useEffect, useState } from "react";
import { Orbit } from "../orbit";

const secondsSince = (then: string) =>
  Math.max(0, Math.floor((Date.now() - Date.parse(then)) / 1000));

/** Stands where the answer will be. The seconds show that something is happening. */
export function ThinkingRow({ thinking: { since, harder } }: { thinking: Thinking }) {
  const [seconds, setSeconds] = useState(() => secondsSince(since));
  useEffect(() => {
    const timer = setInterval(() => setSeconds(secondsSince(since)), 1000);
    return () => clearInterval(timer);
  }, [since]);
  const { doing, more } = thinkingWords(harder, seconds);
  return (
    <li className="arrive flex items-center gap-3 py-1">
      <Orbit state="thinking" size={36} flat />
      <div>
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
      </div>
    </li>
  );
}
