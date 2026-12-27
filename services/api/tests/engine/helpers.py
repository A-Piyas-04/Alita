from __future__ import annotations

from dataclasses import replace
from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

from app.engine.types import Block, Event, Prefs, Task, World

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


def world(**kw: Any) -> World:
    prefs = kw.pop("prefs", PREFS)
    return World(prefs=prefs, **{k: tuple(v) for k, v in kw.items()})


def with_prefs(**kw: Any) -> Prefs:
    return replace(PREFS, **kw)
