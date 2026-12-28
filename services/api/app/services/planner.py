"""Turns engine proposals into stored proposals, and stored proposals into time blocks."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import date, datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..db import Row, Tx
from ..engine import scheduler
from ..engine.availability import day_capacity, days_between, habit_busy
from ..engine.conflicts import Conflict
from ..engine.dates import at, day_text, user_day, when_text
from ..engine.effort import remaining
from ..engine.recovery import Recovery, recover
from ..engine.types import Prefs, World
from ..errors import ApiError, not_found
from . import audit, entities, queue, world
from .entities import USER, By


def to_model(p: scheduler.PlanProposal, now: datetime, prefs: Prefs) -> m.Proposal:
    return m.Proposal(
        id=None,
        scope=p.scope,
        add=[
            m.PlanChange(
                task_id=UUID(a.task_id), title=a.title, starts_at=a.starts_at, ends_at=a.ends_at
            )
            for a in p.add
        ],
        move=[
            m.PlanChange(
                task_id=UUID(x.task_id),
                title=x.title,
                starts_at=x.to_start,
                ends_at=x.to_end,
                block_id=UUID(x.block_id),
                from_start=x.from_start,
                from_end=x.from_end,
            )
            for x in p.move
        ],
        remove=[
            m.PlanChange(
                task_id=UUID(str(b.task_id)),
                title=b.title,
                starts_at=b.starts_at,
                ends_at=b.ends_at,
                block_id=UUID(b.id),
            )
            for b in p.remove
        ],
        unplaced=[
            m.Unplaced(
                task_id=UUID(u.task_id),
                title=u.title,
                needed=u.needed,
                available=u.available,
                reason=u.reason,
                options=[m.PlanOption(**o) for o in u.options],
            )
            for u in p.unplaced
        ],
        conflicts=[clash(c) for c in p.conflicts],
        summary=summarise(p, now, prefs),
    )


def clash(c: Conflict) -> m.Clash:
    return m.Clash(
        first_id=UUID(c.first_id),
        first_title=c.first_title,
        second_id=UUID(c.second_id),
        second_title=c.second_title,
        second_kind=c.second_kind,
        starts_at=c.starts_at,
        ends_at=c.ends_at,
    )


def summarise(p: scheduler.PlanProposal, now: datetime, prefs: Prefs) -> str:
    where = {"today": "today", "tomorrow": "until tomorrow night", "week": "this week"}[p.scope]
    bits = []
    if p.add:
        first = p.add[0]
        bits.append(f"{first.title} goes {when_text(first.starts_at, now, prefs)}")
        others = len({a.task_id for a in p.add} - {first.task_id})
        if others:
            bits[-1] += f", with {others} more placed"
    if p.move:
        moved = p.move[0]
        bits.append(f"{moved.title} moves to {when_text(moved.to_start, now, prefs)}")
        others = len({x.task_id for x in p.move} - {moved.task_id})
        if others:
            bits[-1] += f", and {others} more {'moves' if others == 1 else 'move'}"
    if p.remove and not bits:
        gone = p.remove[0]
        bits.append(f"{gone.title} is off the plan {when_text(gone.starts_at, now, prefs)}")
        others = len({b.task_id for b in p.remove} - {gone.task_id})
        if others:
            bits[-1] += f", with {others} more"
    if p.unplaced:
        names = ", ".join(u.title for u in p.unplaced[:2])
        bits.append(f"{names} {'does' if len(p.unplaced) == 1 else 'do'}n't fully fit")
    if not bits:
        return f"Your plan {where} still works. Nothing to change."
    text = "; ".join(bits)
    return text[0].upper() + text[1:] + "."


def store(tx: Tx, proposal: m.Proposal) -> m.Proposal:
    row = tx.one(
        """insert into plan_proposals (user_id, scope, proposal)
           values (%(uid)s, %(scope)s, %(proposal)s) returning id""",
        {"scope": proposal.scope, "proposal": Jsonb(proposal.model_dump(mode="json"))},
    )
    assert row is not None
    return proposal.model_copy(update={"id": row["id"]})


def propose(tx: Tx, scope: m.Scope, now: datetime) -> m.Proposal:
    w = world.load(tx, now)
    return store(tx, to_model(scheduler.plan(w, now, scope), now, w.prefs))


def load_proposal(tx: Tx, proposal_id: UUID) -> m.Proposal:
    row = tx.one(
        "select * from plan_proposals where id = %(id)s and user_id = %(uid)s",
        {"id": proposal_id},
    )
    if row is None:
        raise not_found("That plan")
    if row["status"] == "applied":
        raise ApiError("conflict", "That plan is already in place.")
    return m.Proposal(**{**row["proposal"], "id": row["id"]})


def still_fits(tx: Tx, p: m.Proposal, now: datetime) -> bool:
    """Would applying it now still land on free time and touch only what it was made for?"""
    w = world.load(tx, now)
    blocks = {b.id: b for b in w.blocks}
    for change in [*p.move, *p.remove]:
        b = blocks.get(str(change.block_id))
        start = change.from_start or change.starts_at
        if b is None or b.locked or b.starts_at != start:
            return False
    touched = {str(c.block_id) for c in [*p.move, *p.remove]}
    busy = [b.interval for b in w.blocks if b.id not in touched]
    busy += [e.interval for e in w.events if not e.all_day]
    open_tasks = {t.id for t in w.tasks}
    for change in [*p.add, *p.move]:
        if str(change.task_id) not in open_tasks or change.starts_at < now - timedelta(minutes=5):
            return False
        if any(iv.start < change.ends_at and change.starts_at < iv.end for iv in busy):
            return False
    return True


def commit(tx: Tx, p: m.Proposal, by: By, now: datetime) -> UUID | None:
    """Write the blocks, with one activity entry that can undo the whole plan."""
    old = [str(c.block_id) for c in [*p.move, *p.remove]]
    before = audit.snapshot(tx, "time_blocks", old)
    if p.remove:
        tx.run(
            "delete from time_blocks where user_id = %(uid)s and id = any(%(ids)s)",
            {"ids": [c.block_id for c in p.remove]},
        )
    ids: list[str] = []
    for c in p.move:
        entities.write(
            tx, "block", str(c.block_id), {"starts_at": c.starts_at, "ends_at": c.ends_at}
        )
        ids.append(str(c.block_id))
    personal = {
        str(r["id"])
        for r in tx.all(
            """select t.id from tasks t join life_areas a on a.id = t.area_id
               where t.user_id = %(uid)s and a.kind = any(%(kinds)s)""",
            {"kinds": list(world.PERSONAL_AREAS)},
        )
    }
    for c in p.add:
        row = entities.insert(
            tx,
            "block",
            {
                "task_id": c.task_id,
                "title": c.title,
                "starts_at": c.starts_at,
                "ends_at": c.ends_at,
                "kind": "personal" if str(c.task_id) in personal else "work",
                "created_by": by.actor if by.actor != "user" else "planning",
            },
        )
        ids.append(str(row["id"]))
    if p.id is not None:
        tx.run(
            "update plan_proposals set status = 'applied' where id = %(id)s and user_id = %(uid)s",
            {"id": p.id},
        )
    if not old and not ids:
        return None
    queue.scan_soon(tx)  # the reminders belong to the plan, so they follow it
    return audit.record(
        tx,
        actor=by.actor,
        action="plan.apply",
        entity_type="plan",
        entity_id=p.id,
        summary=p.summary,
        reason=by.reason,
        before=before,
        after=audit.snapshot(tx, "time_blocks", ids),
        undoable=True,
        run_id=by.run_id,
    )


def apply(tx: Tx, proposal_id: UUID, now: datetime, by: By = USER) -> UUID | None:
    p = load_proposal(tx, proposal_id)
    if not still_fits(tx, p, now):
        raise ApiError("conflict", "Your day changed since I made this plan. Let me plan again.")
    return commit(tx, p, by, now)


def refresh(tx: Tx, scope: m.Scope, now: datetime, by: By) -> tuple[m.Proposal, UUID | None]:
    """Plan and apply in one go, for changes ALITA may make on her own."""
    p = propose(tx, scope, now)
    return p, commit(tx, p, by, now) if (p.add or p.move or p.remove) else None


def find_slot(tx: Tx, task_id: UUID, now: datetime) -> tuple[Recovery, World]:
    entities.get(tx, "task", task_id)
    w = world.load(tx, now)
    task = w.task(str(task_id))
    if task is None:
        raise ApiError("conflict", "That task is already closed.")
    return recover(w, task.id, now), w


# ---------------------------------------------------------------- the planner screen
def overview(tx: Tx, first: date, last: date, now: datetime) -> m.Planner:
    if last < first or (last - first).days > 45:
        raise ApiError("invalid", "Pick a range of up to 45 days.")
    w = world.load(
        tx, now, days_ahead=max(15, (last - user_day(now, world.load_prefs(tx))).days + 2)
    )
    prefs = w.prefs
    span = {
        "from": at(first, prefs.sleep_end, prefs.tz) - timedelta(hours=8),
        "to": at(last + timedelta(days=1), prefs.sleep_end, prefs.tz),
    }
    events = tx.all(
        """select * from events where user_id = %(uid)s and status <> 'cancelled'
             and ends_at > %(from)s and starts_at < %(to)s order by starts_at""",
        span,
    )
    blocks = tx.all(
        """select * from time_blocks where user_id = %(uid)s and status <> 'moved'
             and ends_at > %(from)s and starts_at < %(to)s order by starts_at""",
        span,
    )
    due = tx.all(
        """select * from tasks where user_id = %(uid)s and status in ('todo','in_progress')
             and due_at >= %(from)s and due_at < %(to)s order by due_at""",
        span,
    )
    days = days_between(first, last)
    return m.Planner(
        events=[m.Event(**e) for e in events],
        blocks=[m.Block(**b) for b in blocks],
        due=[m.Task(**t) for t in due],
        protected=[
            m.Protected(title=h.title, starts_at=iv.start, ends_at=iv.end)
            for day in days
            for h in w.habits
            for iv in habit_busy([h], day, prefs)
        ],
        capacity=[m.Capacity(day=d, **day_capacity(d, w, now)) for d in days],
    )


def _span(row: Row, patch: Mapping[str, Any]) -> tuple[datetime, datetime]:
    start = patch.get("starts_at") or row["starts_at"]
    end = patch.get("ends_at") or start + (row["ends_at"] - row["starts_at"])
    if end <= start:
        raise ApiError("invalid", "The end has to come after the start.")
    return start, end


def add_block(tx: Tx, body: m.BlockIn, now: datetime) -> tuple[Row, UUID]:
    """The user dragged a task onto the calendar: that time is theirs, so it stays put."""
    task = entities.get(tx, "task", body.task_id)
    w = world.load(tx, now)
    known = w.task(str(body.task_id))
    if known is None:
        raise ApiError("conflict", "That task is already closed.")
    minutes = min(120, max(15, remaining(known, w.prefs)))
    end = body.ends_at or body.starts_at + timedelta(minutes=minutes)
    if end <= body.starts_at:
        raise ApiError("invalid", "The end has to come after the start.")
    values = {
        "task_id": task["id"],
        "title": task["title"],
        "starts_at": body.starts_at,
        "ends_at": end,
        "is_locked": True,
        "created_by": "user",
        "kind": "personal" if known.personal else "work",
    }
    when = when_text(body.starts_at, now, w.prefs)
    return entities.create(tx, "block", values, summary=f'Planned "{task["title"]}" {when}')


def change_block(tx: Tx, block_id: UUID, body: m.BlockPatch, now: datetime, by: By = USER) -> Row:
    row = entities.get(tx, "block", block_id)
    prefs = world.load_prefs(tx)
    if body.status in ("done", "missed"):
        return settle_block(tx, row, body.status, by)
    values: dict[str, Any] = body.model_dump(exclude_unset=True, exclude_none=True)
    if body.starts_at or body.ends_at:
        values["starts_at"], values["ends_at"] = _span(row, values)
        values.setdefault("is_locked", True)
        pushed_later = row["task_id"] is not None and user_day(
            values["starts_at"], prefs
        ) > user_day(row["starts_at"], prefs)
        if pushed_later:
            tx.run(
                """update tasks set postponed_count = postponed_count + 1
                   where id = %(id)s and user_id = %(uid)s""",
                {"id": row["task_id"]},
            )
        summary = f'Moved "{row["title"]}" to {when_text(values["starts_at"], now, prefs)}'
    elif "is_locked" in values:
        summary = f'{"Pinned" if values["is_locked"] else "Unpinned"} "{row["title"]}"'
    else:
        summary = f'Changed "{row["title"]}"'
    return entities.update(tx, "block", block_id, values, by, summary)[0]


def settle_block(tx: Tx, row: Row, status: str, by: By) -> Row:
    return settle_blocks(tx, [row], status, by)[0]


def settle_blocks(tx: Tx, rows: list[Row], status: str, by: By, told: bool = True) -> list[Row]:
    """One sitting of planned work happened, or it didn't. `told`: the user said so."""
    row = rows[-1]
    if all(r["status"] == status and r["told"] >= told for r in rows):
        return rows
    tables = {
        "time_blocks": [r["id"] for r in rows],
        "tasks": [row["task_id"]] if row["task_id"] else [],
    }
    before = audit.join(*(audit.snapshot(tx, t, ids) for t, ids in tables.items()))
    changed = [entities.write(tx, "block", r["id"], {"status": status, "told": told}) for r in rows]
    was_missed = any(r["status"] == "missed" for r in rows)
    step = (status == "missed") - was_missed
    if step and row["task_id"]:
        tx.run(
            """update tasks set postponed_count = greatest(0, postponed_count + %(step)s)
               where id = %(id)s and user_id = %(uid)s and status in ('todo','in_progress')""",
            {"id": row["task_id"], "step": step},
        )
    if status == "done" and row["task_id"]:
        tx.run(
            """update tasks set status = 'in_progress'
               where id = %(id)s and user_id = %(uid)s and status = 'todo'""",
            {"id": row["task_id"]},
        )
    word = "Worked on" if status == "done" else "Didn't get to"
    audit.record(
        tx,
        actor=by.actor,
        action=f"block.{status}",
        summary=f'{word} "{row["title"]}"',
        entity_type="block",
        entity_id=row["id"],
        reason=by.reason,
        before=before,
        after=audit.join(*(audit.snapshot(tx, t, ids) for t, ids in tables.items())),
        undoable=True,
        run_id=by.run_id,
    )
    return changed


def day_words(moment: datetime, now: datetime, prefs: Prefs) -> str:
    return day_text(moment, now, prefs)
