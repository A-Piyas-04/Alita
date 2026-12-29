"""A small client for the Model Context Protocol over HTTP: list the tools of a server, call one.

Speaks 2026-07-28, which has no handshake, and falls back to `initialize` for older servers.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any

import httpx

from . import fetch

CURRENT = "2026-07-28"
OLDER = "2025-11-25"
KNOWN = frozenset({"2025-11-25", "2025-06-18", "2025-03-26"})
WHO = {"name": "ALITA", "version": "1.0.0"}
META = "io.modelcontextprotocol/"
WRONG_VERSION = -32022
MOST_PAGES = 10


class McpError(Exception):
    """`unsure`: the server may have done it, only the answer got lost."""

    def __init__(self, message: str, unsure: bool = False, signed_out: bool = False) -> None:
        super().__init__(message)
        self.message, self.unsure, self.signed_out = message, unsure, signed_out


@dataclass(frozen=True, slots=True)
class McpTool:
    name: str
    description: str
    schema: dict[str, Any]


@dataclass
class Server:
    url: str
    token: str | None = None
    resolver: fetch.Resolver = fetch.resolve
    transport: httpx.BaseTransport | None = None
    _old: str | None = None  # the version an older server agreed to
    _session: str | None = None
    _n: int = field(default=0)

    # ------------------------------------------------------------ what one does with it
    def tools(self) -> list[McpTool]:
        out: list[McpTool] = []
        cursor: str | None = None
        for _ in range(MOST_PAGES):
            page = self._ask("tools/list", {"cursor": cursor} if cursor else {})
            for t in page.get("tools", []):
                if isinstance(t, dict) and t.get("name"):
                    schema = t.get("inputSchema")
                    out.append(
                        McpTool(
                            str(t["name"])[:128],
                            str(t.get("description") or t.get("title") or ""),
                            schema if isinstance(schema, dict) else {},
                        )
                    )
            cursor = page.get("nextCursor")
            if not cursor:
                break
        return out

    def call(self, name: str, arguments: dict[str, Any]) -> str:
        if self._old is None:
            self.tools()  # finds out how to talk to it, before anything that can't be repeated
        result = self._ask("tools/call", {"name": name, "arguments": arguments}, name)
        parts = [
            str(c.get("text", "")) if c.get("type") == "text" else f"({c.get('type', 'something')})"
            for c in result.get("content", [])
            if isinstance(c, dict)
        ]
        text = "\n".join(p for p in parts if p).strip()
        if not text and result.get("structuredContent") is not None:
            text = json.dumps(result["structuredContent"], ensure_ascii=False)
        if result.get("isError"):
            raise McpError(text[:300] or "It didn't work, and the server didn't say why.")
        return text or "Done."

    # ------------------------------------------------------------ how it is said
    def _ask(self, method: str, params: dict[str, Any], name: str | None = None) -> dict[str, Any]:
        if self._old is None:
            status, reply = self._send(method, self._signed(params), name, CURRENT)
            code = (reply.get("error") or {}).get("code") if reply else None
            if status < 400 and reply and code != WRONG_VERSION:
                return self._result(reply)
            if status not in (400, 404, 405, 406, 422) and code != WRONG_VERSION:
                raise McpError(f"The server answered with an error ({status}).")
            self._greet()
        status, reply = self._send(method, params, name, self._old or OLDER)
        if status >= 400 or not reply:
            raise McpError(f"The server answered with an error ({status}).")
        return self._result(reply)

    def _greet(self) -> None:
        hello = {"protocolVersion": OLDER, "capabilities": {}, "clientInfo": WHO}
        status, reply = self._send("initialize", hello, None, None)
        if status >= 400 or not reply:
            raise McpError("That address doesn't speak MCP.")
        version = str(self._result(reply).get("protocolVersion"))
        if version not in KNOWN:
            raise McpError("That server speaks a version of MCP I don't know.")
        self._old = version
        self._send("notifications/initialized", None, None, version)

    @staticmethod
    def _signed(params: dict[str, Any]) -> dict[str, Any]:
        meta = {"protocolVersion": CURRENT, "clientInfo": WHO, "clientCapabilities": {}}
        return {**params, "_meta": {META + k: v for k, v in meta.items()}}

    @staticmethod
    def _result(reply: dict[str, Any]) -> dict[str, Any]:
        if reply.get("error"):
            raise McpError(str(reply["error"].get("message", "It refused."))[:300])
        result = reply.get("result")
        if not isinstance(result, dict):
            raise McpError("The server sent something I couldn't read.")
        if result.get("resultType") == "input_required":
            raise McpError("That tool wants to ask something back, which I can't do yet.")
        return result

    def _send(
        self, method: str, params: dict[str, Any] | None, name: str | None, version: str | None
    ) -> tuple[int, dict[str, Any]]:
        message: dict[str, Any] = {"jsonrpc": "2.0", "method": method}
        silent = method.startswith("notifications/")
        if not silent:
            self._n += 1
            message["id"] = self._n
        if params is not None:
            message["params"] = params
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        }
        if version:
            headers["MCP-Protocol-Version"] = version
        if version == CURRENT:
            headers["Mcp-Method"] = method
            if name:
                headers["Mcp-Name"] = name
        if self._session:
            headers["Mcp-Session-Id"] = self._session
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        try:
            status, got, text = fetch.post(
                self.url,
                json.dumps(message).encode(),
                headers,
                resolver=self.resolver,
                transport=self.transport,
            )
        except fetch.Blocked as exc:
            raise McpError(str(exc)) from exc
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            raise McpError("The server can't be reached.") from exc
        except httpx.HTTPError as exc:
            raise McpError("The server stopped answering.", unsure=True) from exc
        if status in (401, 403):
            raise McpError("The server wants another key.", signed_out=True)
        self._session = got.get("mcp-session-id") or self._session
        if silent:
            return status, {}
        return status, _reply(text, got.get("content-type", ""), self._n)


def _reply(text: str, kind: str, wanted: int) -> dict[str, Any]:
    """The answer to our request, out of plain JSON or a stream with other things in it."""
    blocks = [text]
    if "text/event-stream" in kind:
        events = text.replace("\r\n", "\n").split("\n\n")
        blocks = [
            "\n".join(x[5:].lstrip() for x in e.split("\n") if x.startswith("data:"))
            for e in events
        ]
    for block in blocks:
        try:
            found = json.loads(block)
        except ValueError:
            continue
        for item in found if isinstance(found, list) else [found]:
            if isinstance(item, dict) and (item.get("id") == wanted or "error" in item):
                return item
    return {}
