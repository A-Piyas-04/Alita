"""When something that comes back comes back next. Pure, and exact across clock changes."""

from __future__ import annotations

from calendar import monthrange
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from typing import Any, Literal

from .dates import at, clock_text, days_text, to_local

Every = Literal["day", "week", "month"]


@dataclass(frozen=True, slots=True)
class Cadence:
    every: Every
    at: time
    days: frozenset[int] = frozenset()  # 1 Monday .. 7 Sunday, for week
    month_day: int = 1  # for month. The 31st is the last day where there is none

    def on(self, day: date) -> bool:
        if self.every == "week":
            return day.isoweekday() in self.days
        if self.every == "month":
            return day.day == min(self.month_day, monthrange(day.year, day.month)[1])
        return True

    def stored(self) -> dict[str, Any]:
        return {
            "every": self.every,
            "at": f"{self.at:%H:%M}",
            "days": sorted(self.days),
            "month_day": self.month_day,
        }


def read(stored: dict[str, Any]) -> Cadence:
    hour, minute = map(int, stored["at"].split(":")[:2])
    return Cadence(
        stored["every"],
        time(hour, minute),
        frozenset(stored.get("days") or ()),
        stored.get("month_day") or 1,
    )


def next_run(c: Cadence, after: datetime, tz: str) -> datetime:
    """The first moment later than `after`. A week without days counts as every day of it."""
    if c.every == "week" and not c.days:
        c = Cadence("day", c.at)
    day = to_local(after, tz).date()
    for i in range(63):
        found = at(day + timedelta(days=i), c.at, tz)
        if c.on(day + timedelta(days=i)) and found > after:
            return found
    raise ValueError("a cadence that never comes")


def words(c: Cadence, tz: str) -> str:
    """'Every Monday at 8 AM', 'every day at 7:30 AM', 'on the 1st of every month at 9 AM'."""
    clock = clock_text(at(date(2026, 1, 5), c.at, tz), tz)
    if c.every == "month":
        last = (
            "th"
            if 10 < c.month_day % 100 < 14
            else {1: "st", 2: "nd", 3: "rd"}.get(c.month_day % 10, "th")
        )
        return f"on the {c.month_day}{last} of every month at {clock}"
    if c.every == "week" and len(c.days) == 1:
        return f"every {date(2026, 1, 4 + min(c.days)):%A} at {clock}"
    if c.every == "week" and 0 < len(c.days) < 7:
        return f"{days_text(c.days)} at {clock}"
    return f"every day at {clock}"
