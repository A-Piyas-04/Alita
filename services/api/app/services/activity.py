"""The activity feed: what changed, who did it, why, and undo."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any
from uuid import UUID

from .. import models as m
from ..db import Row, Tx
from ..engine.dates import days_text, when_text
from ..engine.types import Prefs
from . import audit, calendar, clock, queue, reminding, world

SHOWN = {
    "title": "Title",
    "name": "Name",
    "content": "Text",
    "body": "Message",
    "status": "Status",
    "due_at": "Due",
    "not_before": "Not before",
    "starts_at": "Starts",
    "ends_at": "Ends",
    "promised_due_at": "Promised",
    "proposed_due_at": "Proposed",
    "importance": "Importance",
    "estimate_minutes": "Estimate",
    "daily_minutes": "Minutes a day",
    "part_of_day": "Time of day",
    "is_locked": "Pinned",
    "progress": "Progress",
    "target_date": "Target",
    "archived_at": "Archived",
    "choice": "Choice",
    "sensitivity": "Privacy",
    "location": "Place",
    "at": "Time",
    "repeats": "Repeats",
    "days": "Days",
    "starts": "From",
    "ends": "Until",
    "takes": "Used for",
}
MOMENTS = {
    "at",
    "due_at",
    "not_before",
    "starts_at",
    "ends_at",
    "promised_due_at",
    "proposed_due_at",
}
WORDS = {
    "todo": "to do",
    "in_progress": "in progress",
    "they_owe": "owed to you",
    "i_owe": "you owe",
    "own": "only this work",
    "any": "anything",
    "none": "kept free",
}


def _say(column: str, value: Any, now: datetime, prefs: Prefs) -> str | None:
    if value is None or value == "":
        return None
    if column in MOMENTS:
        return when_text(datetime.fromisoformat(str(value)), now, prefs)
    if column == "archived_at":
        return "yes"
    if column == "days" and isinstance(value, list):
        return days_text(value)
    if column in ("starts", "ends"):
        return str(value)[:5]
    if column == "estimate_minutes":
        return f"{value} min"
    if isinstance(value, bool):
        return "yes" if value else "no"
    text = WORDS.get(str(value), str(value))
    return text if len(text) <= 160 else text[:159] + "…"


def changes(
    before: Mapping[str, Any] | None, after: Mapping[str, Any] | None, now: datetime, prefs: Prefs
) -> list[m.CardLine]:
    """The few differences a person would care about."""
    out: list[m.CardLine] = []
    before, after = before or {}, after or {}
    for table, rows in before.items():
        new = {r.get("id"): r for r in after.get(table, [])}
        for old in rows:
            now_row = new.get(old.get("id"))
            if now_row is None:
                continue
            for column, label in SHOWN.items():
                if old.get(column) != now_row.get(column):
                    name = old.get("title") or old.get("name")
                    out.append(
                        m.CardLine(
                            label=f"{name}: {label.lower()}" if len(rows) > 1 and name else label,
                            before=_say(column, old.get(column), now, prefs),
                            after=_say(column, now_row.get(column), now, prefs),
                        )
                    )
    return out[:6]


def model(row: Row, now: datetime, prefs: Prefs) -> m.Activity:
    lines = changes(row["before"], row["after"], now, prefs)
    return m.Activity(**{**row, "changes": lines})


def listing(
    tx: Tx,
    actor: str | None,
    entity: UUID | None,
    before: tuple[datetime, UUID] | None,
    limit: int,
) -> list[Row]:
    query = "select * from activity_log where user_id = %(uid)s"
    params: dict[str, Any] = {"limit": limit}
    if actor == "alita":
        query += " and actor <> 'user'"
    elif actor:
        query += " and actor = %(actor)s"
        params["actor"] = actor
    if entity:
        query += " and entity_id = %(entity)s"
        params["entity"] = entity
    if before:
        query += " and (created_at, id) < (%(b_at)s, %(b_id)s)"
        params["b_at"], params["b_id"] = before
    return tx.all(query + " order by created_at desc, id desc limit %(limit)s", params)


def undo(tx: Tx, activity_id: UUID) -> Row:
    entry = audit.undo(tx, activity_id)
    touched = {**(entry["before"] or {}), **(entry["after"] or {})}
    if "memories" in touched:
        queue.embed_soon(tx)
    if "events" in touched and entry["entity_id"]:
        event = tx.one(
            "select * from events where id = %(id)s and user_id = %(uid)s",
            {"id": entry["entity_id"]},
        )
        if event:
            calendar.push_soon(tx, event)
    if "reminders" in touched and entry["entity_id"]:
        reminding.restored(tx, entry["entity_id"])
    if {"tasks", "events", "time_blocks", "commitments"} & set(touched):
        queue.scan_soon(tx)
    return entry


def today(tx: Tx) -> tuple[datetime, Prefs]:
    return clock.now(), world.load_prefs(tx)
