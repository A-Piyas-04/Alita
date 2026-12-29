"""Servers the user added over MCP. Their tools join the others, and are asked about by default."""

from __future__ import annotations

import re
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import ConfigDict

from .. import crypto
from .. import models as m
from ..ai.redact import redact
from ..db import Row, Tx, user_tx
from ..errors import ApiError, not_found
from ..toolbox.base import Args, Call, Out, Tool, ToolTrouble, clip
from ..tools.mcp import McpError, McpTool, Server
from . import audit, clock

MOST = 8
MOST_TOOLS = 40
SHOWN = 20_000


class Anything(Args):
    """What a server asks for is only known when it is asked, so it is passed on as it is."""

    model_config = ConfigDict(extra="allow")


def server(row: Row) -> Server:
    token = crypto.unseal(row["credentials_enc"]) if row["credentials_enc"] else None
    return Server(row["url"], token)


def listing(tx: Tx) -> list[Row]:
    with tx.elevated():
        return tx.all("select * from mcp_servers where user_id = %(uid)s order by created_at")


def one(tx: Tx, server_id: UUID) -> Row:
    with tx.elevated():
        row = tx.one(
            "select * from mcp_servers where id = %(id)s and user_id = %(uid)s", {"id": server_id}
        )
    if row is None:
        raise not_found("That server")
    return row


def model(row: Row) -> m.McpServer:
    return m.McpServer(**{**row, "tools": [t["name"] for t in row["tools"]]})


def _plain(tools: list[McpTool]) -> list[dict[str, Any]]:
    return [
        {"name": t.name, "what": clip(" ".join(t.description.split()), 300), "schema": t.schema}
        for t in tools[:MOST_TOOLS]
    ]


def add(user_id: UUID, body: m.McpServerIn) -> m.McpServer:
    sealed = crypto.seal(body.token) if body.token else None
    try:
        found = Server(body.url, body.token).tools()
    except McpError as exc:
        raise ApiError("invalid", exc.message) from exc
    slug = re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-")[:30] or "server"
    with user_tx(user_id) as tx:
        there = listing(tx)
        if len(there) >= MOST:
            raise ApiError("conflict", f"{MOST} servers is as many as I can keep an eye on.")
        taken = {r["slug"] for r in there}
        n = 2
        base = slug
        while slug in taken:
            slug, n = f"{base}-{n}", n + 1
        with tx.elevated():
            row = tx.one(
                """insert into mcp_servers (user_id, slug, name, url, credentials_enc, tools,
                     checked_at)
                   values (%(uid)s, %(slug)s, %(name)s, %(url)s, %(token)s, %(tools)s, %(now)s)
                   returning *""",
                {
                    "slug": slug,
                    "name": body.name,
                    "url": body.url,
                    "token": sealed,
                    "tools": Jsonb(_plain(found)),
                    "now": clock.now(),
                },
            )
        assert row is not None
        _log(tx, "connect", f"Connected {body.name}, with {len(found)} tools")
        return model(row)


def check(user_id: UUID, server_id: UUID) -> m.McpServer:
    """Asks again what it can do. Tools that are new start with a question, like all of them."""
    with user_tx(user_id) as tx:
        row = one(tx, server_id)
    status, error, tools = "connected", None, row["tools"]
    try:
        tools = _plain(server(row).tools())
    except McpError as exc:
        status = "needs_reauth" if exc.signed_out else "failing"
        error = exc.message
    with user_tx(user_id) as tx:
        with tx.elevated():
            tx.run(
                """update mcp_servers set status = %(status)s, last_error = %(error)s,
                     tools = %(tools)s, checked_at = %(now)s
                   where id = %(id)s and user_id = %(uid)s""",
                {
                    "status": status,
                    "error": error,
                    "tools": Jsonb(tools),
                    "now": clock.now(),
                    "id": server_id,
                },
            )
        return model(one(tx, server_id))


def remove(tx: Tx, server_id: UUID) -> None:
    row = one(tx, server_id)
    with tx.elevated():
        tx.run("delete from mcp_servers where id = %(id)s and user_id = %(uid)s", {"id": server_id})
    tx.run(
        "delete from tool_grants where user_id = %(uid)s and starts_with(tool, %(prefix)s)",
        {"prefix": f"mcp.{row['slug']}."},
    )
    _log(tx, "disconnect", f"Disconnected {row['name']}")


def _log(tx: Tx, what: str, summary: str) -> None:
    audit.record(tx, actor="user", action=f"integration.{what}", summary=summary)


def tools(tx: Tx) -> list[Tool]:
    return [_tool(r, t) for r in listing(tx) if r["status"] == "connected" for t in r["tools"]]


def _tool(row: Row, t: dict[str, Any]) -> Tool:
    def run(_: Call, args: Anything) -> Out:
        given = args.model_extra or {}
        try:
            text = server(row).call(t["name"], given)
        except McpError as exc:
            raise ToolTrouble(exc.message, unsure=exc.unsure) from exc
        said = f"{row['name']} answered: {clip(' '.join(text.split()), 200)}"
        return Out(clip(redact(text)[0], SHOWN), said, foreign=True)

    return Tool(
        f"mcp.{row['slug']}.{t['name']}",
        f"Asking {row['name']}",
        t["what"] or t["name"],
        "act",  # what it says about itself proves nothing
        Anything,
        run,
        outside=True,
        title=lambda _: f"Use {t['name'].replace('_', ' ')} of {row['name']}",
        schema=t["schema"],
    )
