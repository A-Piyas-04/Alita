"""Plain data the engine works on. No I/O, no clock: `now` is always an argument."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, time
from typing import Literal

DueKind = Literal["hard", "soft", "none"]
PartOfDay = Literal["morning", "afternoon", "evening"]
Scope = Literal["today", "tomorrow", "week"]


@dataclass(frozen=True, slots=True, order=True)
class Interval:
    start: datetime
    end: datetime

    @property
    def minutes(self) -> int:
        return max(0, int((self.end - self.start).total_seconds() // 60))

    def overlaps(self, other: Interval) -> bool:
        return self.start < other.end and other.start < self.end

    def contains(self, other: Interval) -> bool:
        return self.start <= other.start and other.end <= self.end


@dataclass(frozen=True, slots=True)
class Prefs:
    tz: str = "Asia/Dhaka"
    work_start: time = time(9)
    work_end: time = time(21)
    sleep_start: time = time(0)
    sleep_end: time = time(7, 30)
    weekend_days: frozenset[int] = frozenset({5, 6})
    work_on_weekends: bool = False
    estimate_multiplier: float = 1.0
    preferred_part: PartOfDay | None = None


@dataclass(frozen=True, slots=True)
class Task:
    id: str
    title: str
    status: str = "todo"
    importance: int = 3
    consequence_level: int = 1
    miss_consequence: str | None = None
    estimate_minutes: int | None = None
    estimate_is_real: bool = False  # said by the user, so learned padding applies on top
    done_minutes: int = 0
    due_at: datetime | None = None
    due_kind: DueKind = "none"
    not_before: datetime | None = None
    postponed_count: int = 0
    personal: bool = False
    depends_on: tuple[str, ...] = ()

    @property
    def is_open(self) -> bool:
        return self.status in ("todo", "in_progress")


@dataclass(frozen=True, slots=True)
class Event:
    id: str
    title: str
    starts_at: datetime
    ends_at: datetime
    all_day: bool = False
    flexible: bool = False
    has_company: bool = False  # a place to be or people to meet: needs a buffer
    protected: bool = False

    @property
    def interval(self) -> Interval:
        return Interval(self.starts_at, self.ends_at)


@dataclass(frozen=True, slots=True)
class Block:
    id: str
    title: str
    starts_at: datetime
    ends_at: datetime
    task_id: str | None = None
    habit_id: str | None = None
    kind: str = "work"
    status: str = "planned"
    locked: bool = False

    @property
    def interval(self) -> Interval:
        return Interval(self.starts_at, self.ends_at)


@dataclass(frozen=True, slots=True)
class Habit:
    id: str
    title: str
    days: frozenset[int]
    preferred_time: time | None
    duration_minutes: int


@dataclass(frozen=True, slots=True)
class Commitment:
    id: str
    title: str
    direction: Literal["i_owe", "they_owe"] = "i_owe"
    promised_due_at: datetime | None = None
    proposed_due_at: datetime | None = None
    status: str = "open"
    task_id: str | None = None
    who: str | None = None

    @property
    def is_open(self) -> bool:
        return self.status in ("open", "renegotiating")


@dataclass(frozen=True, slots=True)
class World:
    """Everything the engine may look at in one go."""

    prefs: Prefs
    tasks: tuple[Task, ...] = ()
    events: tuple[Event, ...] = ()
    blocks: tuple[Block, ...] = ()
    habits: tuple[Habit, ...] = ()
    commitments: tuple[Commitment, ...] = ()
    extra: dict[str, object] = field(default_factory=dict)

    def task(self, task_id: str) -> Task | None:
        return next((t for t in self.tasks if t.id == task_id), None)

    def promise_for(self, task_id: str) -> Commitment | None:
        mine = [
            c
            for c in self.commitments
            if c.task_id == task_id and c.is_open and c.direction == "i_owe"
        ]
        far = datetime.max.replace(tzinfo=UTC)
        return min(mine, key=lambda c: c.promised_due_at or far, default=None)
