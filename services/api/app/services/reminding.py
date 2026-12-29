"""Reminders the user asked for. They ring at their own time, whatever else is going on."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from ..db import Row, Tx
from ..engine.dates import when_text
from ..engine.quick import following
from ..engine.reminders import Reminder
from ..engine.types import Prefs
from ..errors import ApiError
from . import clock, entities, queue
from .entities import USER, By

REPEATS = {"none": "", "daily": "every day", "weekdays": "on weekdays", "weekly": "every week"}


def listing(tx: Tx, limit: int = 100) -> list[Row]:
    return tx.all(
        """select * from reminders where user_id = %(uid)s and status = 'active'
           order by at, id limit %(limit)s""",
        {"limit": limit},
    )


def words(row: Row, now: datetime, prefs: Prefs) -> str:
    when = when_text(row["at"], now, prefs)
    often = REPEATS[row["repeats"]]
    return f"{when}, {often}" if often else when


def _schedule(tx: Tx, row: Row) -> None:
    queue.cancel(tx, f"own:{row['id']}")
    if row["status"] == "active":
        payload = {"reminder_id": str(row["id"]), "at": row["at"].isoformat()}
        key = f"own:{row['id']}:{row['at']:%Y%m%dT%H%M}"
        queue.enqueue(tx, "reminder.fire", row["at"], payload, key)


def add(
    tx: Tx, title: str, at: datetime, repeats: str = "none", by: By = USER, **more: Any
) -> tuple[Row, UUID]:
    if at <= clock.now():
        raise ApiError("invalid", "That time has passed. When should I remind you?")
    values = {"title": title.strip()[:300], "at": at, "repeats": repeats, **more}
    row, activity = entities.create(
        tx, "reminder", values, by, f'Set a reminder: "{title.strip()[:200]}"'
    )
    _schedule(tx, row)
    return row, activity


def change(
    tx: Tx, reminder_id: UUID | str, values: dict[str, Any], by: By = USER
) -> tuple[Row, UUID | None]:
    if values.get("at") and values["at"] <= clock.now():
        raise ApiError("invalid", "That time has passed. When should I remind you?")
    row, activity = entities.update(tx, "reminder", reminder_id, values, by)
    _schedule(tx, row)
    return row, activity


def cancel(tx: Tx, reminder_id: UUID | str, by: By = USER) -> tuple[Row, UUID | None]:
    title = entities.get(tx, "reminder", reminder_id)["title"]
    row, activity = entities.update(
        tx,
        "reminder",
        reminder_id,
        {"status": "cancelled"},
        by,
        f'Cancelled the reminder "{title}"',
        "cancel",
    )
    _schedule(tx, row)
    return row, activity


def restored(tx: Tx, reminder_id: UUID | str) -> None:
    """An undo put a reminder back or took it away. Its alarm follows."""
    row = tx.one(
        "select * from reminders where id = %(id)s and user_id = %(uid)s", {"id": reminder_id}
    )
    if row is None:
        queue.cancel(tx, f"own:{reminder_id}")
    else:
        _schedule(tx, row)


def _as_reminder(row: Row, at: datetime) -> Reminder:
    return Reminder(
        f"own:{row['id']}:{at:%Y%m%dT%H%M}",
        "reminder",
        row["title"],
        "You asked me to remind you.",
        at,
        f"/planner?task={row['task_id']}" if row["task_id"] else "/today",
        urgent=True,
        task_id=str(row["task_id"]) if row["task_id"] else None,
    )


def ring(tx: Tx, reminder_id: str, at: datetime, now: datetime, prefs: Prefs) -> Reminder | None:
    """Due. A repeated one is set for its next time in the same step."""
    row = tx.one(
        """select * from reminders where id = %(id)s and user_id = %(uid)s and at = %(at)s
           and status = 'active' for update""",
        {"id": reminder_id, "at": at},
    )
    if row is None:
        return None
    again = following(at, row["repeats"], prefs.tz, now)
    fresh = tx.one(
        """update reminders set last_rang_at = %(now)s, at = coalesce(%(next)s, at),
             status = case when %(next)s::timestamptz is null then 'done' else 'active' end
           where id = %(id)s and user_id = %(uid)s returning *""",
        {"id": reminder_id, "now": now, "next": again},
    )
    assert fresh is not None
    _schedule(tx, fresh)
    return _as_reminder(row, at)


def ahead(tx: Tx, now: datetime, horizon: timedelta, prefs: Prefs) -> list[Reminder]:
    """Every time one will ring in this stretch, for a phone that sets its own alarms."""
    out = []
    for row in listing(tx):
        moment: datetime | None = row["at"]
        while moment is not None and moment <= now + horizon:
            if moment > now:
                out.append(_as_reminder(row, moment))
            moment = following(moment, row["repeats"], prefs.tz, moment)
    return out
