"""Things that happened, handed to the work that waits for them. The database writes them down
together with the change itself, so none gets lost and none is made up."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from ..ai.redact import redact
from ..db import Row, Tx, service_tx, system
from ..engine.dates import at, user_day
from ..errors import ApiError, not_found
from . import clock, queue, work, world

HOOK_BYTES = 32_000
HOOK_CHARS = 12_000
AN_HOUR = 30  # calls one address takes
LATER = timedelta(minutes=10)
SAID = {
    "calendar": "Your calendar changed",
    "file": "You added a file",
    "task_done": "You finished a task",
    "task_missed": "Planned work didn't happen",
    "hook": "Another app called",
}


def deliver(tx: Tx, now: datetime) -> None:
    """Everything since the last time becomes one run for each piece of work that listens."""
    news = tx.all(
        """select * from domain_events where user_id = %(uid)s and handled_at is null
           order by id for update"""
    )
    listening = tx.all(
        """select * from workflows where user_id = %(uid)s and status = 'active'
             and event is not null"""
    )
    waiting: set[int] = set()
    for row in listening:
        mine = [n for n in news if _for(n, row)]
        if not mine:
            continue
        if row["expires_at"] and row["expires_at"] <= now:
            tx.run(
                """update workflows set status = 'finished'
                   where id = %(id)s and user_id = %(uid)s""",
                {"id": row["id"]},
            )
        elif work.alive(tx, row["id"]) or len(work.alive(tx)) >= work.AT_ONCE:
            waiting |= {n["id"] for n in mine}
        elif _today(tx, row, now) < work.EVENTS_A_DAY:
            _start(tx, row, mine)
    tx.run(
        """update domain_events set handled_at = %(now)s
           where user_id = %(uid)s and id = any(%(ids)s)""",
        {"now": now, "ids": [n["id"] for n in news if n["id"] not in waiting]},
    )
    if waiting:
        later = now + LATER
        queue.enqueue(tx, "events.deliver", later, {}, f"events.deliver:{later:%Y%m%d%H%M}")


def _for(news: Row, row: Row) -> bool:
    if news["workflow_id"]:
        return bool(news["workflow_id"] == row["id"])
    return bool(news["kind"] == row["event"])


def _today(tx: Tx, row: Row, now: datetime) -> int:
    prefs = world.load_prefs(tx)
    start = at(user_day(now, prefs), prefs.sleep_end, prefs.tz)
    count: int = tx.value(
        """select count(*) from workflow_runs where user_id = %(uid)s and workflow_id = %(id)s
             and started_at >= %(since)s and starts_with(key, 'event:')""",
        {"id": row["id"], "since": min(start, now)},
    )
    return count


def _start(tx: Tx, row: Row, news: Sequence[Row]) -> None:
    names = list(dict.fromkeys(n["title"] for n in news if n["title"]))
    because = SAID[row["event"]] + (f": {', '.join(names[:5])}" if names else "")
    data = "\n\n".join(n["data"] for n in news if n["data"])[: 2 * HOOK_CHARS]
    if row["event"] == "calendar":
        # Anybody can send an invitation, and its title is theirs.
        data = "\n".join(names[:20])
    work.start(tx, row, f"event:{news[-1]['id']}", because, data or None)


def call(token: str, body: str) -> None:
    """Another app has something to say. It may start this one piece of work, and nothing else."""
    now = clock.now()
    with system() as conn:
        row: dict[str, Any] | None = conn.execute(
            """select id, user_id from workflows
               where hook_hash = %s and event = 'hook' and status in ('active', 'paused')""",
            (work.hash_of(token),),
        ).fetchone()
    if row is None:
        raise not_found("That address")
    with service_tx(UUID(str(row["user_id"]))) as tx:
        lately = tx.value(
            """select count(*) from domain_events where user_id = %(uid)s
                 and workflow_id = %(id)s and created_at > %(since)s""",
            {"id": row["id"], "since": now - timedelta(hours=1)},
        )
        if lately >= AN_HOUR:
            raise ApiError("rate_limited", "That's too many calls for one hour.")
        tx.run(
            """insert into domain_events (user_id, kind, workflow_id, data, created_at)
               values (%(uid)s, 'hook', %(id)s, %(data)s, %(now)s)""",
            {"id": row["id"], "data": redact(body.strip())[0][:HOOK_CHARS], "now": now},
        )
        queue.enqueue(tx, "events.deliver", now, {}, f"events.deliver:{now:%Y%m%d%H%M%S}")
