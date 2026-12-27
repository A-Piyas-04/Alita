"""What deserves attention, worked out from facts. Each signal has a stable `dedupe_key`."""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Literal

from .availability import Capacity, day_capacity, days_between
from .conflicts import find_conflicts
from .dates import clock_text, day_text, minutes_text, to_local, user_day, when_text
from .priority import Priority, dependants, rank
from .types import World

Severity = Literal["low", "normal", "urgent"]
KINDS = (
    *("deadline_soon", "deadline_at_risk", "commitment_overdue", "follow_up_due", "conflict"),
    *("overload", "postponed", "blocking", "stale_goal", "contact_due", "area_neglected"),
    "block_check_in",
)
AGENT_OF = {
    "deadline_soon": "monitoring",
    "deadline_at_risk": "monitoring",
    "commitment_overdue": "communication",
    "follow_up_due": "communication",
    "conflict": "monitoring",
    "overload": "monitoring",
    "postponed": "monitoring",
    "blocking": "monitoring",
    "stale_goal": "goal",
    "contact_due": "personal_life",
    "area_neglected": "personal_life",
    "block_check_in": "planning",
}


@dataclass(frozen=True, slots=True)
class Signal:
    kind: str
    severity: Severity
    title: str
    body: str
    dedupe_key: str
    entity_type: str | None = None
    entity_id: str | None = None
    actions: tuple[dict[str, str], ...] = ()


@dataclass(frozen=True, slots=True)
class GoalFact:
    id: str
    title: str
    last_activity_at: datetime


@dataclass(frozen=True, slots=True)
class PersonFact:
    id: str
    name: str
    desired_contact_days: int | None
    last_contact_at: datetime | None
    known_since: datetime


@dataclass(frozen=True, slots=True)
class AreaFact:
    id: str
    name: str
    weekly_target_minutes: int | None
    minutes_this_week: int


@dataclass(frozen=True, slots=True)
class DraftFact:
    id: str
    recipient: str
    sent_at: datetime


@dataclass(frozen=True, slots=True)
class Snapshot:
    world: World
    goals: tuple[GoalFact, ...] = ()
    people: tuple[PersonFact, ...] = ()
    areas: tuple[AreaFact, ...] = ()
    drafts: tuple[DraftFact, ...] = ()
    ranks: dict[str, Priority] = field(default_factory=dict)


def action(kind: str, label: str) -> dict[str, str]:
    return {"kind": kind, "label": label}


def deadline_signals(s: Snapshot, now: datetime) -> list[Signal]:
    out = []
    for t in s.world.tasks:
        if not t.is_open or t.due_kind != "hard" or t.due_at is None or t.due_at <= now:
            continue
        left = t.due_at - now
        day = to_local(t.due_at, s.world.prefs.tz).date()
        due = when_text(t.due_at, now, s.world.prefs)
        r = s.ranks[t.id]
        if r.at_risk and r.available is not None:
            out.append(
                Signal(
                    "deadline_at_risk",
                    "urgent" if left <= timedelta(hours=48) else "normal",
                    f"{t.title} may not fit",
                    f"{t.title} needs {minutes_text(r.needed)}, and there's "
                    f"{minutes_text(r.available)} free before {due}.",
                    f"deadline_at_risk:{t.id}:{day}",
                    "task",
                    t.id,
                    (action("replan", "Find the time"), action("open", "Open it")),
                )
            )
        elif left <= timedelta(hours=24):
            out.append(
                Signal(
                    "deadline_soon",
                    "urgent" if left < timedelta(hours=4) else "normal",
                    f"{t.title} is due {due}",
                    f"About {minutes_text(r.needed)} of work left.",
                    f"deadline_soon:{t.id}:{day}",
                    "task",
                    t.id,
                    (action("complete", "Done"), action("open", "Open it")),
                )
            )
    return out


