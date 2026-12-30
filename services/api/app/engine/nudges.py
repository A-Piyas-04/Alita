"""Which insights may interrupt the user, and when. Everything else waits on Today."""

from __future__ import annotations

import re
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Literal

from .dates import in_daily_window, next_occurrence

URGENT_EXTRA = 3
SAME_SUBJECT = timedelta(hours=12)
BATCH_WINDOW = timedelta(minutes=10)
BRIEF_WAIT = 120  # minutes
BRIEF_DONE = 5
# "Time for X" and "how did it go?" were asked for by planning the day. They have their own
# allowance, so a full day doesn't use up the room for real news, and the other way round.
FOLLOW_UPS = frozenset({"work_reminder", "check_in"})
FOLLOW_UP_MAX = {"light": 4, "steady": 8, "close": 20}
# Things the user asked for by name or by asking a question. A limit on interruptions is about
# what she brings up herself, so it never swallows one of these, and they don't use it up.
REQUESTED = frozenset(
    {
        *("reminder", "event_reminder", "decision_reminder", "chat_reply", "research_done"),
        *("work_done", "work_ask"),
    }
)
# "Remind me at eleven" names its own moment. Quiet hours and pauses are for everything else.
EXACT = frozenset({"reminder"})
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
    after_brief: time | None = None  # the morning brief speaks first
    follow_up: str = "close"
    focus_until: datetime | None = None  # only what can't wait, and what they asked for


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
    kind: str = ""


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


def after_brief(quiet_end: time, briefing: time) -> time | None:
    """When the brief comes soon after waking, other news waits until it has been told."""
    wake, brief = (t.hour * 60 + t.minute for t in (quiet_end, briefing))
    if not wake <= brief <= wake + BRIEF_WAIT:
        return None
    done = brief + BRIEF_DONE
    return time(done // 60 % 24, done % 60)


def judge(c: Candidate, prefs: NudgePrefs, sent_today: Collection[Sent], now: datetime) -> Ruling:
    if c.kind in EXACT:
        return Ruling("send")
    if c.agent in prefs.off_agents:
        return Ruling("drop", "agent_off")
    if c.kind in prefs.off_kinds:
        return Ruling("drop", "type_off")
    if c.severity == "low":
        return Ruling("drop", "low_severity")
    if prefs.paused_until is not None and now < prefs.paused_until:
        return Ruling("hold", "paused", prefs.paused_until)
    urgent = c.severity == "urgent"
    focused = prefs.focus_until is not None and now < prefs.focus_until
    if focused and not urgent and c.kind not in REQUESTED:
        return Ruling("hold", "focus", prefs.focus_until)
    if in_daily_window(now, prefs.quiet_start, prefs.quiet_end, prefs.tz):
        morning = next_occurrence(prefs.quiet_end, prefs.tz, now)
        cannot_wait = urgent and c.acts_before is not None and now < c.acts_before <= morning
        if not cannot_wait:
            return Ruling("hold", "quiet_hours", morning)
    if prefs.after_brief and in_daily_window(now, prefs.quiet_end, prefs.after_brief, prefs.tz):
        told = next_occurrence(prefs.after_brief, prefs.tz, now)
        if not (urgent and c.acts_before is not None and now < c.acts_before <= told):
            return Ruling("hold", "brief_first", told)
    if c.kind in FOLLOW_UPS:
        used = sum(s.kind in FOLLOW_UPS for s in sent_today)
        full = used >= FOLLOW_UP_MAX[prefs.follow_up]
        return Ruling("drop", "daily_cap") if full else Ruling("send")
    if c.kind in REQUESTED:
        return Ruling("send")
    sent_today = [s for s in sent_today if s.kind not in FOLLOW_UPS | REQUESTED]
    if c.subject and any(s.subject == c.subject and now - s.at < SAME_SUBJECT for s in sent_today):
        return Ruling("drop", "same_subject")
    extras = max(0, len(sent_today) - prefs.max_daily)
    if len(sent_today) >= prefs.max_daily and (not urgent or extras >= URGENT_EXTRA):
        return Ruling("drop", "daily_cap")
    return Ruling("send")


def names(title: str, text: str) -> bool:
    """Whether `text` already tells the user about the thing `title` is about."""
    said = set(re.findall(r"\w{4,}", text.lower()))
    words = set(re.findall(r"\w{4,}", title.lower()))
    return bool(words) and len(words & said) * 2 > len(words)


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
