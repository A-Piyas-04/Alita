"""Events, whichever calendar they live in."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any
from uuid import UUID

from ..db import Row, Tx
from ..errors import ApiError
from . import clock, entities, queue

READ_ONLY = ApiError(
    "conflict", "That event comes from a calendar I can only read. Change it there."
)
SYNCED = {"title", "starts_at", "ends_at", "location", "notes", "status", "all_day"}


def push_soon(tx: Tx, row: Row) -> None:
    """The user edited an event that lives in Google, so the change goes there too."""
    if row["source"] == "google" or (row["source"] == "alita" and row["external_id"]):
        queue.enqueue(
            tx, "calendar.push", clock.now(), {"event_id": str(row["id"])}, f"push:{row['id']}"
        )


def change_event(tx: Tx, event_id: UUID, values: Mapping[str, Any]) -> Row:
    row = entities.get(tx, "event", event_id)
    if (row["source"] == "ics" or row["read_only"]) and SYNCED & set(values):
        raise READ_ONLY
    data = {k: v for k, v in values.items() if v is not None or k not in ("starts_at", "ends_at")}
    if "starts_at" in data and "ends_at" not in data:
        data["ends_at"] = data["starts_at"] + (row["ends_at"] - row["starts_at"])
    start, end = {**row, **data}["starts_at"], {**row, **data}["ends_at"]
    if end <= start:
        raise ApiError("invalid", "The end has to come after the start.")
    changed, activity = entities.update(tx, "event", event_id, data)
    if activity and SYNCED & set(data):
        push_soon(tx, changed)
    return changed


def remove_event(tx: Tx, event_id: UUID) -> UUID | None:
    """Events that exist elsewhere are cancelled, so the next sync doesn't bring them back."""
    row = entities.get(tx, "event", event_id)
    if row["source"] == "ics" or row["read_only"]:
        raise READ_ONLY
    if row["external_id"]:
        changed, activity = entities.update(
            tx,
            "event",
            event_id,
            {"status": "cancelled"},
            summary=f'Cancelled "{row["title"]}"',
            action="cancel",
        )
        push_soon(tx, changed)
        return activity
    return entities.delete(tx, "event", event_id)