def commitment_signals(s: Snapshot, now: datetime) -> list[Signal]:
    out = []
    for c in s.world.commitments:
        if not c.is_open or c.promised_due_at is None or c.promised_due_at > now:
            continue
        who = c.who or "someone"
        was = when_text(c.promised_due_at, now, s.world.prefs)
        day = to_local(c.promised_due_at, s.world.prefs.tz).date()
        if c.direction == "they_owe":
            out.append(
                Signal(
                    "follow_up_due",
                    "normal",
                    f"{who} still owes you {c.title}",
                    f"It was due {was}. I can draft a short reminder.",
                    f"follow_up_due:{c.id}:{day}",
                    "commitment",
                    c.id,
                    (action("draft", "Draft a reminder"), action("fulfilled", "I have it")),
                )
            )
        elif c.status == "open":
            out.append(
                Signal(
                    "commitment_overdue",
                    "urgent",
                    f"You promised {who} {c.title}",
                    f"The date was {was}. I can find a slot and prepare a message.",
                    f"commitment_overdue:{c.id}:{day}",
                    "commitment",
                    c.id,
                    (action("recover", "Find a slot"), action("fulfilled", "It's delivered")),
                )
            )
    for d in s.drafts:
        if now - d.sent_at >= timedelta(days=3):
            out.append(
                Signal(
                    "follow_up_due",
                    "normal",
                    f"No answer from {d.recipient} yet?",
                    f"You wrote {day_text(d.sent_at, now, s.world.prefs)}. "
                    "A short follow-up may help.",
                    f"follow_up_due:draft:{d.id}",
                    "draft",
                    d.id,
                    (action("draft", "Draft a follow-up"), action("dismiss", "They answered")),
                )
            )
    return out


def conflict_signals(s: Snapshot, now: datetime) -> list[Signal]:
    out = []
    for c in find_conflicts(s.world.events, s.world.blocks, now):
        ids = "+".join(sorted((c.first_id, c.second_id)))
        soon = c.starts_at - now <= timedelta(hours=24)
        out.append(
            Signal(
                "conflict",
                "urgent" if soon else "normal",
                f"{c.first_title} and {c.second_title} overlap",
                f"Both are on {when_text(c.starts_at, now, s.world.prefs)}. One has to move.",
                f"conflict:{ids}:{to_local(c.starts_at, s.world.prefs.tz).date()}",
                "event",
                c.first_id,
                (action("open", "Look at it"),),
            )
        )
    return out


def overload_signals(s: Snapshot, now: datetime) -> list[Signal]:
    out = []
    first = user_day(now, s.world.prefs)
    for day in days_between(first, first + timedelta(days=2)):
        cap = day_capacity(day, s.world, now)
        if cap["usable"] > 0 and cap["planned"] > cap["usable"]:
            over = cap["planned"] - cap["usable"]
            noon = datetime.combine(day, datetime.min.time().replace(hour=12), now.tzinfo)
            out.append(
                Signal(
                    "overload",
                    "normal",
                    f"{day_text(noon, now, s.world.prefs).capitalize()} is too full",
                    f"There's {minutes_text(over)} more planned than fits comfortably. "
                    "Something should give way.",
                    f"overload:{day}",
                    "day",
                    None,
                    (action("replan", "Lighten it"),),
                )
            )
    return out


def task_pattern_signals(s: Snapshot, now: datetime) -> list[Signal]:
    out = []
    waiting = dependants(s.world.tasks)
    for t in s.world.tasks:
        if not t.is_open:
            continue
        if t.postponed_count >= 3:
            out.append(
                Signal(
                    "postponed",
                    "normal",
                    f"{t.title} keeps slipping",
                    f"It's moved {t.postponed_count} times. Make it smaller, or let it go?",
                    f"postponed:{t.id}:{t.postponed_count}",
                    "task",
                    t.id,
                    (action("drop", "Drop it"), action("open", "Make it smaller")),
                )
            )
        blocked = waiting.get(t.id, [])
        urgent = [
            b
            for b in blocked
            if b.due_at and now < b.due_at <= now + timedelta(hours=48) and b.due_kind == "hard"
        ]
        if len(blocked) >= 2 or urgent:
            names = ", ".join(b.title for b in (urgent or blocked)[:2])
            out.append(
                Signal(
                    "blocking",
                    "normal",
                    f"{t.title} is holding things up",
                    f"Waiting on it: {names}.",
                    f"blocking:{t.id}:{len(blocked)}",
                    "task",
                    t.id,
                    (action("replan", "Do it first"), action("open", "Open it")),
                )
            )
    return out


