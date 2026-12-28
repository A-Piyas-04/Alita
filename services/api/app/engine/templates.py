"""Briefs and reviews without the model. Plain, correct and always available."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from .dates import minutes_text

KIND_WORDS = {
    "deadline_soon": "deadline",
    "deadline_at_risk": "deadline",
    "commitment_overdue": "promise",
    "follow_up_due": "follow-up",
    "conflict": "clash",
    "overload": "full day",
    "postponed": "postponed task",
    "blocking": "blocked task",
    "stale_goal": "goal",
    "contact_due": "keep-in-touch",
    "area_neglected": "balance",
}


def trim(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[: limit - 1].rstrip() + "…"


def _names(items: Sequence[str]) -> str:
    items = list(items)
    if len(items) <= 1:
        return "".join(items)
    return f"{', '.join(items[:-1])} and {items[-1]}"


def _count(n: int, one: str, many: str | None = None) -> str:
    return f"{n} {one if n == 1 else many or one + 's'}"


def morning(facts: Mapping[str, Any]) -> dict[str, str | None]:
    events = facts.get("events", [])
    risks = facts.get("risks", [])
    focus = facts.get("focus", [])
    if risks:
        headline = risks[0]["title"]
    elif events and events[0].get("fixed"):
        headline = f"{events[0]['title']} at {events[0]['time']} comes first"
    elif focus:
        headline = f"Start with {focus[0]['title']}"
    else:
        headline = "A light day"
    parts = []
    if risks:
        parts.append(risks[0]["body"])
    if events:
        parts.append(
            "On the calendar: " + _names([f"{e['title']} at {e['time']}" for e in events[:3]]) + "."
        )
    if focus:
        parts.append("Planned work: " + _names([f["title"] for f in focus[:3]]) + ".")
    free = facts.get("free_minutes", 0)
    if not events and not focus and not risks:
        parts.append("Nothing is planned. Enjoy the room, or tell me what's on your plate.")
    elif free >= 60:
        parts.append(f"That leaves about {minutes_text(free)} open.")
    suggestion = None
    if len(risks) > 1:
        suggestion = risks[1]["body"]
    elif facts.get("overdue"):
        suggestion = f"Decide what to do with {facts['overdue'][0]['title']}."
    return {
        "headline": trim(headline, 60),
        "body": " ".join(parts),
        "suggestion": suggestion,
    }


def evening(facts: Mapping[str, Any]) -> dict[str, Any]:
    done = facts.get("done", [])
    unknown = facts.get("unknown", [])
    moved = facts.get("moved", [])
    parts = []
    if done:
        headline = f"{_count(len(done), 'thing')} done today"
        parts.append("Finished: " + _names([d["title"] for d in done[:3]]) + ".")
    else:
        headline = "That's the day"
    if moved:
        parts.append("Moved: " + _names([f"{m['title']} to {m['to']}" for m in moved[:3]]) + ".")
    tomorrow = facts.get("tomorrow", [])
    if tomorrow:
        parts.append(f"Tomorrow starts with {tomorrow[0]['title']} at {tomorrow[0]['time']}.")
    if not parts:
        parts.append("Nothing needs you tonight.")
    questions = [f"Did you get to {u['title']}?" for u in unknown[:2]]
    return {"headline": headline, "body": " ".join(parts), "questions": questions}


def weekly(facts: Mapping[str, Any]) -> dict[str, Any]:
    done = facts.get("done_count", 0)
    slipped = facts.get("postponed", [])
    kept = facts.get("commitments_kept", 0)
    parts = [f"You finished {_count(done, 'task')} this week."]
    if kept:
        parts.append(f"{_count(kept, 'promise')} kept.")
    if slipped:
        parts.append("Still slipping: " + _names([s["title"] for s in slipped[:3]]) + ".")
    quiet = facts.get("stale_goals", [])
    if quiet:
        parts.append("Quiet goals: " + _names([g["title"] for g in quiet[:2]]) + ".")
    lowered = facts.get("lowered_kinds", [])
    if lowered:
        parts.append(
            "You kept dismissing "
            + _names(list(dict.fromkeys(KIND_WORDS.get(k, k) for k in lowered)))
            + " reminders, so I'll raise those less."
        )
    patterns = []
    learned = facts.get("estimate")
    if learned and learned.get("samples", 0) >= 5 and learned.get("multiplier", 1) > 1.1:
        percent = round((learned["multiplier"] - 1) * 100)
        patterns.append(
            f"Things take you about {percent}% longer than you expect "
            f"({learned['samples']} finished tasks)."
        )
    focus = [f["title"] for f in facts.get("next_focus", [])[:3]]
    return {
        "headline": "Your week in short",
        "body": " ".join(parts),
        "patterns": patterns,
        "next_week_focus": focus,
        "profile_changes": [],
    }


def queued_reply(reset_text: str | None) -> str:
    when = f" until {reset_text}" if reset_text else " for the moment"
    return f"I've saved that. I'm out of thinking time{when}, and I'll handle it then."


OFFLINE_REPLY = (
    "I've saved that. I can't reach my thinking right now, so I'll answer as soon as I can."
)
