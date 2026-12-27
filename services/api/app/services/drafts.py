"""Messages ALITA prepares. She never sends one: `sent` means the user said they sent it."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from ..db import Row, Tx
from ..errors import ApiError, not_found
from . import audit, clock
from .entities import USER, By

SELECT = """
select d.*, coalesce(p.contact, '{}') as contact from drafts d
left join people p on p.id = d.person_id where d.user_id = %(uid)s"""


def one(tx: Tx, draft_id: UUID | str) -> Row:
    row = tx.one(SELECT + " and d.id = %(id)s", {"id": draft_id})
    if row is None:
        raise not_found("That draft")
    return row


def listing(tx: Tx, status: list[str] | None = None) -> list[Row]:
    return tx.all(
        SELECT + " and d.status = any(%(status)s) order by d.created_at desc limit 100",
        {"status": status or ["draft", "approved"]},
    )


def create(tx: Tx, values: Mapping[str, Any]) -> Row:
    row = tx.one(
        """insert into drafts
             (user_id, person_id, commitment_id, recipient, channel, subject, body)
           values (%(uid)s, %(person_id)s, %(commitment_id)s, %(recipient)s, %(channel)s,
                   %(subject)s, %(body)s) returning *""",
        values,
    )
    assert row is not None
    return row


def _write(
    tx: Tx, draft_id: UUID | str, values: Mapping[str, Any], action: str, summary: str, by: By
) -> UUID:
    before = audit.snapshot(tx, "drafts", [draft_id])
    allowed = ("recipient", "channel", "subject", "body", "status", "sent_at")
    names = [k for k in values if k in allowed]
    sets = ", ".join(f"{n} = %({n})s" for n in names)
    tx.run(
        f"update drafts set {sets} where id = %(_id)s and user_id = %(uid)s",
        {**{n: values[n] for n in names}, "_id": draft_id},
    )
    return audit.record(
        tx,
        actor=by.actor,
        action=f"draft.{action}",
        summary=summary,
        entity_type="draft",
        entity_id=draft_id,
        reason=by.reason,
        before=before,
        after=audit.snapshot(tx, "drafts", [draft_id]),
        undoable=action != "approve",
        run_id=by.run_id,
    )


def edit(tx: Tx, draft_id: UUID, values: Mapping[str, Any], by: By = USER) -> UUID | None:
    row = one(tx, draft_id)
    if not values:
        return None
    if row["status"] == "sent":
        raise ApiError("conflict", "That message is already sent.")
    who = row["recipient"] or "someone"
    if values.get("status") == "discarded":
        return _write(tx, draft_id, values, "discard", f"Discarded the message to {who}", by)
    if "body" in values and not str(values["body"]).strip():
        raise ApiError("invalid", "The message can't be empty.")
    return _write(tx, draft_id, values, "update", f"Edited the message to {who}", by)


def approve(tx: Tx, draft_id: UUID | str, edits: Mapping[str, Any], by: By) -> UUID:
    row = one(tx, draft_id)
    who = row["recipient"] or "someone"
    values = {**edits, "status": "approved"}
    return _write(tx, draft_id, values, "approve", f"Approved the message to {who}", by)


def mark_sent(tx: Tx, draft_id: UUID, by: By = USER) -> UUID | None:
    row = one(tx, draft_id)
    if row["status"] == "sent":
        return None
    if row["status"] != "approved":
        raise ApiError("conflict", "Approve the message first.")
    values = {"status": "sent", "sent_at": clock.now()}
    if row["person_id"]:
        tx.run(
            """update people set last_contact_at = %(now)s
               where id = %(id)s and user_id = %(uid)s""",
            {"id": row["person_id"], "now": clock.now()},
        )
    who = row["recipient"] or "someone"
    return _write(tx, draft_id, values, "sent", f"You sent the message to {who}", by)
