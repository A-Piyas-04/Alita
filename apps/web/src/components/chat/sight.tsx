"use client";

import { type Panel, type PanelRow, clock, openingOf } from "@alita/api-client";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useTz } from "@/lib/data";
import { addressOf } from "@/lib/place";
import { useDialog } from "../dialogs/context";
import { cx } from "../ui";

/** Something to look at beside her words: a day, a list, or how far things are. */
export function Sight({ panel: p }: { panel: Panel }) {
  return (
    <section className="plate rounded-card px-4 pt-3 pb-2" aria-label={p.title}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">{p.title}</h3>
        {p.screen && (
          <Link
            href={addressOf(p.screen)}
            className="-my-2 inline-flex min-h-10 shrink-0 items-center gap-0.5 text-label font-medium text-muted hover:text-ink pointer-coarse:min-h-12"
          >
            See all <ChevronRight size={14} aria-hidden />
          </Link>
        )}
      </div>
      {p.rows.length > 0 && (
        <ul className="grooves mt-1">
          {p.rows.map((r, i) => (
            <Row key={r.entity_id ?? i} row={r} timed={p.kind === "timeline"} />
          ))}
        </ul>
      )}
      {p.note && <p className="py-2 text-label text-muted">{p.note}</p>}
    </section>
  );
}

function Row({ row: r, timed }: { row: PanelRow; timed: boolean }) {
  const tz = useTz();
  const open = useDialog();
  const opening = r.entity_type && r.entity_id ? openingOf(r.entity_type, r.entity_id) : null;
  const body = (
    <>
      {timed && (
        <span className="num w-[4.5rem] shrink-0 text-label text-muted">
          {r.at && <time dateTime={r.at}>{clock(r.at, tz)}</time>}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={cx("block wrap-anywhere", r.tone === "done" && "text-muted line-through")}>
          {r.title}
        </span>
        {r.detail && (
          <span
            className={cx(
              "num block text-label",
              r.tone === "late" ? "text-warning" : "text-muted",
            )}
          >
            {r.detail}
          </span>
        )}
        {r.share !== null && (
          <span className="mt-1.5 flex items-center gap-2">
            <span aria-hidden className="well h-2 flex-1 overflow-hidden rounded-full">
              <span
                className="block h-full rounded-full bg-steel"
                style={{ width: `${r.share * 100}%` }}
              />
            </span>
            <span className="num w-10 text-right text-caption text-muted">
              {Math.round(r.share * 100)}%
            </span>
          </span>
        )}
      </span>
    </>
  );
  const look = "flex min-h-12 w-full items-baseline gap-3 py-2 text-left";
  return (
    <li>
      {opening ? (
        <button type="button" className={look} onClick={() => open(opening)}>
          {body}
        </button>
      ) : (
        <div className={look}>{body}</div>
      )}
    </li>
  );
}
