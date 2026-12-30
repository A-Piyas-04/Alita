"""When recurring work runs next, in the user's own time."""

from __future__ import annotations

from datetime import datetime, timedelta

from ..db import Row, Tx
from ..engine.dates import in_daily_window, next_occurrence
from ..services import connections, queue, work, world

RECURRING = (
    "brief.morning",
    "review.evening",
    "review.weekly",
    "signals.scan",
    "calendar.sync",
    "learn.estimates",
)
SCAN_EVERY = timedelta(hours=1)
SYNC_EVERY = timedelta(minutes=30)


def _awake(moment: datetime, p: Row) -> datetime:
    """`moment`, or the end of the night if it falls inside it. Nothing wakes the server at 3 AM."""
    if in_daily_window(moment, p["sleep_start"], p["sleep_end"], p["timezone"]):
        return next_occurrence(p["sleep_end"], p["timezone"], moment)
    return moment


def next_run(kind: str, p: Row, now: datetime) -> datetime:
    tz = p["timezone"]
    if kind == "brief.morning":
        return next_occurrence(p["briefing_time"], tz, now)
    if kind == "review.evening":
        return next_occurrence(p["evening_review_time"], tz, now)
    if kind == "review.weekly":
        return next_occurrence(p["weekly_review_time"], tz, now, p["weekly_review_dow"])
    if kind == "learn.estimates":
        weekly = next_occurrence(p["weekly_review_time"], tz, now, p["weekly_review_dow"])
        early = weekly - timedelta(minutes=20)
        return early if early > now else early + timedelta(days=7)
    return _awake(now + (SYNC_EVERY if kind == "calendar.sync" else SCAN_EVERY), p)


def _is_waiting(tx: Tx, kind: str) -> bool:
    with tx.elevated():
        return bool(
            tx.one(
                """select 1 from jobs where user_id = %(uid)s and type = %(kind)s
                   and status = 'queued' and payload ? 'recurring'""",
                {"kind": kind},
            )
        )


def chain(tx: Tx, kind: str, now: datetime) -> None:
    """Queue the next run, unless it is already there."""
    if kind == "calendar.sync" and not connections.connected(tx):
        return
    if _is_waiting(tx, kind):
        return
    run_at = next_run(kind, world.profile(tx), now)
    payload = {"recurring": True, "due": run_at.isoformat()}
    queue.enqueue(tx, kind, run_at, payload, f"{kind}:{run_at:%Y-%m-%dT%H:%M}")


def ensure(tx: Tx, now: datetime) -> None:
    """Puts back any recurring job that went missing, so the chain can't break for good."""
    for kind in RECURRING:
        chain(tx, kind, now)
    work.mend(tx, now)


def restart(tx: Tx, now: datetime) -> None:
    """The user changed their hours or time zone: throw the old times away."""
    with tx.elevated():
        tx.run(
            """delete from jobs where user_id = %(uid)s and status = 'queued'
               and payload ? 'recurring'"""
        )
    work.new_clock(tx)
    ensure(tx, now)
