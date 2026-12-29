"""Connecting calendars."""

from __future__ import annotations

from typing import Annotated, Literal
from urllib.parse import urlencode

from fastapi import APIRouter, Query
from fastapi.responses import RedirectResponse

from .. import models as m
from ..auth import CurrentUser
from ..config import get_settings
from ..db import user_tx
from ..errors import ApiError
from ..services import clock, connections
from ..services.queue import enqueue
from ..tools.google_calendar import GoogleDown, NeedsReauth

router = APIRouter(tags=["integrations"])


@router.get("/integrations")
def list_integrations(user: CurrentUser) -> list[m.Integration]:
    with user_tx(user.id) as tx:
        return connections.listing(tx)


@router.post("/integrations/ics")
def connect_ics(body: m.IcsIn, user: CurrentUser) -> m.Integration:
    return connections.connect_ics(user.id, body.url)


@router.post("/integrations/sync")
def sync_now(user: CurrentUser) -> m.Done:
    """Asked for when an app opens. The worker does the work, so the app never waits for it."""
    with user_tx(user.id) as tx:
        if connections.connected(tx):
            enqueue(tx, "calendar.sync", clock.now(), {"once": True}, "calendar.sync:soon")
        return m.Done()


@router.get("/integrations/google/start")
def google_start(user: CurrentUser) -> m.AuthStart:
    with user_tx(user.id) as tx:
        return m.AuthStart(url=connections.google_start(tx))


@router.put("/integrations/google/calendars")
def google_calendars(body: m.CalendarsIn, user: CurrentUser) -> m.Integration:
    with user_tx(user.id) as tx:
        return connections.choose_calendars(tx, body.ids)


@router.get("/integrations/google/callback", include_in_schema=False)
def google_callback(
    state: Annotated[str, Query(max_length=200)] = "",
    code: Annotated[str, Query(max_length=2000)] = "",
    error: Annotated[str, Query(max_length=200)] = "",
) -> RedirectResponse:
    result = "connected"
    if error or not state or not code:
        result = "cancelled"
    else:
        try:
            connections.google_finish(state, code)
        except (ApiError, NeedsReauth, GoogleDown):
            result = "failed"
    query = urlencode({"tab": "calendar", "google": result})
    return RedirectResponse(f"{get_settings().web_origin.split(',')[0]}/settings?{query}", 303)


@router.delete("/integrations/{provider}")
def disconnect(provider: Literal["google_calendar", "ics"], user: CurrentUser) -> m.Done:
    connections.disconnect(user.id, provider)
    return m.Done()