def life_signals(s: Snapshot, now: datetime) -> list[Signal]:
    prefs = s.world.prefs
    today = user_day(now, prefs)
    out = []
    for g in s.goals:
        quiet = (now - g.last_activity_at).days
        if quiet >= 21:
            out.append(
                Signal(
                    "stale_goal",
                    "low",
                    f"{g.title} has been quiet",
                    f"Nothing has moved on it for {quiet} days. Does it still matter to you?",
                    f"stale_goal:{g.id}:{quiet // 21}",
                    "goal",
                    g.id,
                    (action("open", "Look at it"),),
                )
            )
    for p in s.people:
        if p.desired_contact_days is None:
            continue
        since = p.last_contact_at or p.known_since
        gap = (now - since).days
        if gap >= p.desired_contact_days:
            out.append(
                Signal(
                    "contact_due",
                    "low",
                    f"It's been a while since {p.name}",
                    f"{gap} days since you were last in touch.",
                    f"contact_due:{p.id}:{to_local(since, prefs.tz).date()}",
                    "person",
                    p.id,
                    (action("contacted", "We talked"), action("draft", "Draft a hello")),
                )
            )
    last_day = _week_end(today, prefs.weekend_days)
    if (last_day - today).days <= 1:
        for a in s.areas:
            target = a.weekly_target_minutes
            if target and a.minutes_this_week < target * 0.25:
                out.append(
                    Signal(
                        "area_neglected",
                        "low",
                        f"Not much {a.name} this week",
                        f"{minutes_text(a.minutes_this_week)} so far, "
                        f"and you wanted about {minutes_text(target)}.",
                        f"area_neglected:{a.id}:{last_day}",
                        "area",
                        a.id,
                        (action("open", "Make room"),),
                    )
                )
    return out


def _week_end(today: date, weekend: frozenset[int]) -> date:
    """The user's week closes with their weekend (Saturday for a Friday to Saturday weekend)."""
    last = 7
    for d in weekend:
        if d % 7 + 1 not in weekend:
            last = d
    return today + timedelta(days=(last - today.isoweekday()) % 7)


def week_start(today: date, weekend: frozenset[int]) -> date:
    return _week_end(today, weekend) - timedelta(days=6)


def check_in_signals(s: Snapshot, now: datetime) -> list[Signal]:
    out = []
    for b in s.world.blocks:
        if b.status != "planned" or b.task_id is None:
            continue
        task = s.world.task(b.task_id)
        since = now - b.ends_at
        if task and task.is_open and timedelta(minutes=15) <= since <= timedelta(hours=12):
            out.append(
                Signal(
                    "block_check_in",
                    "low",
                    f"How did {b.title} go?",
                    f"It was planned until {clock_text(b.ends_at, s.world.prefs.tz)}.",
                    f"block_check_in:{b.id}",
                    "block",
                    b.id,
                    (action("block_done", "Got it done"), action("recover", "Didn't happen")),
                )
            )
    return out


DETECTORS: Sequence[Callable[[Snapshot, datetime], list[Signal]]] = (
    commitment_signals,
    deadline_signals,
    conflict_signals,
    overload_signals,
    task_pattern_signals,
    check_in_signals,
    life_signals,
)
ORDER = {"urgent": 0, "normal": 1, "low": 2}


def detect(snapshot: Snapshot, now: datetime) -> list[Signal]:
    """Every signal that is true right now, most serious first."""
    if not snapshot.ranks:
        world = snapshot.world
        snapshot = Snapshot(
            world,
            snapshot.goals,
            snapshot.people,
            snapshot.areas,
            snapshot.drafts,
            rank(world, now, Capacity(world, now)),
        )
    found = [sig for detector in DETECTORS for sig in detector(snapshot, now)]
    return sorted(found, key=lambda x: (ORDER[x.severity], KINDS.index(x.kind), x.dedupe_key))
