import type { CardLine } from "@alita/api-client";
import { ArrowRight } from "lucide-react";

/** Exactly what changes: what it was, and what it will be. */
export function Lines({ lines }: { lines: readonly CardLine[] }) {
  if (!lines.length) return null;
  return (
    <dl className="space-y-1.5 text-label">
      {lines.map((l, i) => (
        <div key={i} className="flex flex-wrap items-baseline gap-x-3">
          <dt className="text-muted">{l.label}</dt>
          <dd className="num flex flex-wrap items-baseline gap-x-2">
            {l.before && (
              <span className={l.after ? "text-faint line-through" : ""}>{l.before}</span>
            )}
            {l.before && l.after && (
              <ArrowRight size={14} className="self-center text-faint" aria-label="becomes" />
            )}
            {l.after && <span>{l.after}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
