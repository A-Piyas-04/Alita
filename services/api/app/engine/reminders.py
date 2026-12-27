"""Nudges the user can count on: before events, at times they set themselves, and at briefs.

The server fires them for phones with push. Phones without push schedule the same list locally.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta

from .dates import clock_text, in_daily_window, next_occurrence, to_local, user_day
from .nudges import NudgePrefs
from .types import Prefs, World

LEAD = timedelta(minutes=15)


@dataclass(frozen=True, slots=True)
class Reminder:
    key: str
    kind: str  # event_reminder, work_reminder, brief.morning, review.evening, review.weekly
    title: str
    body: str
    at: datetime
    route: str
    urgent: bool = False
    task_id: str | None = None
    entity_id: str | None = None
    until: datetime | None = None  # pointless after this


@dataclass(frozen=True, slots=True)
class BriefTimes:
    morning: datetime
    evening: datetime
    weekly: datetime


def of_plan(world: World, now: datetime, horizon: timedelta) -> list[Reminder]:
    """Events, and work the user pinned to a time. Planned blocks they didn't pin stay silent."""
    tz = world.prefs.tz
    out = []
    for e in world.events:
        when = e.starts_at - LEAD
        if e.all_day or not now < e.starts_at <= now + horizon + LEAD:
            continue
        out.append(
            Reminder(
                f"event:{e.id}:{e.starts_at:%Y%m%dT%H%M}",
                "event_reminder",
                f"{e.title} at {clock_text(e.starts_at, tz)}",
                "Starts in 15 minutes.",
                when,
                f"/planner?event={e.id}",
                urgent=not e.flexible,
                entity_id=e.id,
                until=e.starts_at,
            )
        )
    for b in world.blocks:
        if not (b.locked and b.task_id and b.status == "planned"):
            continue
        if not now < b.starts_at <= now + horizon:
            continue
        out.append(
            Reminder(
                f"block:{b.id}:{b.starts_at:%Y%m%dT%H%M}",
                "work_reminder",
                f"Time for {b.title}",
                f"You set aside {b.interval.minutes} minutes, until {clock_text(b.ends_at, tz)}.",
                b.starts_at,
                f"/planner?task={b.task_id}",
                task_id=b.task_id,
                entity_id=b.id,
                until=b.ends_at,
            )
        )
    return sorted(out, key=lambda r: (r.at, r.key))


def of_briefs(prefs: Prefs, times: BriefTimes, now: datetime, horizon: timedelta) -> list[Reminder]:
    out = []
    for kind, title, body, first, step in (
        (
            "brief.morning",
            "Your morning brief",
            "What decides today, in a few lines.",
            *_daily(times.morning),
        ),
        (
            "review.evening",
            "How did today go?",
            "A short look back, and tomorrow's start.",
            *_daily(times.evening),
        ),
        (
            "review.weekly",
            "Your week in short",
            "What moved, what slipped, what's next.",
            times.weekly,
            timedelta(days=7),
        ),
    ):
        moment = first
        while moment <= now + horizon:
            if moment > now:
                day = user_day(moment, prefs)
                out.append(Reminder(f"{kind}:{day}", kind, title, body, moment, "/today"))
            moment += step
    return out


def _daily(first: datetime) -> tuple[datetime, timedelta]:
    return first, timedelta(days=1)


def allowed(
    reminders: Iterable[Reminder], prefs: NudgePrefs, already_today: int, today: str
) -> list[Reminder]:
    """The same promises the push filter keeps, worked out ahead of time for a phone on its own."""
    per_day: dict[str, int] = {today: already_today}
    out = []
    for r in sorted(reminders, key=lambda r: (r.at, r.key)):
        is_brief = r.kind.startswith(("brief.", "review."))
        if r.kind in prefs.off_kinds:
            continue
        if prefs.paused_until is not None and r.at < prefs.paused_until:
            continue
        moment = r.at
        if in_daily_window(moment, prefs.quiet_start, prefs.quiet_end, prefs.tz) and not is_brief:
            morning = next_occurrence(prefs.quiet_end, prefs.tz, moment)
            if not (r.urgent and r.until and r.until <= morning):
                if r.until is None or r.until <= morning:
                    continue
                moment = morning
        day = f"{to_local(moment, prefs.tz):%Y-%m-%d}"
        if not is_brief:
            used = per_day.get(day, 0)
            if used >= prefs.max_daily + (3 if r.urgent else 0):
                continue
            per_day[day] = used + 1
        out.append(r if moment == r.at else _moved(r, moment))
    return out


def _moved(r: Reminder, moment: datetime) -> Reminder:
    return Reminder(
        r.key, r.kind, r.title, r.body, moment, r.route, r.urgent, r.task_id, r.entity_id, r.until
    )
