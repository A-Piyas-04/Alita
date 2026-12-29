"""What the user wrote for the planning agent, turned into limits the scheduler keeps to.

Only plain, common wishes are understood. Whatever isn't stays advice for the model, and the
Agents screen shows which is which, so nobody believes a rule holds when it doesn't.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, replace
from datetime import time

from .dates import minutes_text
from .types import PlanRules

DAY_NAMES = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
_DAY = r"(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekends?"
_CLOCK = r"(?P<h>\d{1,2})(?:[:.](?P<m>\d{2}))?\s*(?P<ap>am|pm|a\.m\.|p\.m\.)?(?!\s*(?:min|h\b|hour|%))"
_LENGTH = r"(?P<n>\d{1,3}(?:\.\d)?)[\s-]*(?P<u>minutes?|mins?|m|hours?|hrs?|h)\b"
_WORK = r"(?:work|tasks?|plan(?:ned)?|schedul\w*|anything|sessions?|blocks?|focus|start)"

BEFORE = re.compile(
    rf"\b(?:no|nothing|not|never|don'?t|avoid)\b[^.;\n]{{0,40}}?\b(?:before|until|earlier than)\s+{_CLOCK}",
    re.I,
)
START = re.compile(rf"\b(?:start|begin)\b[^.;\n]{{0,20}}?\b(?:at|after|from)\s+{_CLOCK}", re.I)
AFTER = re.compile(
    rf"\b(?:no|nothing|not|never|don'?t|avoid)\b[^.;\n]{{0,40}}?\b(?:after|past|later than)\s+{_CLOCK}",
    re.I,
)
STOP = re.compile(rf"\b(?:stop|finish|end|done)\b[^.;\n]{{0,20}}?\b(?:by|at|before)\s+{_CLOCK}", re.I)
BREAK = re.compile(
    rf"\b(?:{_LENGTH}[^.;\n]{{0,15}}\b(?:breaks?|gaps?|pauses?|rest)\b"
    rf"|(?:breaks?|gaps?|pauses?|rest)\b[^.;\n]{{0,15}}?(?P<n2>\d{{1,3}})\s*(?P<u2>minutes?|mins?|hours?|h)\b"
    rf"|(?P<n3>\d{{1,3}})\s*(?P<u3>minutes?|mins?|hours?|h)\b\s+(?:between|apart))",
    re.I,
)
LONGEST = re.compile(
    rf"\b(?:sessions?|blocks?|sittings?|at a time|in a row|at once|chunks?)\b", re.I
)
A_DAY = re.compile(r"\b(?:a|per|each|every)\s+day\b|\bdaily\b", re.I)
AT_MOST = re.compile(
    rf"\b(?:max(?:imum)?|at most|no more than|not more than|under|up to|no longer than"
    rf"|not longer than|limit(?:ed)?(?: to)?|only)\b[^.;\n]{{0,15}}?{_LENGTH}",
    re.I,
)
PLAIN = re.compile(rf"\b{_LENGTH}\s*(?:sessions?|blocks?|sittings?|chunks?)\b", re.I)
FREE = re.compile(
    rf"\b(?:keep|leave|protect)\b[^.;\n]{{0,15}}?(?P<d1>(?:{_DAY})(?:(?:,|\s+and|\s*&)\s*(?:{_DAY}))*)"
    rf"[^.;\n]{{0,12}}?\b(?:free|empty|clear|open|off)\b"
    rf"|\b(?:no|nothing|not|never|don'?t)\b[^.;\n]{{0,30}}?\bon\s+(?P<d2>(?:{_DAY})(?:(?:,|\s+(?:and|or)|\s*&)\s*(?:{_DAY}))*)",
    re.I,
)
PART = re.compile(r"\b(?:morning|afternoon|evening|night)s?\b", re.I)


@dataclass(frozen=True, slots=True)
class Understood:
    rules: PlanRules
    lines: tuple[str, ...]  # each rule in words, for the user


def _clock(m: re.Match[str], evening: bool) -> time | None:
    hour, minute = int(m["h"]), int(m["m"] or 0)
    half = (m["ap"] or "").lower()[:1]
    if half == "p" and hour < 12:
        hour += 12
    elif half == "a" and hour == 12:
        hour = 0
    elif not half and evening and 1 <= hour <= 11:
        hour += 12  # "nothing after 9" is about the evening
    if hour > 24 or minute > 59 or (hour == 24 and minute):
        return None
    return time(hour % 24, minute)


def _minutes(n: str, unit: str) -> int:
    return round(float(n) * (60 if unit.lower().startswith("h") else 1))


def _days(text: str) -> frozenset[int]:
    low = text.lower()
    out = {i for i, name in enumerate(DAY_NAMES, 1) if name in low}
    return frozenset(out | ({6, 7} if "weekend" in low else set()))


def _said(clock: time) -> str:
    hour = clock.hour % 12 or 12
    half = "AM" if clock.hour < 12 else "PM"
    return f"{hour}:{clock.minute:02d} {half}" if clock.minute else f"{hour} {half}"


def read(text: str | None) -> Understood:
    """Reads the instructions sentence by sentence. A wish with a weekday or a part of the day in
    it that the scheduler can't hold is left alone, not half understood."""
    rules, lines = PlanRules(), []
    for part in re.split(r"[.;\n]+(?!\d)", text or ""):
        said = part.strip()
        if not said:
            continue
        free = FREE.search(said)
        if free and not PART.search(said):
            days = _days(free["d1"] or free["d2"])
            # "Nothing after 6 on Fridays" isn't a free Friday.
            if days and not re.search(r"\b(?:before|after|until|past)\b", said, re.I):
                rules = replace(rules, free_days=rules.free_days | days)
                names = " and ".join(DAY_NAMES[d - 1].capitalize() + "s" for d in sorted(days))
                lines.append(f"{names} stay free")
                continue
        if _days(said):
            continue
        if m := BEFORE.search(said) or START.search(said):
            clock = _clock(m, evening=False)
            if clock and clock.hour < 18:
                rules = replace(rules, not_before=clock)
                lines.append(f"Nothing before {_said(clock)}")
        if m := AFTER.search(said) or STOP.search(said):
            clock = _clock(m, evening=True)
            if clock and (clock.hour >= 12 or clock.hour < 4):
                rules = replace(rules, not_after=clock)
                lines.append(f"Nothing after {_said(clock)}")
        if m := BREAK.search(said):
            n, u = (m["n"], m["u"]) if m["n"] else (m["n2"] or m["n3"], m["u2"] or m["u3"])
            gap = _minutes(n, u)
            if 5 <= gap <= 120:
                rules = replace(rules, gap=gap)
                lines.append(f"{minutes_text(gap)} between sessions")
                continue
        most = AT_MOST.search(said)
        if most and A_DAY.search(said):
            total = _minutes(most["n"], most["u"])
            if 30 <= total <= 960:
                rules = replace(rules, most_a_day=total)
                lines.append(f"At most {minutes_text(total)} of planned work a day")
        elif m := (most if most and LONGEST.search(said) else PLAIN.search(said)):
            longest = _minutes(m["n"], m["u"])
            if 25 <= longest <= 240:
                rules = replace(rules, longest=longest)
                lines.append(f"Sessions of at most {minutes_text(longest)}")
    return Understood(rules, tuple(dict.fromkeys(lines)))
