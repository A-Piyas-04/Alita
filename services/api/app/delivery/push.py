"""Expo Push. A notification is claimed before it is sent, so a repeated job can't send it twice."""

from __future__ import annotations

import logging
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

import httpx

from ..db import Row, user_tx
from ..services import queue, world

log = logging.getLogger("alita")
SEND = "https://exp.host/--/api/v2/push/send"
RECEIPTS = "https://exp.host/--/api/v2/push/getReceipts"
FRESH = timedelta(hours=3)


def _post(url: str, body: Any) -> Any:
    with httpx.Client(timeout=15) as client:
        response = client.post(url, json=body, headers={"Accept": "application/json"})
        response.raise_for_status()
        return response.json()


def message(row: Row, token: str, detail: bool) -> dict[str, Any]:
    data = row["data"]
    about = data.get("block_id") if data.get("kind") == "check_in" else None
    return {
        "to": token,
        "title": row["title"] if detail else "ALITA",
        "body": row["body"] if detail else "ALITA has an update.",
        "data": {
            "route": data.get("route"),
            "notification_id": str(row["id"]),
            "task_id": data.get("task_id"),
            "check_in": about,
        },
        "channelId": "urgent" if row["urgent"] else "default",
        "categoryId": "check_in" if about else "task" if data.get("task_id") else None,
        "priority": "high" if row["urgent"] else "default",
        "sound": "default",
    }


def flush(user_id: UUID, now: datetime) -> int:
    """Sends what the filter let through to phones that use push. In-app needs nothing more."""
    with user_tx(user_id) as tx:
        devices = tx.all(
            """select * from devices where user_id = %(uid)s and push_mode = 'remote'
               and expo_push_token is not null"""
        )
        if not devices:
            return 0
        rows = tx.all(
            """update notifications set data = data || '{"pushed": true}'
               where user_id = %(uid)s and status = 'sent' and not (data ? 'pushed')
                 and created_at > %(since)s returning *""",
            {"since": now - FRESH},
        )
        detail = world.profile(tx)["lock_screen_detail"]
    if not rows:
        return 0
    batch = [message(r, d["expo_push_token"], detail) for r in rows for d in devices]
    try:
        tickets = _post(SEND, batch)["data"]
    except (httpx.HTTPError, KeyError, ValueError) as exc:
        # Better a missed buzz than two: the notification is still in the app.
        log.warning("push failed: %s", type(exc).__name__)
        with user_tx(user_id) as tx:
            tx.run(
                "update notifications set status = 'failed' where user_id = %(uid)s "
                "and id = any(%(ids)s)",
                {"ids": [r["id"] for r in rows]},
            )
        return 0
    _handle(user_id, tickets, [b["to"] for b in batch], now)
    return len(rows)


def _handle(
    user_id: UUID, tickets: Sequence[dict[str, Any]], tokens: list[str], now: datetime
) -> None:
    waiting = {t["id"]: token for t, token in zip(tickets, tokens, strict=False) if t.get("id")}
    dead = [token for t, token in zip(tickets, tokens, strict=False) if _is_dead(t)]
    with user_tx(user_id) as tx:
        if dead:
            drop(tx, dead)
        if waiting:
            queue.enqueue(
                tx,
                "push.receipts",
                now + timedelta(minutes=20),
                {"tickets": waiting},
                f"push.receipts:{next(iter(waiting))}",
            )


def _is_dead(ticket: dict[str, Any]) -> bool:
    return (ticket.get("details") or {}).get("error") == "DeviceNotRegistered"


def drop(tx: Any, tokens: Sequence[str]) -> None:
    tx.run(
        """update devices set expo_push_token = null, push_mode = 'local'
           where user_id = %(uid)s and expo_push_token = any(%(tokens)s)""",
        {"tokens": list(tokens)},
    )


def receipts(user_id: UUID, tickets: dict[str, str]) -> None:
    found = _post(RECEIPTS, {"ids": list(tickets)}).get("data", {})
    dead = [tickets[i] for i, receipt in found.items() if i in tickets and _is_dead(receipt)]
    if dead:
        with user_tx(user_id) as tx:
            drop(tx, dead)
