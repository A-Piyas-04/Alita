"""After a missed deadline: is it still worth doing, and when could it really happen?"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime
from typing import Literal

from .dates import end_of_day, next_round_hour, when_text
from .effort import remaining
from .priority import rank
from .scheduler import PlanProposal, plan, scope_days
from .types import Commitment, Task, World

LARGE_EFFORT = 240


@dataclass(frozen=True, slots=True)
class Recovery:
    action: Literal["slot", "suggest_drop", "no_room"]
    message: str
    proposal: PlanProposal | None = None
    slot_start: datetime | None = None
    slot_end: datetime | None = None
    commitment: Commitment | None = None
    proposed_due_at: datetime | None = None


def recover(world: World, task_id: str, now: datetime) -> Recovery:
    task = world.task(task_id)
    if task is None or not task.is_open:
        raise ValueError("only an open task can be recovered")
    promise = world.promise_for(task_id)
    left = remaining(task, world.prefs)
    if (
        left >= LARGE_EFFORT
        and task.consequence_level <= 1
        and promise is None
        and task.postponed_count >= 3
    ):
        return Recovery(
            "suggest_drop",
            f'You\'ve pushed "{task.title}" back {task.postponed_count} times and nobody is '
            "waiting for it. Dropping it is a fair choice.",
        )
    proposal = _earliest(world, task, now)
    kept = {b.id: b for b in world.blocks if b.id in proposal.keep and b.task_id == task_id}
    spans = [(b.starts_at, b.ends_at) for b in kept.values()]
    spans += [(p.starts_at, p.ends_at) for p in proposal.add if p.task_id == task_id]
    spans += [(m.to_start, m.to_end) for m in proposal.move if m.task_id == task_id]
    if not spans or any(u.task_id == task_id for u in proposal.unplaced):
        return Recovery(
            "no_room",
            f'I couldn\'t find enough free time for "{task.title}" in the next seven days.',
            proposal,
            commitment=promise,
        )
    start, end = min(s for s, _ in spans), max(e for _, e in spans)
    new_due = next_round_hour(end) if promise is not None else None
    slot = when_text(start, now, world.prefs)
    displaced = [m.title for m in proposal.move if m.task_id != task_id]
    message = f'"{task.title}" fits {slot}.'
    if displaced:
        message += f" That moves {_names(displaced)}."
    return Recovery("slot", message, proposal, start, end, promise, new_due)


def _earliest(world: World, task: Task, now: datetime) -> PlanProposal:
    """Aim at today, then tomorrow, and so on, until the whole task fits."""
    ranks = rank(world, now)
    proposal = plan(world, now, "week", ranks=ranks, urgent=task.id)
    for day in scope_days("week", now, world):
        aim = end_of_day(day, world.prefs.tz)
        if aim <= now:
            continue
        aimed = replace(task, due_at=aim, due_kind="hard")
        tasks = tuple(aimed if t.id == task.id else t for t in world.tasks)
        attempt = plan(replace(world, tasks=tasks), now, "week", ranks=ranks, urgent=task.id)
        if all(u.task_id != task.id for u in attempt.unplaced):
            return attempt
    return proposal


def _names(titles: list[str]) -> str:
    quoted = [f'"{t}"' for t in dict.fromkeys(titles)]
    return quoted[0] if len(quoted) == 1 else f"{', '.join(quoted[:-1])} and {quoted[-1]}"
