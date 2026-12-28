"""Priority as a number for sorting and a sentence for people. The number is never shown."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from .availability import Capacity, nominal_day_minutes
from .dates import minutes_text, when_text
from .effort import goes_on, remaining
from .types import Task, World

WEIGHTS = {
    "urgency": 0.30,
    "importance": 0.20,
    "consequence": 0.25,
    "promise": 0.15,
    "unblocks": 0.10,
}
NO_DEADLINE = 0.1
SOFT = 0.7


@dataclass(frozen=True, slots=True)
class Priority:
    task_id: str
    score: float
    parts: dict[str, float]
    needed: int
    available: int | None  # usable minutes before the deadline, None without one
    at_risk: bool
    inherited_from: str | None = None


def clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def _promise(world: World, task: Task, now: datetime) -> float:
    c = world.promise_for(task.id)
    if c is None:
        return 0.0
    if c.promised_due_at is None:
        return 0.6
    if c.promised_due_at <= now:
        return 1.0
    return 0.8 if c.promised_due_at - now <= timedelta(hours=48) else 0.6


def dependants(tasks: Sequence[Task]) -> dict[str, list[Task]]:
    out: dict[str, list[Task]] = {}
    for t in tasks:
        if t.is_open:
            for d in t.depends_on:
                out.setdefault(d, []).append(t)
    return out


def rank(world: World, now: datetime, capacity: Capacity | None = None) -> dict[str, Priority]:
    capacity = capacity or Capacity(world, now)
    two_days = 2 * nominal_day_minutes(world.prefs)
    waiting = dependants(world.tasks)
    own: dict[str, float] = {}
    facts: dict[str, tuple[int, int | None, bool]] = {}
    tasks = [t for t in world.tasks if t.is_open]

    for t in tasks:
        needed = remaining(t, world.prefs)
        if t.due_at is None:
            own[t.id], facts[t.id] = NO_DEADLINE, (needed, None, False)
            continue
        if t.due_at <= now:
            urgency, have = 1.0, 0
        else:
            have = capacity.until(t.due_at, t.lane(), t.daily_minutes)
            needed = min(needed, have) if goes_on(t) else needed
            urgency = clamp(1 - (have - needed) / two_days)
        own[t.id] = urgency * (SOFT if t.due_kind == "soft" else 1.0)
        facts[t.id] = (needed, have, t.due_kind == "hard" and have < needed)

    urgency_of: dict[str, tuple[float, str | None]] = {}

    def inherited(task_id: str, seen: frozenset[str]) -> tuple[float, str | None]:
        if task_id in urgency_of:
            return urgency_of[task_id]
        best, source = own.get(task_id, 0.0), None
        for d in waiting.get(task_id, []):
            if d.id in seen:
                continue
            up, origin = inherited(d.id, seen | {d.id})
            if up > best:
                best, source = up, origin or d.id
        urgency_of[task_id] = (best, source)
        return best, source

    out: dict[str, Priority] = {}
    for t in tasks:
        urgency, source = inherited(t.id, frozenset({t.id}))
        parts = {
            "urgency": urgency,
            "importance": (t.importance - 1) / 4,
            "consequence": t.consequence_level / 3,
            "promise": _promise(world, t, now),
            "unblocks": min(len(waiting.get(t.id, [])) / 3, 1.0),
        }
        need, before, risk = facts[t.id]
        score = 100 * sum(WEIGHTS[k] * v for k, v in parts.items())
        out[t.id] = Priority(t.id, round(score, 2), parts, need, before, risk, source)
    return out


def explain(
    task: Task, priority: Priority, world: World, now: datetime, *, say_due: bool = True
) -> str:
    """The two strongest reasons, in one sentence.

    `say_due=False` is for places that already show the deadline next to it.
    """
    p = priority
    waiting = dependants(world.tasks).get(task.id, [])
    reasons: list[tuple[float, str]] = []

    promise = world.promise_for(task.id)
    if promise is not None:
        who = promise.who or "someone"
        if promise.promised_due_at is None:
            text = f"you promised it to {who}"
        elif promise.promised_due_at <= now:
            text = f"the date you gave {who} has passed"
        else:
            due = when_text(promise.promised_due_at, now, world.prefs)
            text = f"you promised it to {who} for {due}"
        reasons.append((WEIGHTS["promise"] * p.parts["promise"] + 0.05, text))

    source = world.task(p.inherited_from) if p.inherited_from else None
    if source is not None:
        reasons.append((WEIGHTS["urgency"] * p.parts["urgency"], f'"{source.title}" waits for it'))
    elif task.due_at is not None:
        when = when_text(task.due_at, now, world.prefs)
        if task.due_at <= now:
            text = f"it was due {when}" if say_due else "it's late"
        elif p.at_risk and p.available is not None:
            text = (
                f"it's due {when} and needs {minutes_text(p.needed)}, "
                f"with {minutes_text(p.available)} free before then"
                if say_due
                else f"it needs {minutes_text(p.needed)}, "
                f"with {minutes_text(p.available)} free before it's due"
            )
        else:
            text = f"it's due {when}" if say_due else ""
        if text:
            reasons.append((WEIGHTS["urgency"] * p.parts["urgency"] + 0.02, text))

    if task.consequence_level >= 2:
        reasons.append(
            (
                WEIGHTS["consequence"] * p.parts["consequence"],
                f"missing it would hurt: {task.miss_consequence.rstrip('.')}"
                if task.miss_consequence
                else "missing it would have real consequences",
            )
        )
    if waiting and source is None:
        count = len(waiting)
        reasons.append(
            (
                WEIGHTS["unblocks"] * p.parts["unblocks"],
                f'"{waiting[0].title}" waits for it'
                if count == 1
                else f"{count} tasks wait for it",
            )
        )
    if task.importance >= 4:
        reasons.append((WEIGHTS["importance"] * p.parts["importance"], "it matters a lot to you"))

    if not reasons and task.due_at is not None:
        return "There's enough free time before then."
    if not reasons:
        return "No deadline and nothing waiting on it, so it can fit around the rest."
    top = [text for _, text in sorted(reasons, key=lambda r: -r[0])[:2]]
    sentence = " and ".join(top)
    return sentence[0].upper() + sentence[1:] + "."
