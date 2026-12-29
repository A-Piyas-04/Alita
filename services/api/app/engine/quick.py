"""Questions and orders so plain that code answers them, at once and without a model.

Only whole sentences count. Anything with a bit more in it goes to ALITA herself.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Literal

from .dates import at as at_clock
from .dates import in_daily_window, to_local, user_day
from .types import Prefs

What = Literal["next", "today", "tomorrow", "week", "free", "undo", "remind"]
Repeat = Literal["none", "daily", "weekdays", "weekly"]


@dataclass(frozen=True, slots=True)
class Quick:
    what: What
    text: str = ""  # what to be reminded of
    at: datetime | None = None
    repeat: Repeat = "none"


POLITE = re.compile(
    r"^(?:(?:hey|hi|ok(?:ay)?|so|please|alita)[\s,]+)+|[\s,]+(?:please|alita|thanks|thank you)$",
    re.IGNORECASE,
)
MY = r"(?:my |the )?"
DAY = r"(?:day|schedule|plan|agenda|calendar)"
WAYS: tuple[tuple[What, re.Pattern[str]], ...] = (
    ("next", re.compile(r"(?:what(?:'s| is|s)|what do i have) (?:up )?next(?: up)?(?: for me)?")),
    (
        "today",
        re.compile(
            rf"(?:what(?:'s| is|s) (?:on )?(?:{MY}{DAY} )?(?:for )?today"
            rf"|what do i have (?:on )?today|show(?: me)? {MY}(?:{DAY}|today)(?: today)?"
            rf"|how does {MY}(?:{DAY}|today) look(?: like)?(?: today)?"
            rf"|what does {MY}{DAY} look like(?: today)?|how(?:'s| is) {MY}{DAY}(?: today)?)"
        ),
    ),
    (
        "tomorrow",
        re.compile(
            rf"(?:what(?:'s| is|s) (?:on )?(?:{MY}{DAY} )?(?:for )?tomorrow"
            rf"|what do i have (?:on )?tomorrow|show(?: me)? (?:{MY}{DAY} )?(?:for )?tomorrow"
            rf"|how does (?:{MY}{DAY} )?(?:for )?tomorrow look(?: like)?"
            rf"|how does {MY}{DAY} look tomorrow|what does (?:{MY}{DAY} look like )?tomorrow"
            rf"(?: look like)?|how(?:'s| is) {MY}{DAY} tomorrow)"
        ),
    ),
    (
        "week",
        re.compile(
            rf"(?:(?:show(?: me)?|what(?:'s| is|s) on) {MY}(?:this )?week"
            rf"|how does {MY}week look(?: like)?|what does {MY}week look like"
            rf"|how(?:'s| is) {MY}week)"
        ),
    ),
    (
        "free",
        re.compile(
            r"(?:how much (?:free )?time do i have(?: left)?(?: free)?(?: today)?"
            r"|am i free(?: today| now)?|do i have (?:any )?(?:free )?time(?: today| left)*)"
        ),
    ),
    ("undo", re.compile(r"undo(?: that| it| this| the last (?:one|thing|change))?")),
)

NUMBERS = {
    **{"a": 1, "an": 1, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "ten": 10},
    **{"fifteen": 15, "twenty": 20, "thirty": 30, "half an": 30},
}
CLOCK = r"(?P<h>\d{1,2})(?:[:.](?P<m>\d{2}))?\s*(?P<ap>a\.?m\.?|p\.?m\.?)?"
EVERY = r"(?P<every>every ?day|daily|every (?:weekday|working day)|every week)"
WHEN = (
    rf"(?:in (?P<n>\d{{1,3}}|{'|'.join(NUMBERS)}) (?P<unit>min(?:ute)?s?|hours?)"
    rf"|(?:(?P<day>today|tomorrow|tonight) )?at {CLOCK}(?: (?P<day2>today|tomorrow|tonight))?"
    rf"(?: {EVERY})?)"
)
ABOUT = r"(?:to|about|that) (?P<text>.+?)"
REMIND = (
    re.compile(rf"remind me {WHEN},? {ABOUT}", re.IGNORECASE),
    re.compile(rf"remind me {ABOUT} {WHEN}", re.IGNORECASE),
)
# "Remind me to call Sam and to buy milk at 5" is two things, and needs a head.
SEVERAL = re.compile(r"\b(?:and|then|unless|if|before|after|when|but)\b", re.IGNORECASE)
LONGEST = 120


YES = re.compile(
    r"(?:yes|yeah|yep|sure|ok(?:ay)?|fine|perfect|great)?[\s,]*"
    r"(?:(?:please )?(?:do (?:it|that|so)|go (?:ahead|for it)|approve(?:d| (?:it|that|this))?"
    r"|make it so|sounds good|that's (?:fine|right|ok|okay|good))|yes(?: please)?|yeah|yep)",
)
NO = re.compile(
    r"(?:no|nope|nah)?[\s,]*(?:(?:please )?(?:don't(?: do (?:it|that))?|do not(?: do (?:it|that))?"
    r"|leave it(?: (?:as it is|alone))?|reject(?: (?:it|that|this))?|cancel that|rather not)"
    r"|no(?: thanks| thank you)?|nope|nah)",
)


def consent(message: str) -> Literal["yes", "no"] | None:
    """A whole sentence that can only be a yes or a no. "Yes, but on Friday" needs a head."""
    text = " ".join(message.split())
    if len(text) > 40:
        return None
    plain = POLITE.sub("", text.strip(" .!")).strip(" .!,").lower().replace("’", "'")
    if YES.fullmatch(plain):
        return "yes"
    return "no" if NO.fullmatch(plain) else None


def read(message: str, now: datetime, prefs: Prefs) -> Quick | None:
    text = " ".join(message.split())
    if len(text) > LONGEST:
        return None
    text = POLITE.sub("", POLITE.sub("", text.strip(" .!?"))).strip(" .!?,")
    plain = text.lower().replace("’", "'")
    for what, way in WAYS:
        if way.fullmatch(plain):
            return Quick(what)
    for pattern in REMIND:
        found = pattern.fullmatch(text.replace("’", "'"))
        if found:
            return _reminder(found, now, prefs)
    return None


def _reminder(found: re.Match[str], now: datetime, prefs: Prefs) -> Quick | None:
    said = found["text"].strip()
    if SEVERAL.search(said) or re.search(r"\b(?:today|tomorrow|tonight|\w+day)\b", said, re.I):
        return None
    if found["unit"]:
        n = found["n"].lower()
        count = int(n) if n.isdigit() else NUMBERS[n]
        if n == "half an":
            step = timedelta(minutes=30)
        else:
            step = timedelta(hours=count) if found["unit"].startswith("h") else timedelta()
            step = step or timedelta(minutes=count)
        return Quick("remind", _clean(said), now + step) if count else None
    moment = _clock(found, now, prefs)
    if moment is None:
        return None
    every = (found["every"] or "").lower()
    repeat: Repeat = "none"
    if every:
        week = "weekday" in every or "working" in every
        repeat = "weekdays" if week else "weekly" if "week" in every else "daily"
    return Quick("remind", _clean(said), moment, repeat)


def _clean(text: str) -> str:
    text = re.sub(r"\bmy\b", "your", text.strip(" .,!?"), flags=re.IGNORECASE)
    return text[:1].upper() + text[1:]


def _clock(found: re.Match[str], now: datetime, prefs: Prefs) -> datetime | None:
    hour, minute = int(found["h"]), int(found["m"] or 0)
    half = (found["ap"] or "").lower().replace(".", "")
    if hour > 23 or minute > 59 or (half and not 1 <= hour <= 12):
        return None
    if half:
        hours = [hour % 12 + (12 if half == "pm" else 0)]
    elif hour > 12 or hour == 0 or (found["m"] and found["h"].startswith("0")):
        hours = [hour]
    else:
        hours = [hour % 12, hour % 12 + 12]
    word = (found["day"] or found["day2"] or "").lower()
    first = user_day(now, prefs) if word else to_local(now, prefs.tz).date()
    if word == "tonight":
        hours = [h for h in hours if h >= 17] or hours
    days = [first + timedelta(days=1)] if word == "tomorrow" else [first]
    if not word:
        days.append(first + timedelta(days=1))
    ahead = [m for d in days for h in hours if (m := at_clock(d, time(h, minute), prefs.tz)) > now]
    awake = [
        m for m in ahead if not in_daily_window(m, prefs.sleep_start, prefs.sleep_end, prefs.tz)
    ]
    # "At five" is the one they are awake for. Someone who says "at 5 AM" means it.
    return min(awake or ahead, default=None)


def following(at: datetime, repeat: str, tz: str, now: datetime) -> datetime | None:
    """When a repeated reminder comes next: the same time on the clock, whatever the season."""
    if repeat not in ("daily", "weekdays", "weekly"):
        return None
    local = to_local(at, tz)
    day = local.date()
    while True:
        day += timedelta(days=7 if repeat == "weekly" else 1)
        if repeat == "weekdays" and day.isoweekday() > 5:
            continue
        moment = at_clock(day, local.time(), tz)
        if moment > now:
            return moment
