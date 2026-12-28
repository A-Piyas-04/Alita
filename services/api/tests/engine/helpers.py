from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime, time
from typing import Any
from zoneinfo import ZoneInfo

from app.engine.types import Block, Event, Frame, Prefs, Task, World

DHAKA = ZoneInfo("Asia/Dhaka")
PREFS = Prefs()
NOW = datetime(2027, 1, 11, 9, 0, tzinfo=DHAKA).astimezone(UTC)  # a Monday


def local(day: int, hour: int, minute: int = 0, month: int = 1) -> datetime:
    return datetime(2027, month, day, hour, minute, tzinfo=DHAKA).astimezone(UTC)


def task(id: str, due: datetime | None = None, est: int | None = 60, **kw: Any) -> Task:
    kind = kw.pop("due_kind", "hard" if due else "none")
    return Task(
        id=id,
        title=kw.pop("title", f"Task {id}"),
        due_at=due,
        due_kind=kind,
        estimate_minutes=est,
        **kw,
    )


def event(id: str, start: datetime, end: datetime, **kw: Any) -> Event:
    return Event(id, kw.pop("title", f"Event {id}"), start, end, **kw)


def block(id: str, task_id: str | None, start: datetime, end: datetime, **kw: Any) -> Block:
    return Block(id, kw.pop("title", f"Task {task_id}"), start, end, task_id, **kw)


def frame(id: str, takes: str, start: int, end: int, days: str = "12347", **kw: Any) -> Frame:
    """`frame("office", "own", 9, 17, role="office")`: Sunday to Thursday unless told otherwise."""
    return Frame(
        id,
        kw.pop("title", id.capitalize()),
        frozenset(map(int, days)),
        time(start % 24),
        time(end % 24),
        takes,  # type: ignore[arg-type]
        kw.pop("role", id if takes == "own" else None),
    )


# A bank job by day, a shop in the evening, open time on two late nights, and Friday for the family.
WEEK = (
    frame("bank", "own", 9, 17),
    frame("shop", "own", 18, 20, "146"),
    frame("open", "any", 20, 23, "23"),
    frame("family", "none", 8, 24, "5"),
)


def world(**kw: Any) -> World:
    prefs = kw.pop("prefs", PREFS)
    return World(prefs=prefs, **{k: tuple(v) for k, v in kw.items()})


def with_prefs(**kw: Any) -> Prefs:
    return replace(PREFS, **kw)
