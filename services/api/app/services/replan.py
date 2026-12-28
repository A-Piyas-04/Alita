"""Changing the plan without being asked: do it when that's allowed, ask when it isn't, and always
say what moved and why."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from uuid import UUID

from .. import models as m
from ..db import Row, Tx
from ..engine.dates import when_text
from ..engine.policy import Op, decide
from ..engine.types import World
from . import approvals, insights, planner, runs, voice, world
from .entities import By

TITLES = {
    "today": "Today's plan",
    "tomorrow": "Plan up to tomorrow",
    "week": "This week's plan",
}


def changes(p: m.Proposal) -> list[m.PlanChange]:
    return [*p.add, *p.move, *p.remove]


def lines(tx: Tx, p: m.Proposal, now: datetime) -> list[m.CardLine]:
    out = [m.CardLine(**x) for x in approvals.plan_lines(tx, p, now)]
    return out + [m.CardLine(label=u.title, after=u.reason or None) for u in p.unplaced[:3]]


def plan_card(tx: Tx, p: m.Proposal, now: datetime, activity: UUID | None = None) -> m.Card:
    return m.Card(
        type="plan_proposal",
        title=TITLES[p.scope],
        detail=p.summary,
        entity_id=p.id if activity else None,
        lines=lines(tx, p, now),
        actions=[m.CardAction(kind="open_planner", label="See the plan")],
        undo_activity_id=activity,
    )


def review_card(tx: Tx, approval_id: UUID, type_: m.CardType = "approval") -> m.Card:
    row = approvals.one(tx, approval_id)
    return m.Card(
        type=type_,
        title=row["title"],
        detail=row["rationale"],
        entity_id=row["id"],
        lines=[m.CardLine(**x) for x in row["payload"].get("lines", [])],
        actions=[
            m.CardAction(kind="review", label="Review", target=str(row["id"])),
            m.CardAction(kind="reject", label="No, leave it", target=str(row["id"])),
        ],
    )


def needs_ok(p: m.Proposal, autonomy: Mapping[str, str]) -> bool:
    return bool(p.move) and decide(Op.BLOCKS_MOVE, autonomy) != "auto"


def carry_out(tx: Tx, p: m.Proposal, by: By, now: datetime) -> tuple[str, m.Card | None]:
    """(what to say, the card that shows it)."""
    if not changes(p):
        return p.summary, None
    if needs_ok(p, world.profile(tx)["autonomy"]):
        row = approvals.create(
            tx,
            agent=by.actor,
            action_type="plan.apply",
            title=TITLES[p.scope],
            rationale=p.summary,
            payload={"proposal_id": str(p.id), "lines": approvals.plan_lines(tx, p, now)},
        )
        return f"{p.summary} Shall I?", review_card(tx, row["id"], "plan_proposal")
    activity = planner.commit(tx, p, by, now)
    return p.summary, plan_card(tx, p, now, activity)


def disturbed(w: World, now: datetime) -> bool:
    """Something now sits on time that was planned for work."""
    ahead = [
        b
        for b in w.blocks
        if b.task_id and b.status == "planned" and not b.locked and b.starts_at > now
    ]
    return any(e.interval.overlaps(b.interval) for e in w.events if not e.all_day for b in ahead)


def adapt(tx: Tx, now: datetime, why: str, notify: bool = True) -> Row | None:
    """The week changed under the plan, so the plan changes with it. Silent when nothing moves."""
    if "planning" not in runs.enabled_agents(tx) or _already_asking(tx, now):
        return None
    p = planner.propose(tx, "week", now)
    if not changes(p):
        return None
    run_id = runs.record(tx, "planning", "schedule", p.summary)
    text, card = carry_out(tx, p, By("planning", why, run_id), now)
    if p.unplaced:
        text += f" {p.unplaced[0].reason}" if p.unplaced[0].reason not in text else ""
    message = voice.say(tx, f"{why} {text}", [card] if card else [])
    if notify and insights.may_notify(tx, "plan_changed", "planning", now):
        first = min(changes(p), key=lambda c: c.starts_at)
        when = when_text(first.starts_at, now, world.load_prefs(tx))
        insights.notify_plan(
            tx, now, why.rstrip("."), f"{first.title}: {when}.", message["conversation_id"]
        )
    return message


def _already_asking(tx: Tx, now: datetime) -> bool:
    return bool(
        tx.one(
            """select 1 from approvals where user_id = %(uid)s and status = 'pending'
               and action_type = 'plan.apply' and expires_at > %(now)s limit 1""",
            {"now": now},
        )
    )
