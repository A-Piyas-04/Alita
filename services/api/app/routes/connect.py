"""Connecting calendars."""

from __future__ import annotations

from typing import Annotated, Literal
from urllib.parse import urlencode
from uuid import UUID

from fastapi import APIRouter, Query
from fastapi.responses import RedirectResponse

from .. import models as m
from ..auth import CurrentUser
from ..config import get_settings
from ..db import user_tx
from ..errors import ApiError
from ..services import clock, connections, doing, mcp_servers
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


@router.get("/integrations/gmail/start")
def gmail_start(user: CurrentUser) -> m.AuthStart:
    with user_tx(user.id) as tx:
        return m.AuthStart(url=connections.google_start(tx, "gmail"))


@router.post("/integrations/github")
def connect_github(body: m.GithubIn, user: CurrentUser) -> m.Integration:
    return connections.connect_github(user.id, body.token)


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
    result, tab = "connected", "calendar"
    if error or not state or not code:
        result = "cancelled"
    else:
        try:
            if connections.google_finish(state, code) == "gmail":
                tab = "connections"
        except (ApiError, NeedsReauth, GoogleDown):
            result = "failed"
    query = urlencode({"tab": tab, "google": result})
    return RedirectResponse(f"{get_settings().web_origin.split(',')[0]}/settings?{query}", 303)


@router.delete("/integrations/{provider}")
def disconnect(
    provider: Literal["google_calendar", "ics", "github", "gmail"], user: CurrentUser
) -> m.Done:
    connections.disconnect(user.id, provider)
    return m.Done()


# ---------------------------------------------------------------- tools and who may use them
@router.get("/tools")
def list_tools(user: CurrentUser) -> list[m.ToolInfo]:
    with user_tx(user.id) as tx:
        return doing.overview(tx)


@router.put("/tools/{name}")
def set_tool(name: str, body: m.GrantIn, user: CurrentUser) -> m.ToolInfo:
    with user_tx(user.id) as tx:
        return doing.grant(tx, name, body.level)


@router.get("/actions")
def list_actions(user: CurrentUser) -> list[m.Action]:
    with user_tx(user.id) as tx:
        return [m.Action(**r) for r in doing.listing(tx)]


@router.get("/mcp-servers")
def list_mcp_servers(user: CurrentUser) -> list[m.McpServer]:
    with user_tx(user.id) as tx:
        return [mcp_servers.model(r) for r in mcp_servers.listing(tx)]


@router.post("/mcp-servers", status_code=201)
def add_mcp_server(body: m.McpServerIn, user: CurrentUser) -> m.McpServer:
    return mcp_servers.add(user.id, body)


@router.post("/mcp-servers/{server_id}/check")
def check_mcp_server(server_id: UUID, user: CurrentUser) -> m.McpServer:
    return mcp_servers.check(user.id, server_id)


@router.delete("/mcp-servers/{server_id}")
def remove_mcp_server(server_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        mcp_servers.remove(tx, server_id)
    return m.Done()
