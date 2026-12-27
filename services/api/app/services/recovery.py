"""'I couldn't finish it.' Finds a real slot, and has the message to the other person ready."""

from __future__ import annotations

from datetime import datetime
from uuid import UUID

from .. import models as m
from ..db import Tx
from ..engine.dates import END_OF_DAY, clock_text, to_local, when_text
from ..errors import ApiError
from . import approvals, commitments, drafts, planner, runs, world
from .approvals import line


def for_task(tx: Tx, task_id: UUID, now: datetime, promise_id: UUID | None = None) -> m.Recovered:
    found, w = planner.find_slot(tx, task_id, now)
    proposal = None
    if found.proposal is not None:
        proposal = planner.store(tx, planner.to_model(found.proposal, now, w.prefs))
    approval_id = None
    promise = found.commitment
    if promise is not None and found.proposed_due_at is not None:
        approval_id = _offer_new_date(
            tx, promise_id or UUID(promise.id), found.proposed_due_at, now
        )
    message = found.message
    if approval_id and promise:
        late = promise.promised_due_at is not None and promise.promised_due_at <= now
        why = "is waiting" if late else "expects it before then"
        message += f" {promise.who or 'The other person'} {why}, so I've prepared a message."
    task = w.task(str(task_id))
    title = task.title if task else "a task"
    runs.record(tx, "planning", "user", f"Looked for time for “{title}”")
    return m.Recovered(
        action=found.action,
        message=message,
        proposal=proposal,
        approval_id=approval_id,
        proposed_due_at=found.proposed_due_at,
    )


def for_commitment(tx: Tx, commitment_id: UUID, now: datetime) -> m.Recovered:
    row = commitments.one(tx, commitment_id)
    if row["status"] not in ("open", "renegotiating"):
        raise ApiError("conflict", "That promise is already closed.")
    if row["task_id"] is None:
        raise ApiError(
            "conflict", "I don't know what work this needs. Link it to a task, or tell me about it."
        )
    return for_task(tx, row["task_id"], now, commitment_id)


def _offer_new_date(tx: Tx, commitment_id: UUID, due: datetime, now: datetime) -> UUID | None:
    """A draft plus an approval. The promise itself doesn't change here."""
    row = commitments.one(tx, commitment_id)
    promised = row["promised_due_at"]
    if promised is not None and promised > now and due <= promised:
        return None  # it still fits before the promise, so there's nothing to say
    waiting = tx.one(
        """select id from approvals where user_id = %(uid)s and status = 'pending'
           and action_type = 'draft.approve' and payload->>'commitment_id' = %(id)s
           and expires_at > %(now)s limit 1""",
        {"id": str(commitment_id), "now": now},
    )
    if waiting:
        return UUID(str(waiting["id"]))
    prefs = world.load_prefs(tx)
    draft = drafts.create(
        tx,
        {
            "person_id": row["person_id"],
            "commitment_id": commitment_id,
            "recipient": row["who"],
            "channel": "other",
            "subject": None,
            "body": delay_message(row["who"], row["title"], due, prefs.tz),
        },
    )
    old = when_text(promised, now, prefs) if promised else "no date"
    approval = approvals.create(
        tx,
        agent="communication",
        action_type="draft.approve",
        title=f"Message to {row['who'] or 'the other person'}",
        rationale="The date you gave can't be met, so this offers a new one.",
        payload={
            "draft_id": str(draft["id"]),
            "commitment_id": str(commitment_id),
            "proposed_due_at": due.isoformat(),
            "lines": [line("Date you'd offer", old, when_text(due, now, prefs))],
        },
    )
    return UUID(str(approval["id"]))


def delay_message(who: str | None, title: str, due: datetime, tz: str) -> str:
    local = to_local(due, tz)
    name = f" {who}" if who else ""
    at = "" if local.time() == END_OF_DAY else f" by {clock_text(due, tz)}"
    return (
        f"Hi{name}, I need a little more time for {title}. I can have it with you on "
        f"{local:%A}, {local.day} {local:%B}{at}. Does that work for you?"
    )
