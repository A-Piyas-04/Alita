"""Putting work in the `jobs` table. Clients can't see it, so every call steps outside RLS."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any

from psycopg.types.json import Jsonb

from ..db import Tx
from . import clock

DEBOUNCE = timedelta(minutes=2)


def enqueue(
    tx: Tx,
    kind: str,
    run_at: datetime | None = None,
    payload: Mapping[str, Any] | None = None,
    dedupe_key: str | None = None,
) -> bool:
    """False when the same job is already waiting."""
    with tx.elevated():
        added = tx.run(
            """insert into jobs (user_id, type, payload, run_at, dedupe_key)
               values (%(uid)s, %(kind)s, %(payload)s, %(run_at)s, %(key)s)
               on conflict (user_id, dedupe_key)
                 where dedupe_key is not null and status in ('queued','running') do nothing""",
            {
                "kind": kind,
                "payload": Jsonb(dict(payload or {})),
                "run_at": run_at or clock.now(),
                "key": dedupe_key,
            },
        )
    return added == 1


def scan_soon(tx: Tx) -> None:
    enqueue(tx, "signals.scan", clock.now() + DEBOUNCE, {"once": True}, "signals.scan:soon")


def adapt_soon(tx: Tx) -> None:
    """Their week looks different now, so the plan gets worked out again, once."""
    enqueue(tx, "plan.adapt", clock.now() + timedelta(seconds=30), dedupe_key="plan.adapt")


def embed_soon(tx: Tx) -> None:
    enqueue(tx, "memory.embed", clock.now(), dedupe_key="memory.embed")


def think_again(tx: Tx, why: str) -> None:
    """The day isn't going to plan. She goes over it once, not after every setback."""
    now = clock.now()
    with tx.elevated():
        already = tx.one(
            """select 1 from jobs where user_id = %(uid)s and type = 'team.think'
               and run_at > %(since)s limit 1""",
            {"since": now - timedelta(hours=12)},
        )
    if already is None:
        enqueue(tx, "team.think", now + timedelta(minutes=1), {"why": why}, "team.think")


def cancel(tx: Tx, dedupe_prefix: str) -> None:
    with tx.elevated():
        tx.run(
            """delete from jobs where user_id = %(uid)s and status = 'queued'
               and starts_with(dedupe_key, %(prefix)s)""",
            {"prefix": dedupe_prefix},
        )
