"""Gmail: reading, preparing, and sending what the user has approved, word for word."""

from __future__ import annotations

import base64
import re
from email.message import EmailMessage
from typing import Any, ClassVar

import httpx
from pydantic import Field, field_validator

from .. import crypto
from ..services import files
from ..tools import google_calendar, search
from .base import Args, Call, Out, Tool, ToolTrouble, clip

API = "https://gmail.googleapis.com/gmail/v1/users/me"
ADDRESS = re.compile(r"^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$")


class Find(Args):
    query: str = Field(
        max_length=300,
        description="Like in Gmail's search: from:sam newer_than:7d is:unread invoice",
    )
    count: int = Field(5, ge=1, le=10)


class Mail(Args):
    to: list[str] = Field(min_length=1, max_length=10, description="Email addresses")
    subject: str = Field(max_length=300)
    body: str = Field(min_length=1, max_length=20_000, description="Plain text")
    file: str | None = Field(None, description="F-handle of a file to attach")
    HANDLES: ClassVar = {"file": "file"}

    @field_validator("to")
    @classmethod
    def _real(cls, value: list[str]) -> list[str]:
        bad = [v for v in value if not ADDRESS.match(v.strip())]
        if bad:
            raise ValueError("needs full email addresses")
        return [v.strip() for v in value]

    @field_validator("subject")
    @classmethod
    def _one_line(cls, value: str) -> str:
        return " ".join(value.split())


def _open(call: Call) -> tuple[httpx.Client, str]:
    from ..services import connections

    with call.tx() as tx:
        row = connections.load(tx, "gmail")
    if row is None or row["status"] != "connected":
        raise ToolTrouble("Gmail isn't connected.")
    try:
        with google_calendar.client() as http:
            token = google_calendar.access_token(http, crypto.unseal(row["credentials_enc"]))
    except google_calendar.NeedsReauth as exc:
        with call.tx() as tx:
            connections.mark(tx, "gmail", "needs_reauth", "Google needs you to connect again.")
        raise ToolTrouble("Gmail needs you to connect it again, in Settings.") from exc
    except google_calendar.GoogleDown as exc:
        raise ToolTrouble("Google didn't answer.", again=True) from exc
    return google_calendar.client(), token


def _ask(http: httpx.Client, token: str, method: str, path: str, **kwargs: Any) -> Any:
    read = method == "GET"
    try:
        r = http.request(
            method, f"{API}{path}", headers={"Authorization": f"Bearer {token}"}, **kwargs
        )
    except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
        raise ToolTrouble("Gmail can't be reached.", again=True) from exc
    except httpx.HTTPError as exc:
        raise ToolTrouble("Gmail stopped answering.", again=read, unsure=not read) from exc
    if r.status_code in (401, 403):
        raise ToolTrouble("Gmail doesn't allow that. Connect it again in Settings.")
    if r.status_code == 429:
        raise ToolTrouble("Gmail wants me to wait a little.", again=True)
    if r.status_code >= 500:
        raise ToolTrouble("Gmail has trouble.", again=read, unsure=not read)
    if r.status_code >= 400:
        raise ToolTrouble("Gmail refused that.")
    return r.json()


def _words(part: dict[str, Any]) -> str:
    """The text of a message: the plain version if there is one."""
    kind, data = part.get("mimeType", ""), (part.get("body") or {}).get("data")
    if data and kind in ("text/plain", "text/html"):
        text = base64.urlsafe_b64decode(data + "=" * (-len(data) % 4)).decode("utf-8", "replace")
        return text if kind == "text/plain" else search.readable(text)[1]
    texts = [(p.get("mimeType", ""), _words(p)) for p in part.get("parts", [])]
    plain = [t for k, t in texts if t and k != "text/html"]
    return "\n".join(plain) if plain else next((t for _, t in texts if t), "")


def _find(call: Call, a: Find) -> Out:
    http, token = _open(call)
    with http:
        found = _ask(
            http, token, "GET", "/messages", params={"q": a.query, "maxResults": a.count}
        ).get("messages", [])
        mails = [
            _ask(http, token, "GET", f"/messages/{f['id']}", params={"format": "full"})
            for f in found[: a.count]
        ]
    parts = []
    for mail in mails:
        payload = mail.get("payload") or {}
        head = {h["name"].lower(): h["value"] for h in payload.get("headers", [])}
        attached = [p["filename"] for p in payload.get("parts", []) if p.get("filename")]
        extra = f"\nAttached: {', '.join(attached)}" if attached else ""
        parts.append(
            f"From: {head.get('from', '')}\nTo: {head.get('to', '')}\n"
            f"Date: {head.get('date', '')}\nSubject: {head.get('subject', '')}{extra}\n"
            f"{clip(_words(payload), 3000)}"
        )
    if not parts:
        return Out("No mail matches.", "Found no mail like that")
    said = f"Read {len(parts)} email{'s' if len(parts) > 1 else ''}"
    return Out("\n\n---\n\n".join(parts), said, foreign=True)


def _written(call: Call, a: Mail) -> str:
    mail = EmailMessage()
    mail["To"] = ", ".join(a.to)
    mail["Subject"] = a.subject
    mail.set_content(a.body)
    if a.file:
        with call.tx() as tx:
            row = files.one(tx, a.file)
            data = files.content(tx, a.file)
        kind, sub = row["mime"].split("/", 1)
        mail.add_attachment(data, maintype=kind, subtype=sub, filename=row["name"])
    return base64.urlsafe_b64encode(mail.as_bytes()).decode()


def _draft(call: Call, a: Mail) -> Out:
    raw = _written(call, a)
    http, token = _open(call)
    with http:
        _ask(http, token, "POST", "/drafts", json={"message": {"raw": raw}})
    said = f"Left a draft to {', '.join(a.to)} in Gmail"
    return Out(said + ". Nothing was sent.", said, "https://mail.google.com/mail/#drafts")


def _send(call: Call, a: Mail) -> Out:
    raw = _written(call, a)
    http, token = _open(call)
    with http:
        _ask(http, token, "POST", "/messages/send", json={"raw": raw})
    said = f"Sent “{a.subject}” to {', '.join(a.to)}"
    return Out(said + ".", said)


TOOLS = (
    Tool(
        "email.search",
        "Looking through your mail",
        "Finds and reads their email",
        "read",
        Find,
        _find,
    ),
    Tool(
        "email.create_draft",
        "Preparing an email",
        "Leaves a draft in their Gmail. Nothing is sent",
        "prepare",
        Mail,
        _draft,
        title=lambda a: f"Put a draft to {', '.join(a.to)} in Gmail",
    ),
    Tool(
        "email.send",
        "Sending an email",
        "Sends an email, after they have approved every word of it",
        "send",
        Mail,
        _send,
        title=lambda a: f"Send “{a.subject}” to {', '.join(a.to)}",
    ),
)
