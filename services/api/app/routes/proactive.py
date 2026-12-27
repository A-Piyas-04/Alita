"""Today, insights, notifications and reviews."""

from __future__ import annotations

from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter

from .. import models as m
from ..auth import CurrentUser
from ..db import user_tx
from ..errors import ApiError
from ..services import briefs, clock, insights, today
from .common import Cursor, Limit, decode_cursor, next_cursor

router = APIRouter(tags=["proactive"])


@router.get("/today")
def get_today(user: CurrentUser) -> m.Today:
    with user_tx(user.id) as tx:
        return today.load(tx, clock.now())


@router.get("/insights")
def list_insights(user: CurrentUser) -> list[m.Insight]:
    with user_tx(user.id) as tx:
        return [m.Insight(**r) for r in insights.listing(tx)]


@router.post("/insights/{insight_id}/act")
def act(insight_id: UUID, body: m.ActIn, user: CurrentUser) -> m.ActOut:
    with user_tx(user.id) as tx:
        return insights.act(tx, insight_id, body.action, clock.now())


@router.post("/insights/{insight_id}/dismiss")
def dismiss(insight_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        insights.settle(tx, insight_id, "dismissed")
        return m.Done()


@router.post("/insights/{insight_id}/snooze")
def snooze(insight_id: UUID, body: m.SnoozeIn, user: CurrentUser) -> m.Done:
    now = clock.now()
    until = body.until or now + timedelta(hours=3)
    if until <= now:
        raise ApiError("invalid", "Pick a time that's still ahead.")
    with user_tx(user.id) as tx:
        insights.settle(tx, insight_id, "snoozed", until)
        return m.Done()


@router.get("/notifications")
def notifications(
    user: CurrentUser, cursor: Cursor = None, limit: Limit = 50
) -> m.Page[m.Notification]:
    before = decode_cursor(cursor)
    with user_tx(user.id) as tx:
        rows = tx.all(
            """select * from notifications where user_id = %(uid)s and status in ('sent','failed')
                 and (%(at)s::timestamptz is null or (created_at, id) < (%(at)s, %(id)s))
               order by created_at desc, id desc limit %(limit)s""",
            {
                "limit": limit,
                "at": before[0] if before else None,
                "id": before[1] if before else None,
            },
        )
    items = [m.Notification(**r) for r in rows]
    return m.Page(items=items, next_cursor=next_cursor(rows, limit))


@router.post("/notifications/read")
def read(body: m.ReadIn, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        tx.run(
            """update notifications set read_at = %(now)s where user_id = %(uid)s
               and read_at is null and (%(ids)s::uuid[] is null or id = any(%(ids)s))""",
            {"now": clock.now(), "ids": body.ids},
        )
        return m.Done()


@router.get("/reviews")
def reviews(
    user: CurrentUser, kind: Literal["morning", "evening", "weekly"] | None = None
) -> list[m.Review]:
    with user_tx(user.id) as tx:
        return [briefs.model(r) for r in briefs.listing(tx, kind)]
