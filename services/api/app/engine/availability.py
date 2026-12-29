"""Where work can go. Sleep, events, habits and locked time are never on offer."""

from __future__ import annotations

from collections.abc import Iterable
from datetime import date, datetime, time, timedelta

from .dates import at, user_day
from .types import Block, Event, Frame, Habit, Interval, Lane, Prefs, World

EVENT_BUFFER = timedelta(minutes=10)
WIND_DOWN = timedelta(minutes=60)
GETTING_UP = timedelta(minutes=15)  # for who wants to do something before the day begins
USABLE_SHARE = 0.8
# Evenings nobody offered for work. Some of them may be used, most of them may not.
BORROWED_SHARE = 0.4
# Getting to a job and coming home from it. Only an offer of their own makes that time usable.
AROUND_WORK = timedelta(minutes=30)
WORK, PERSONAL = Lane(), Lane(personal=True)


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


def frame_time(frame: Frame, day: date, prefs: Prefs) -> Interval | None:
    if day.isoweekday() not in frame.days:
        return None
    crosses = frame.end <= frame.start
    start = at(day, frame.start, prefs.tz)
    end = at(day + timedelta(days=1 if crosses else 0), frame.end, prefs.tz)
    awake = waking(day, prefs)
    return clip(awake, start, end)


def _frames(day: date, prefs: Prefs, *takes: str) -> list[tuple[Frame, Interval]]:
    return [(f, iv) for f in prefs.frames if f.takes in takes and (iv := frame_time(f, day, prefs))]


def borrowed(prefs: Prefs, lane: Lane) -> bool:
    """Nobody has said when this may be worked on, so it borrows a little of the user's own time."""
    if not prefs.frames or lane.personal:
        return False
    if any(f.takes == "any" for f in prefs.frames):
        return False
    return lane.stretch or not any(f.role == lane.role and f.takes == "own" for f in prefs.frames)


def share(prefs: Prefs, lane: Lane) -> float:
    return BORROWED_SHARE if borrowed(prefs, lane) else USABLE_SHARE


def allowed(day: date, prefs: Prefs, hours: Iterable[Interval]) -> list[Interval]:
    """What is left of `hours` once the user's own limits for planning are kept to."""
    rules = prefs.rules
    if day.isoweekday() in rules.free_days:
        return []
    start = at(day, rules.not_before, prefs.tz) if rules.not_before else None
    late = rules.not_after
    # "Nothing after 1 AM" is about the night that follows this day.
    end = at(day + timedelta(days=late.hour < 4), late, prefs.tz) if late else None
    return [
        iv
        for h in hours
        if (iv := clip(h, max(h.start, start or h.start), min(h.end, end or h.end)))
    ]


def windows(day: date, prefs: Prefs, lane: Lane = WORK) -> list[Interval]:
    """The hours of `day` this kind of work may use. One job never lands in another job's hours."""
    hours = _windows(day, prefs, lane)
    return hours if lane.personal else allowed(day, prefs, hours)


def _windows(day: date, prefs: Prefs, lane: Lane) -> list[Interval]:
    if not prefs.frames:
        usual = window(day, prefs, lane.personal)
        return [usual] if usual else []
    kept = [iv for _, iv in _frames(day, prefs, "none")]
    jobs = [iv for f, iv in _frames(day, prefs, "own") if f.role != lane.role]
    jobs += [
        iv for f, iv in _frames(day, prefs, "none") if f.role
    ]  # classes, a shift on their feet
    awake = waking(day, prefs)
    rested = clip(awake, awake.start + WIND_DOWN, awake.end - WIND_DOWN)
    resting = day.isoweekday() in prefs.weekend_days and not prefs.work_on_weekends
    mine = [iv for f, iv in _frames(day, prefs, "own") if f.role == lane.role]
    away = [Interval(iv.start - AROUND_WORK, iv.end + AROUND_WORK) for iv in jobs]
    before = clip(awake, awake.start + GETTING_UP, at(day, time(12), prefs.tz))
    early = [before] if lane.early and before and not resting else []
    around_mine = [Interval(iv.start - AROUND_WORK, iv.start) for iv in mine]
    early = subtract(early, kept + away + around_mine)
    if lane.personal:
        return merge(early + subtract([rested] if rested else [], kept + jobs))
    has_hours = any(f.takes == "own" and f.role == lane.role for f in prefs.frames)
    out = merge(early + subtract(merge(mine), kept))
    if has_hours and not lane.stretch:
        return out
    if borrowed(prefs, lane):
        spare = [rested] if rested and not resting else []
        jobs = away
    else:
        spare = [iv for _, iv in _frames(day, prefs, "any")]
    return merge(out + subtract(merge(spare), kept + jobs))


