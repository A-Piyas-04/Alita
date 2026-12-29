"""What a conversation is about right now, so "that one" and "back to the other thing" have a
meaning, and whether what was said may change anything at all."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any, Literal

TOPICS = 5
THINGS = 8
FADES = timedelta(hours=12)

# Thinking out loud. Whatever the model makes of it, nothing in the user's life moves.
SUPPOSING = re.compile(
    r"^(?:(?:so|and|ok(?:ay)?|hm+|well|alita|hey)[\s,.]+)*"
    r"(?:what if|what would happen if|suppose|supposing|imagine|hypothetically"
    r"|let'?s (?:say|imagine|pretend)|if i (?:were to|was to|hypothetically))\b"
    r"|\b(?:hypothetically|just (?:thinking|wondering) (?:out loud|aloud)"
    r"|(?:don'?t|do not|without) chang(?:e|ing) anything)\b",
    re.IGNORECASE,
)
Gate = Literal["open", "talk", "closed"]


def gate(intent: str, message: str) -> Gate:
    """closed: nothing changes. talk: nothing new lands on a list, what is there may be updated."""
    if intent == "hypothetical" or SUPPOSING.search(message):
        return "closed"
    return "talk" if intent == "talk" else "open"


@dataclass(frozen=True, slots=True)
class Topic:
    name: str
    at: datetime


@dataclass(frozen=True, slots=True)
class Thing:
    kind: str
    id: str
    title: str
    at: datetime


@dataclass(frozen=True, slots=True)
class State:
    topics: tuple[Topic, ...] = field(default_factory=tuple)  # the present one first
    things: tuple[Thing, ...] = field(default_factory=tuple)  # the last one mentioned first

    @property
    def topic(self) -> str | None:
        return self.topics[0].name if self.topics else None

    @property
    def left_open(self) -> tuple[str, ...]:
        return tuple(t.name for t in self.topics[1:])

    def dump(self) -> dict[str, Any]:
        return {
            "topics": [{"name": t.name, "at": t.at.isoformat()} for t in self.topics],
            "things": [
                {"kind": t.kind, "id": t.id, "title": t.title, "at": t.at.isoformat()}
                for t in self.things
            ],
        }


def load(raw: Mapping[str, Any] | None, now: datetime) -> State:
    """What is still fresh. After half a day a conversation starts with a clear head."""
    since = now - FADES
    try:
        topics = [
            Topic(str(t["name"]), datetime.fromisoformat(t["at"]))
            for t in (raw or {}).get("topics", [])
        ]
        things = [
            Thing(str(t["kind"]), str(t["id"]), str(t["title"]), datetime.fromisoformat(t["at"]))
            for t in (raw or {}).get("things", [])
        ]
    except (KeyError, TypeError, ValueError):
        return State()
    return State(tuple(t for t in topics if t.at > since), tuple(t for t in things if t.at > since))


def advance(
    state: State, now: datetime, topic: str | None, touched: Sequence[tuple[str, str, str]]
) -> State:
    """`touched` is (kind, id, title), the most important first."""
    topics = state.topics
    name = " ".join((topic or "").split())[:80]
    if name:
        rest = tuple(t for t in topics if t.name.lower() != name.lower())
        topics = (Topic(name, now), *rest)[:TOPICS]
    fresh = tuple(Thing(k, i, title[:120], now) for k, i, title in dict.fromkeys(touched))
    known = {(t.kind, t.id) for t in fresh}
    things = (*fresh, *(t for t in state.things if (t.kind, t.id) not in known))[:THINGS]
    return State(topics, things)
