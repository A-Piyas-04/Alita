"""Talking to MCP servers, new and old, and never doing something twice."""

from __future__ import annotations

import json
from collections.abc import Callable
from typing import Any

import httpx
import pytest

from app.tools import mcp
from app.tools.mcp import McpError, Server

TOOLS = {"tools": [{"name": "add", "description": "Adds", "inputSchema": {"type": "object"}}]}
Handler = Callable[[httpx.Request], httpx.Response]


def server(handler: Handler, token: str | None = None) -> Server:
    return Server(
        "https://mcp.example/mcp",
        token,
        resolver=lambda _: ["93.184.216.34"],
        transport=httpx.MockTransport(handler),
    )


def ok(request: httpx.Request, result: dict[str, Any]) -> httpx.Response:
    n = json.loads(request.content).get("id")
    return httpx.Response(200, json={"jsonrpc": "2.0", "id": n, "result": result})


def test_a_new_server_needs_no_handshake() -> None:
    asked: list[httpx.Request] = []

    def answer(r: httpx.Request) -> httpx.Response:
        asked.append(r)
        body = json.loads(r.content)
        meta = body["params"]["_meta"]
        assert meta["io.modelcontextprotocol/protocolVersion"] == mcp.CURRENT
        assert r.headers["mcp-method"] == body["method"]
        if body["method"] == "tools/list":
            return ok(r, TOOLS)
        assert r.headers["mcp-name"] == "add"
        return ok(r, {"content": [{"type": "text", "text": "3"}]})

    s = server(answer, "key")
    assert [t.name for t in s.tools()] == ["add"]
    assert s.call("add", {"a": 1, "b": 2}) == "3"
    assert all(r.headers["authorization"] == "Bearer key" for r in asked)
    assert all(r.url.host == "93.184.216.34" for r in asked)  # the address that was checked


def test_an_older_server_gets_its_handshake_and_a_stream_is_read() -> None:
    said: list[str] = []

    def answer(r: httpx.Request) -> httpx.Response:
        body = json.loads(r.content)
        said.append(body["method"])
        if r.headers.get("mcp-protocol-version") == mcp.CURRENT:
            return httpx.Response(400, text="Bad Request: no session")
        if body["method"] == "initialize":
            hello = {"protocolVersion": "2025-06-18", "capabilities": {}}
            made = ok(r, hello)
            made.headers["mcp-session-id"] = "s1"
            return made
        assert r.headers["mcp-session-id"] == "s1"
        if body["method"].startswith("notifications/"):
            return httpx.Response(202)
        note = {"jsonrpc": "2.0", "method": "notifications/progress", "params": {}}
        result = {"jsonrpc": "2.0", "id": body["id"], "result": TOOLS}
        stream = (
            f"data: {json.dumps(note)}\r\n\r\nevent: message\r\ndata: {json.dumps(result)}\r\n\r\n"
        )
        return httpx.Response(200, headers={"content-type": "text/event-stream"}, text=stream)

    s = server(answer)
    assert [t.name for t in s.tools()] == ["add"]
    assert said == ["tools/list", "initialize", "notifications/initialized", "tools/list"]


def test_a_lost_answer_is_unsure_and_no_connection_is_not() -> None:
    def lost(r: httpx.Request) -> httpx.Response:
        if json.loads(r.content)["method"] == "tools/list":
            return ok(r, TOOLS)
        raise httpx.ReadTimeout("gone")

    with pytest.raises(McpError) as found:
        server(lost).call("add", {})
    assert found.value.unsure

    def closed(_: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("no")

    with pytest.raises(McpError) as found:
        server(closed).call("add", {})
    assert not found.value.unsure


def test_errors_are_said_and_private_addresses_refused() -> None:
    def fails(r: httpx.Request) -> httpx.Response:
        if json.loads(r.content)["method"] == "tools/list":
            return ok(r, TOOLS)
        return ok(r, {"content": [{"type": "text", "text": "No such city"}], "isError": True})

    with pytest.raises(McpError, match="No such city"):
        server(fails).call("add", {})
    with pytest.raises(McpError) as found:
        server(lambda _: httpx.Response(401)).tools()
    assert found.value.signed_out
    inside = Server("https://internal.example/mcp", resolver=lambda _: ["10.0.0.5"])
    with pytest.raises(McpError, match="public internet"):
        inside.tools()
