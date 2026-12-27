"""Where work can go. Sleep, events, habits and locked time are never on offer."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, datetime, timedelta

from .dates import at, user_day
from .types import Block, Event, Habit, Interval, Prefs, World

EVENT_BUFFER = timedelta(minutes=10)
WIND_DOWN = timedelta(minutes=60)
USABLE_SHARE = 0.8


def merge(intervals: Iterable[Interval]) -> list[Interval]:
    out: list[Interval] = []
    for iv in sorted(i for i in intervals if i.end > i.start):
        if out and iv.start <= out[-1].end:
            out[-1] = Interval(out[-1].start, max(out[-1].end, iv.end))
        else:
            out.append(iv)
    return out


def subtract(base: Iterable[Interval], busy: Iterable[Interval]) -> list[Interval]:
    taken = merge(busy)
    out: list[Interval] = []
    for iv in base:
        cursor = iv.start
        for b in taken:
            if b.end <= cursor:
                continue
            if b.start >= iv.end:
                break
            if b.start > cursor:
                out.append(Interval(cursor, b.start))
            cursor = max(cursor, b.end)
        if cursor < iv.end:
            out.append(Interval(cursor, iv.end))
    return out


def total(intervals: Iterable[Interval]) -> int:
    return sum(i.minutes for i in intervals)


def clip(iv: Interval, start: datetime, end: datetime) -> Interval | None:
    s, e = max(iv.start, start), min(iv.end, end)
    return Interval(s, e) if s < e else None


def waking(day: date, prefs: Prefs) -> Interval:
    """From getting up on `day` until the sleep that follows."""
    start = at(day, prefs.sleep_end, prefs.tz)
    asleep_next_day = prefs.sleep_start <= prefs.sleep_end
    end = at(day + timedelta(days=1 if asleep_next_day else 0), prefs.sleep_start, prefs.tz)
    return Interval(start, end) if end > start else Interval(start, start)


def window(day: date, prefs: Prefs, personal: bool = False) -> Interval | None:
    """The hours of `day` that planned work may use, before anything is taken out."""
    awake = waking(day, prefs)
    if personal:
        return clip(awake, awake.start + WIND_DOWN, awake.end - WIND_DOWN)
    if day.isoweekday() in prefs.weekend_days and not prefs.work_on_weekends:
        return None
    crosses = prefs.work_end <= prefs.work_start
    start = at(day, prefs.work_start, prefs.tz)
    end = at(day + timedelta(days=1 if crosses else 0), prefs.work_end, prefs.tz)
    return clip(awake, start, end)


def event_busy(events: Iterable[Event]) -> list[Interval]:
    out = []
    for e in events:
        if e.all_day:
            continue
        pad = EVENT_BUFFER if e.has_company else timedelta(0)
        out.append(Interval(e.starts_at - pad, e.ends_at + pad))
    return out


def habit_busy(habits: Iterable[Habit], day: date, prefs: Prefs) -> list[Interval]:
    out = []
    for h in habits:
        if h.preferred_time is None or day.isoweekday() not in h.days:
            continue
        start = at(day, h.preferred_time, prefs.tz)
        out.append(Interval(start, start + timedelta(minutes=h.duration_minutes)))
    return out


def days_between(first: date, last: date) -> list[date]:
    return [first + timedelta(days=i) for i in range((last - first).days + 1)]


def free(
    day: date,
    world: World,
    now: datetime,
    blocks: Iterable[Block] = (),
    personal: bool = False,
) -> list[Interval]:
    """Open slots on `day` from `now` on, with `blocks` treated as taken."""
    base = window(day, world.prefs, personal)
    if base is None:
        return []
    ahead = clip(base, now, base.end)
    if ahead is None:
        return []
    busy = event_busy(world.events)
    busy += habit_busy(world.habits, day, world.prefs)
    busy += [b.interval for b in blocks]
    return subtract([ahead], busy)


def fixed_blocks(blocks: Iterable[Block]) -> list[Block]:
    """Blocks that count as taken whatever the planner thinks: locked, habit and leisure time."""
    return [b for b in blocks if b.status == "planned" and (b.locked or b.task_id is None)]


def day_capacity(day: date, world: World, now: datetime) -> dict[str, int]:
    """Minutes for the planner screen: total usable, already planned, and still open."""
    base = window(day, world.prefs) or window(day, world.prefs, personal=True)
    if base is None or base.end <= now:
        return {"usable": 0, "planned": 0, "open": 0}
    personal = window(day, world.prefs) is None
    usable = int(total(free(day, world, now, fixed_blocks(world.blocks), personal)) * USABLE_SHARE)
    planned = 0
    for b in world.blocks:
        if b.status != "planned" or b.task_id is None:
            continue
        inside = clip(b.interval, max(base.start, now), base.end)
        minutes = inside.minutes if inside else 0
        planned += minutes
        if b.locked:
            # Pinned work was cut out of the free time above, but it's still work that fits the day.
            usable += minutes
    if personal:
        # Weekends show rest, not spare capacity.
        usable = planned
    return {"usable": usable, "planned": planned, "open": max(0, usable - planned)}


class Capacity:
    """Usable work minutes from `now` until a moment. Built once, asked many times."""

    def __init__(self, world: World, now: datetime, horizon_days: int = 14) -> None:
        self.now = now
        first = user_day(now, world.prefs)
        taken = fixed_blocks(world.blocks)
        self._slots: dict[bool, list[Interval]] = {}
        for personal in (False, True):
            slots: list[Interval] = []
            for day in days_between(first, first + timedelta(days=horizon_days)):
                slots += free(day, world, now, taken, personal)
            self._slots[personal] = slots

    def until(self, moment: datetime, personal: bool = False) -> int:
        raw = 0
        for slot in self._slots[personal]:
            if slot.start >= moment:
                break
            raw += Interval(slot.start, min(slot.end, moment)).minutes
        return int(raw * USABLE_SHARE)


def nominal_day_minutes(prefs: Prefs) -> int:
    """A normal working day with nothing on it. Used to judge how tight a deadline is."""
    minutes = (prefs.work_end.hour * 60 + prefs.work_end.minute) - (
        prefs.work_start.hour * 60 + prefs.work_start.minute
    )
    if minutes <= 0:
        minutes += 24 * 60
    return max(60, int(minutes * USABLE_SHARE))
