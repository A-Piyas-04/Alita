"""Promises to and from people. The promised date has exactly one door: `confirm_new_date`."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any
from uuid import UUID

from .. import models as m
from ..db import Row, Tx
from ..engine.dates import when_text
from ..errors import ApiError, not_found
from . import audit, clock, entities, planner, world
from .entities import USER, By

SELECT = """
select c.*, coalesce(p.name, c.counterparty) as who from commitments c
left join people p on p.id = c.person_id where c.user_id = %(uid)s"""


def one(tx: Tx, commitment_id: UUID | str) -> Row:
    row = tx.one(SELECT + " and c.id = %(id)s", {"id": commitment_id})
    if row is None:
        raise not_found("That promise")
    return row


def listing(tx: Tx, status: list[str] | None = None) -> list[Row]:
    return tx.all(
        SELECT + " and c.status = any(%(status)s) order by c.promised_due_at nulls last, c.id",
        {"status": status or ["open", "renegotiating"]},
    )


def change(tx: Tx, commitment_id: UUID, values: Mapping[str, Any], by: By = USER) -> UUID | None:
    """The database refuses a new `promised_due_at` here, which reaches the user as a clear 409."""
    row = one(tx, commitment_id)
    data = dict(values)
    if data.get("status") == "fulfilled" and row["status"] != "fulfilled":
        return fulfil(tx, commitment_id, by)
    return entities.update(tx, "commitment", commitment_id, data, by)[1]


def fulfil(tx: Tx, commitment_id: UUID | str, by: By = USER) -> UUID | None:
    row = one(tx, commitment_id)
    received = row["direction"] == "they_owe"
    who = row["who"] or "them"
    summary = (
        f'{who} delivered "{row["title"]}"' if received else f'Delivered "{row["title"]}" to {who}'
    )
    return entities.update(
        tx,
        "commitment",
        commitment_id,
        {"status": "fulfilled", "fulfilled_at": clock.now()},
        by,
        summary,
        "fulfil",
    )[1]


def renegotiate(
    tx: Tx, commitment_id: UUID | str, proposed_due_at: datetime | None, by: By
) -> UUID | None:
    """Ask for a new date. `promised_due_at` stays what was agreed."""
    row = one(tx, commitment_id)
    return entities.update(
        tx,
        "commitment",
        commitment_id,
        {"status": "renegotiating", "proposed_due_at": proposed_due_at},
        by,
        f'Asking {row["who"] or "them"} for a new date for "{row["title"]}"',
        "renegotiate",
    )[1]


def confirm_new_date(tx: Tx, commitment_id: UUID, new_due_at: datetime, now: datetime) -> Row:
    """The user says the other person agreed. The only way a promise moves."""
    row = one(tx, commitment_id)
    if row["status"] not in ("open", "renegotiating"):
        raise ApiError("conflict", "That promise is already closed.")
    if new_due_at <= now:
        raise ApiError("invalid", "Pick a date that's still ahead.")
    ids = [row["task_id"]] if row["task_id"] else []
    before = audit.join(
        audit.snapshot(tx, "commitments", [commitment_id]), audit.snapshot(tx, "tasks", ids)
    )
    tx.run("select set_config('alita.counterparty_confirmed', 'true', true)")
    entities.write(
        tx,
        "commitment",
        commitment_id,
        {"promised_due_at": new_due_at, "proposed_due_at": None, "status": "open"},
    )
    tx.run("select set_config('alita.counterparty_confirmed', '', true)")
    if row["task_id"]:
        # The work was due when the promise was. Now it's due when the new one is.
        tx.run(
            """update tasks set due_at = %(due)s, due_kind = 'hard'
               where id = %(task)s and user_id = %(uid)s and status in ('todo','in_progress')
                 and (due_at is null or due_at < %(due)s)""",
            {"due": new_due_at, "task": row["task_id"]},
        )
    prefs = world.load_prefs(tx)
    who = row["who"] or "They"
    audit.record(
        tx,
        actor="user",
        action="commitment.confirm_new_date",
        summary=f'{who} agreed to {when_text(new_due_at, now, prefs)} for "{row["title"]}"',
        entity_type="commitment",
        entity_id=commitment_id,
        reason="You confirmed the other person agreed",
        before=before,
        after=audit.join(
            audit.snapshot(tx, "commitments", [commitment_id]), audit.snapshot(tx, "tasks", ids)
        ),
    )
    entities.watch(tx, "commitment", USER)
    return one(tx, commitment_id)


def declined(tx: Tx, commitment_id: UUID, now: datetime) -> tuple[str, list[dict[str, str]]]:
    """They said no: the old date stands, and here is what's left to try."""
    row = one(tx, commitment_id)
    if row["status"] not in ("open", "renegotiating"):
        raise ApiError("conflict", "That promise is already closed.")
    entities.update(
        tx,
        "commitment",
        commitment_id,
        {"status": "open", "proposed_due_at": None},
        USER,
        f'{row["who"] or "They"} didn\'t agree to a new date for "{row["title"]}"',
        "declined",
    )
    options: list[dict[str, str]] = []
    message = "Then the original date stands."
    if row["task_id"]:
        try:
            recovery, w = planner.find_slot(tx, row["task_id"], now)
        except ApiError:
            recovery, w = None, None
        if recovery and w and recovery.slot_start:
            slot = when_text(recovery.slot_start, now, w.prefs)
            message += f" The earliest real slot is {slot}."
            options.append({"kind": "recover", "label": f"Work on it {slot}"})
        options.append({"kind": "shorten", "label": "Deliver a smaller version first"})
    options.append({"kind": "renegotiate", "label": "Offer a different date"})
    options.append({"kind": "cancel", "label": "Tell them you can't do it"})
    return message, options


def model(row: Row) -> m.Commitment:
    return m.Commitment(**row)
