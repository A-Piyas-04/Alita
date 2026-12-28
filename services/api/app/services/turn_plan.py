"""The part of a turn where ALITA arranges planned work herself: this goes there instead.

She proposes, code checks. A time that isn't really free becomes "not before then", and the planner
finds the nearest one that is.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime, timedelta
from typing import TYPE_CHECKING
from uuid import UUID

from .. import models as m
from ..ai.schemas import PlanMove
from ..engine.availability import room_for
from ..engine.dates import at, user_day
from ..engine.types import Block, Interval, World
from . import planner, replan, tasks, world

if TYPE_CHECKING:
    from .apply_turn import Turn


def moves(t: Turn, items: Sequence[PlanMove]) -> None:
    if not items:
        return
    w = world.load(t.tx, t.now)  # the week or an event may have changed a moment ago
    done: list[m.PlanChange] = []
    why = ""
    for item in items:
        b = _block(t, w, item.id)
        if b is None or b.task_id is None:
            continue
        if b.locked and not t.named(b.title):
            t.note(f"You picked the time for {b.title} yourself, so I left it there.")
            continue
        start = t.moment(item.to, b.title) if item.to else None
        why = why or item.reason
        moved = _to(w, t.now, b, start) if start else None
        if moved is None:
            _later(t, w, b, start, item.reason)
            t.plan_week = True
            continue
        done.append(
            m.PlanChange(
                task_id=UUID(b.task_id),
                title=b.title,
                starts_at=moved.starts_at,
                ends_at=moved.ends_at,
                block_id=UUID(b.id),
                from_start=b.starts_at,
                from_end=b.ends_at,
            )
        )
        w = replace(w, blocks=tuple(moved if x.id == b.id else x for x in w.blocks))
    if done:
        _carry_out(t, done, why)


def _block(t: Turn, w: World, handle: str) -> Block | None:
    """By its own handle, or the next one planned for a task."""
    block_id = t.ctx.handles.find(handle, "block")
    task_id = None if block_id else t.task_id(handle)
    ahead = sorted(
        (b for b in w.blocks if b.status == "planned" and b.ends_at > t.now),
        key=lambda b: b.starts_at,
    )
    return next((b for b in ahead if b.id == block_id or (task_id and b.task_id == task_id)), None)


def _to(w: World, now: datetime, b: Block, start: datetime) -> Block | None:
    span = Interval(start, start + (b.ends_at - b.starts_at))
    task = w.task(b.task_id or "")
    if task is None:
        return None
    others = [x for x in w.blocks if x.id != b.id and x.status == "planned"]
    if any(room_for(w, now, span, others, task.lane(stretch)) for stretch in (False, True)):
        return replace(b, starts_at=span.start, ends_at=span.end)
    return None


def _later(t: Turn, w: World, b: Block, start: datetime | None, reason: str) -> None:
    """Not then. From that moment on, or from the next day, and the planner picks the time."""
    if start is None:
        day = user_day(b.starts_at, w.prefs) + timedelta(days=1)
        start = at(day, w.prefs.sleep_end, w.prefs.tz)
    task = w.task(b.task_id or "")
    if task is None or (task.due_at and start >= task.due_at):
        t.note(f"{b.title} has to stay where it is, or it's late.")
        return
    tasks.change(t.tx, UUID(b.task_id), {"not_before": start}, t.now, t.by("planning", reason))
    t.did_it("planning", f"kept “{b.title}” for later")


def _carry_out(t: Turn, done: list[m.PlanChange], why: str) -> None:
    first = done[0]
    summary = f"{first.title} moves to {t.when(first.starts_at)}"
    if len(done) > 1:
        summary += f", with {len(done) - 1} more moved"
    p = planner.store(
        t.tx,
        m.Proposal(
            id=None,
            scope="week",
            add=[],
            move=done,
            remove=[],
            unplaced=[],
            conflicts=[],
            summary=f"{summary}.",
        ),
    )
    if replan.needs_ok(p, t.autonomy):
        t.by("planning")
        t.ask_plan(p)
        return
    activity = planner.commit(t.tx, p, t.by("planning", why), t.now)
    t.did_it("planning", f"moved {len(done)} block{'s' if len(done) != 1 else ''}")
    card = replan.plan_card(t.tx, p, t.now, activity)
    card.title, card.detail = "Moved for you", why or p.summary
    t.cards.append(card.model_dump(mode="json"))
