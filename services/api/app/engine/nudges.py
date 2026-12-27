"""Which insights may interrupt the user, and when. Everything else waits on Today."""

from __future__ import annotations

from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Literal

from .dates import in_daily_window, next_occurrence

URGENT_EXTRA = 3
SAME_SUBJECT = timedelta(hours=12)
BATCH_WINDOW = timedelta(minutes=10)
LOWER = {"urgent": "normal", "normal": "low", "low": "low"}


@dataclass(frozen=True, slots=True)
class NudgePrefs:
    tz: str
    quiet_start: time
    quiet_end: time
    max_daily: int
    paused_until: datetime | None = None
    off_kinds: frozenset[str] = frozenset()
    off_agents: frozenset[str] = frozenset()


@dataclass(frozen=True, slots=True)
class Candidate:
    kind: str
    agent: str
    severity: str
    subject: str | None  # the entity it is about
    acts_before: datetime | None = None  # when it stops being useful


@dataclass(frozen=True, slots=True)
class Sent:
    """A notification that already went out."""

    at: datetime
    urgent: bool
    subject: str | None


@dataclass(frozen=True, slots=True)
class Ruling:
    action: Literal["send", "hold", "drop"]
    reason: str | None = None
    until: datetime | None = None


def effective_severity(severity: str, last_outcomes: Sequence[str]) -> str:
    """Three dismissals in a row mean this kind is less welcome than we thought."""
    recent = list(last_outcomes)[:3]
    if len(recent) == 3 and all(o == "dismissed" for o in recent):
        return LOWER[severity]
    return severity


def judge(c: Candidate, prefs: NudgePrefs, sent_today: Collection[Sent], now: datetime) -> Ruling:
    if c.agent in prefs.off_agents:
        return Ruling("drop", "agent_off")
    if c.kind in prefs.off_kinds:
        return Ruling("drop", "type_off")
    if c.severity == "low":
        return Ruling("drop", "low_severity")
    if prefs.paused_until is not None and now < prefs.paused_until:
        return Ruling("hold", "paused", prefs.paused_until)
    urgent = c.severity == "urgent"
    if in_daily_window(now, prefs.quiet_start, prefs.quiet_end, prefs.tz):
        morning = next_occurrence(prefs.quiet_end, prefs.tz, now)
        cannot_wait = urgent and c.acts_before is not None and now < c.acts_before <= morning
        if not cannot_wait:
            return Ruling("hold", "quiet_hours", morning)
    if c.subject and any(s.subject == c.subject and now - s.at < SAME_SUBJECT for s in sent_today):
        return Ruling("drop", "same_subject")
    extras = max(0, len(sent_today) - prefs.max_daily)
    if len(sent_today) >= prefs.max_daily and (not urgent or extras >= URGENT_EXTRA):
        return Ruling("drop", "daily_cap")
    return Ruling("send")


def batch(titles: Sequence[tuple[str, str]]) -> tuple[str, str]:
    """Several nudges that fell due together become one."""
    if len(titles) == 1:
        return titles[0]
    first = titles[0][0]
    others = len(titles) - 1
    return (
        f"{first}, and {others} more",
        " ".join(f"{t.rstrip('.')}." for t, _ in titles[:4]),
    )
