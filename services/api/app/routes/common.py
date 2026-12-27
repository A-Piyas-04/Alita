"""Shared bits of the HTTP layer: cursors and idempotent creates."""

from __future__ import annotations

import base64
import binascii
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import Header, Query

from ..db import Row, Tx
from ..errors import ApiError

Limit = Annotated[int, Query(ge=1, le=100)]
Cursor = Annotated[str | None, Query(max_length=200)]
IdempotencyKey = Annotated[str | None, Header(min_length=8, max_length=200)]


def encode_cursor(at: datetime, row_id: UUID) -> str:
    return base64.urlsafe_b64encode(f"{at.isoformat()}|{row_id}".encode()).decode()


def decode_cursor(cursor: str | None) -> tuple[datetime, UUID] | None:
    if not cursor:
        return None
    try:
        at, row_id = base64.urlsafe_b64decode(cursor.encode()).decode().split("|")
        return datetime.fromisoformat(at), UUID(row_id)
    except (ValueError, binascii.Error) as exc:
        raise ApiError("invalid", "That page link doesn't work any more.") from exc


def next_cursor(rows: list[Row], limit: int, column: str = "created_at") -> str | None:
    return encode_cursor(rows[-1][column], rows[-1]["id"]) if len(rows) == limit else None


def create_once(
    tx: Tx,
    key: str | None,
    route: str,
    make: Callable[[], Row],
    load: Callable[[UUID], Any],
) -> Any:
    """Runs `make` once per key. A repeat of the same request returns the first result."""
    if key is None:
        return load(make()["id"])
    tx.run(
        "select pg_advisory_xact_lock(hashtextextended(%(k)s, 0))",
        {"k": f"{tx.user_id}:{route}:{key}"},
    )
    seen = tx.one(
        """select entity_id from idempotency_keys
           where user_id = %(uid)s and route = %(route)s and key = %(key)s""",
        {"route": route, "key": key},
    )
    if seen is not None:
        return load(seen["entity_id"])
    row = make()
    tx.run(
        """insert into idempotency_keys (user_id, key, route, entity_id)
           values (%(uid)s, %(key)s, %(route)s, %(id)s)""",
        {"key": key, "route": route, "id": row["id"]},
    )
    return load(row["id"])