def working_time(day: date, prefs: Prefs) -> list[Interval]:
    """Everything `day` offers for work, whichever job it is for."""
    if not prefs.frames:
        return windows(day, prefs)
    offered = [iv for _, iv in _frames(day, prefs, "own", "any")]
    kept = [iv for _, iv in _frames(day, prefs, "none")]
    return allowed(day, prefs, subtract(merge(offered), kept))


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
    lane: Lane = WORK,
) -> list[Interval]:
    """Open slots on `day` from `now` on, with `blocks` treated as taken."""
    return _open(windows(day, world.prefs, lane), day, world, now, blocks)


def room_for(
    world: World, now: datetime, span: Interval, blocks: Iterable[Block], lane: Lane
) -> bool:
    """Is all of `span` free, and in hours this kind of work may use?"""
    day = user_day(span.start, world.prefs)
    return any(slot.contains(span) for slot in free(day, world, now, blocks, lane))


def _open(
    base: Iterable[Interval], day: date, world: World, now: datetime, blocks: Iterable[Block]
) -> list[Interval]:
    ahead = [iv for b in base if (iv := clip(b, now, b.end))]
    if not ahead:
        return []
    busy = event_busy(world.events)
    busy += habit_busy(world.habits, day, world.prefs)
    busy += [b.interval for b in blocks]
    return subtract(ahead, busy)


def fixed_blocks(blocks: Iterable[Block]) -> list[Block]:
    """Blocks that count as taken whatever the planner thinks: locked, habit and leisure time."""
    return [b for b in blocks if b.status == "planned" and (b.locked or b.task_id is None)]


def day_capacity(day: date, world: World, now: datetime) -> dict[str, int]:
    """Minutes for the planner screen: total usable, already planned, and still open."""
    base = working_time(day, world.prefs)
    personal = not base
    base = base or windows(day, world.prefs, PERSONAL)
    if not base or base[-1].end <= now:
        return {"usable": 0, "planned": 0, "open": 0}
    slots = _open(base, day, world, now, fixed_blocks(world.blocks))
    usable = int(total(slots) * USABLE_SHARE)
    planned = 0
    for b in world.blocks:
        if b.status != "planned" or b.task_id is None:
            continue
        minutes = sum(
            inside.minutes for w in base if (inside := clip(b.interval, max(w.start, now), w.end))
        )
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
        self.now, self.world = now, world
        first = user_day(now, world.prefs)
        self._days = days_between(first, first + timedelta(days=horizon_days))
        self._taken = fixed_blocks(world.blocks)
        self._slots: dict[Lane, list[Interval]] = {}

    def _open(self, lane: Lane) -> list[Interval]:
        if lane not in self._slots:
            self._slots[lane] = [
                slot
                for day in self._days
                for slot in free(day, self.world, self.now, self._taken, lane)
            ]
        return self._slots[lane]

    def until(self, moment: datetime, lane: Lane = WORK, a_day: int | None = None) -> int:
        """`a_day`: at most this much of it on any one day."""
        days: dict[date, int] = {}
        for slot in self._open(lane):
            if slot.start >= moment:
                break
            day = user_day(slot.start, self.world.prefs)
            room = Interval(slot.start, min(slot.end, moment)).minutes
            days[day] = days.get(day, 0) + room
        part = share(self.world.prefs, lane)
        if a_day is None:
            return int(sum(days.values()) * part)
        ahead = (user_day(moment, self.world.prefs) - self._days[0]).days + 1
        seen = sum(min(a_day, int(room * part)) for room in days.values())
        # Beyond the days looked at, the ones after them are taken to be much the same.
        return int(seen * max(1.0, ahead / len(self._days)))


def nominal_day_minutes(prefs: Prefs) -> int:
    """A normal working day with nothing on it. Used to judge how tight a deadline is."""
    if prefs.frames:
        monday = date(2027, 1, 4)
        week = [total(working_time(monday + timedelta(days=i), prefs)) for i in range(7)]
        worked = [x for x in week if x]
        return max(60, int(sum(worked) / len(worked) * USABLE_SHARE)) if worked else 120
    minutes = (prefs.work_end.hour * 60 + prefs.work_end.minute) - (
        prefs.work_start.hour * 60 + prefs.work_start.minute
    )
    if minutes <= 0:
        minutes += 24 * 60
    return max(60, int(minutes * USABLE_SHARE))
