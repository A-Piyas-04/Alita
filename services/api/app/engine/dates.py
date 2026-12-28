"""Local wall-clock time in, UTC out, and words for dates."""

from __future__ import annotations

import re
from collections.abc import Iterable
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from .types import Prefs

LOCAL_DT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$")
DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
END_OF_DAY = time(23, 59)
LATEST_DAY_START = time(4)
MAX_YEARS_AHEAD = 10


class BadDate(ValueError):
    """The text isn't a usable date for this user right now."""


def zone(tz: str) -> ZoneInfo:
    return ZoneInfo(tz)


def is_timezone(tz: str) -> bool:
    try:
        ZoneInfo(tz)
    except Exception:
        return False
    return True


def to_utc(local: datetime, tz: str) -> datetime:
    """Naive wall-clock time to UTC.

    fold=0 gives the behaviour we want twice over: a repeated hour takes the first
    occurrence, and a skipped hour lands the same distance after the gap.
    """
    if local.tzinfo is not None:
        raise ValueError("expected a naive local datetime")
    return local.replace(tzinfo=ZoneInfo(tz), fold=0).astimezone(UTC)


def to_local(moment: datetime, tz: str) -> datetime:
    return moment.astimezone(ZoneInfo(tz))


def at(day: date, clock: time, tz: str) -> datetime:
    return to_utc(datetime.combine(day, clock.replace(tzinfo=None)), tz)


def parse_local(text: str, tz: str) -> datetime:
    """'YYYY-MM-DDTHH:MM' in the user's zone to UTC."""
    if not LOCAL_DT.match(text):
        raise BadDate(f"'{text}' is not YYYY-MM-DDTHH:MM")
    try:
        return to_utc(datetime.fromisoformat(text), tz)
    except (ValueError, OverflowError) as exc:
        raise BadDate(f"'{text}' is not a real date") from exc


def parse_future(
    text: str, tz: str, now: datetime, grace: timedelta = timedelta(minutes=5)
) -> datetime:
    moment = parse_local(text, tz)
    if moment < now - grace:
        raise BadDate(f"'{text}' has already passed")
    if moment > now + timedelta(days=366 * MAX_YEARS_AHEAD):
        raise BadDate(f"'{text}' is too far ahead")
    return moment


def end_of_day(day: date, tz: str) -> datetime:
    return at(day, END_OF_DAY, tz)


def user_day(now: datetime, prefs: Prefs) -> date:
    """The day the user feels they are in. 01:30 at night still belongs to the evening before."""
    local = to_local(now, prefs.tz)
    starts = min(prefs.sleep_end, LATEST_DAY_START)
    return local.date() - timedelta(days=1) if local.time() < starts else local.date()


def next_round_hour(moment: datetime) -> datetime:
    """The next full hour, always leaving some air after `moment`."""
    return moment.replace(minute=0, second=0, microsecond=0) + timedelta(hours=1)


def next_occurrence(clock: time, tz: str, after: datetime, dow: int | None = None) -> datetime:
    """The first `clock` (on ISO weekday `dow`, if given) strictly after `after`."""
    day = to_local(after, tz).date()
    for offset in range(9):
        candidate_day = day + timedelta(days=offset)
        if dow is not None and candidate_day.isoweekday() != dow:
            continue
        candidate = at(candidate_day, clock, tz)
        if candidate > after:
            return candidate
    raise AssertionError("a weekday always comes round within nine days")


def in_daily_window(moment: datetime, start: time, end: time, tz: str) -> bool:
    """Is the local clock inside [start, end)? The window may cross midnight."""
    clock = to_local(moment, tz).time()
    if start == end:
        return False
    if start < end:
        return start <= clock < end
    return clock >= start or clock < end


def clock_text(moment: datetime, tz: str) -> str:
    local = to_local(moment, tz)
    hour = local.hour % 12 or 12
    suffix = "AM" if local.hour < 12 else "PM"
    return f"{hour} {suffix}" if local.minute == 0 else f"{hour}:{local.minute:02d} {suffix}"


def days_text(days: Iterable[int]) -> str:
    """'Sun to Thu', 'Mon, Wed' or 'every day', from ISO weekdays."""
    known = sorted(set(days))
    if len(known) == 7:
        return "every day"
    first = next((d for d in known if (d - 2) % 7 + 1 not in known), None)
    run = [(first - 1 + i) % 7 + 1 for i in range(len(known))] if first else []
    if len(known) >= 3 and set(run) == set(known):
        return f"{DAYS[run[0] - 1]} to {DAYS[run[-1] - 1]}"
    return ", ".join(DAYS[d - 1] for d in known)


def day_text(moment: datetime, now: datetime, prefs: Prefs) -> str:
    day = to_local(moment, prefs.tz).date()
    today = user_day(now, prefs)
    gap = (day - today).days
    if gap == 0:
        return "today"
    if gap == 1:
        return "tomorrow"
    if gap == -1:
        return "yesterday"
    if 1 < gap < 7:
        return day.strftime("%A")
    return f"{day.day} {day.strftime('%B')}"


def when_text(moment: datetime, now: datetime, prefs: Prefs) -> str:
    """'tomorrow at 6 PM', or just 'tomorrow' for an end-of-day deadline."""
    words = day_text(moment, now, prefs)
    if to_local(moment, prefs.tz).time().replace(second=0, microsecond=0) == END_OF_DAY:
        return words
    return f"{words} at {clock_text(moment, prefs.tz)}"


def minutes_text(minutes: int) -> str:
    if minutes < 60:
        return f"{minutes} min"
    hours, rest = divmod(minutes, 60)
    return f"{hours} h" if rest == 0 else f"{hours} h {rest} min"
