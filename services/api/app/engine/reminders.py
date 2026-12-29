"""Nudges the user can count on: before events, when planned work starts and ends, and at briefs.

The server fires them for phones with push. Phones without push schedule the same list locally.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from .dates import clock_text, in_daily_window, next_occurrence, to_local, user_day
from .nudges import EXACT, FOLLOW_UP_MAX, FOLLOW_UPS, REQUESTED, NudgePrefs
from .types import Block, Prefs, World

LEAD = timedelta(minutes=15)
# Two blocks this close belong together: one note says how the first went and what comes next.
NEXT_UP = timedelta(minutes=20)
CHECK_IN_UNTIL = timedelta(hours=2)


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


def sittings(blocks: Iterable[Block]) -> list[list[Block]]:
    """Blocks of the same work with only a short break between them count as one sitting."""
    out: list[list[Block]] = []
    for b in sorted(blocks, key=lambda b: (b.starts_at, b.id)):
        last = out[-1][-1] if out else None
        if last and last.task_id == b.task_id and b.starts_at - last.ends_at <= NEXT_UP:
            out[-1].append(b)
        else:
            out.append([b])
    return out


def of_plan(
    world: World,
    now: datetime,
    horizon: timedelta,
    follow_up: str = "light",
    asking: bool = True,
) -> list[Reminder]:
    """Events, the start of planned work, and how it went. `follow_up` says how much of it.

    `asking` is off while the user isn't answering: the reminders stay, the questions stop.
    """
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
    asking = asking and follow_up != "light"
    work = sittings(b for b in world.blocks if b.task_id and b.status == "planned")
    for b in _starts(work, world.prefs, follow_up, asking):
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
    if asking:
        out += _check_ins(work, now, horizon, tz)
    return sorted(out, key=lambda r: (r.at, r.key))


def _starts(work: list[list[Block]], prefs: Prefs, follow_up: str, asking: bool) -> list[Block]:
    out = [b for sitting in work for b in sitting if b.locked]  # the user picked these times
    today: set[tuple[date, str | None]] = set()
    for before, sitting in zip([None, *work], work, strict=False):
        first = sitting[0]
        day = (user_day(first.starts_at, prefs), first.task_id)
        # Straight after something else, the check-in on that already says what comes next.
        told = asking and before is not None and first.starts_at - before[-1].ends_at <= NEXT_UP
        wanted = follow_up == "close" or (follow_up == "steady" and day not in today)
        today.add(day)
        if wanted and not told and not first.locked:
            out.append(first)
    return out


def _check_ins(
    work: list[list[Block]], now: datetime, horizon: timedelta, tz: str
) -> list[Reminder]:
    out = []
    for i, sitting in enumerate(work):
        b = sitting[-1]
        if not now < b.ends_at <= now + horizon:
            continue
        after = work[i + 1][0] if i + 1 < len(work) else None
        body = "Finished, some progress, or not yet?"
        if after is not None and after.starts_at - b.ends_at <= NEXT_UP:
            body = f"Next is {after.title} at {clock_text(after.starts_at, tz)}."
        out.append(
            Reminder(
                f"checkin:{b.id}:{b.ends_at:%Y%m%dT%H%M}",
                "check_in",
                f"How did {b.title} go?",
                body,
                b.ends_at,
                "/chat",
                task_id=b.task_id,
                entity_id=b.id,
                until=b.ends_at + CHECK_IN_UNTIL,
            )
        )
    return out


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
    follow_ups: dict[str, int] = {}
    out = []
    for r in sorted(reminders, key=lambda r: (r.at, r.key)):
        if r.kind in EXACT:
            out.append(r)
            continue
        is_brief = r.kind.startswith(("brief.", "review."))
        if r.kind in prefs.off_kinds:
            continue
        if prefs.paused_until is not None and r.at < prefs.paused_until:
            continue
        focused = prefs.focus_until is not None and r.at < prefs.focus_until
        if focused and not r.urgent and r.kind not in REQUESTED:
            continue
        moment = r.at
        if in_daily_window(moment, prefs.quiet_start, prefs.quiet_end, prefs.tz) and not is_brief:
            morning = next_occurrence(prefs.quiet_end, prefs.tz, moment)
            if not (r.urgent and r.until and r.until <= morning):
                if r.until is None or r.until <= morning:
                    continue
                moment = morning
        day = f"{to_local(moment, prefs.tz):%Y-%m-%d}"
        if r.kind in FOLLOW_UPS:
            if follow_ups.get(day, 0) >= FOLLOW_UP_MAX[prefs.follow_up]:
                continue
            follow_ups[day] = follow_ups.get(day, 0) + 1
        elif not is_brief and r.kind not in REQUESTED:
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
