"""The small part of Google's OAuth and Calendar APIs that ALITA needs."""

from __future__ import annotations

import base64
import hashlib
import secrets
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any
from urllib.parse import quote, urlencode

import httpx

from ..config import get_settings
from ..engine.dates import at, to_local
from .ics import CalendarEvent

AUTH = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN = "https://oauth2.googleapis.com/token"
REVOKE = "https://oauth2.googleapis.com/revoke"
API = "https://www.googleapis.com/calendar/v3"
PRIMARY = "primary"
# Birthdays and public holidays are kept by Google itself. They would only fill the day.
SYSTEM = "group.v.calendar.google.com"
SCOPES = (
    "https://www.googleapis.com/auth/calendar.events",
    "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
)


@dataclass(frozen=True, slots=True)
class Calendar:
    id: str  # `primary` for the main one
    label: str
    shown: bool  # whether the user shows it in Google Calendar
    writable: bool


class NeedsReauth(Exception):
    """The user took the permission back, or Google expired it."""


class FullSyncNeeded(Exception):
    """The sync token is too old (410)."""


class GoogleDown(Exception):
    pass


def client() -> httpx.Client:
    return httpx.Client(timeout=15)


def redirect_uri() -> str:
    return f"{get_settings().api_url}/v1/integrations/google/callback"


def new_verifier() -> str:
    return secrets.token_urlsafe(64)


def auth_url(state: str, verifier: str, scopes: Sequence[str] = SCOPES) -> str:
    digest = hashlib.sha256(verifier.encode()).digest()
    query = {
        "client_id": get_settings().google_oauth_client_id,
        "redirect_uri": redirect_uri(),
        "response_type": "code",
        "scope": " ".join(scopes),
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
        "code_challenge": base64.urlsafe_b64encode(digest).rstrip(b"=").decode(),
        "code_challenge_method": "S256",
    }
    return f"{AUTH}?{urlencode(query)}"


def _token(http: httpx.Client, form: dict[str, str]) -> dict[str, Any]:
    s = get_settings()
    secret = s.google_oauth_client_secret
    form |= {
        "client_id": s.google_oauth_client_id,
        "client_secret": secret.get_secret_value() if secret else "",
    }
    try:
        r = http.post(TOKEN, data=form)
    except httpx.HTTPError as exc:
        raise GoogleDown from exc
    if r.status_code in (400, 401):
        raise NeedsReauth
    if r.status_code != 200:
        raise GoogleDown
    body: dict[str, Any] = r.json()
    return body


def exchange(http: httpx.Client, code: str, verifier: str) -> str:
    """The refresh token. Without one there is nothing to keep, so the user has to try again."""
    body = _token(
        http,
        {
            "grant_type": "authorization_code",
            "code": code,
            "code_verifier": verifier,
            "redirect_uri": redirect_uri(),
        },
    )
    if not body.get("refresh_token"):
        raise NeedsReauth
    return str(body["refresh_token"])


def access_token(http: httpx.Client, refresh_token: str) -> str:
    body = _token(http, {"grant_type": "refresh_token", "refresh_token": refresh_token})
    return str(body["access_token"])


def revoke(http: httpx.Client, refresh_token: str) -> None:
    try:
        http.post(REVOKE, data={"token": refresh_token})
    except httpx.HTTPError:
        return  # The token is deleted on our side either way.


def _call(http: httpx.Client, method: str, url: str, token: str, **kwargs: Any) -> httpx.Response:
    try:
        r = http.request(method, url, headers={"Authorization": f"Bearer {token}"}, **kwargs)
    except httpx.HTTPError as exc:
        raise GoogleDown from exc
    if r.status_code == 401:
        raise NeedsReauth
    if r.status_code == 410 and method == "GET":
        raise FullSyncNeeded
    if r.status_code >= 500 or r.status_code in (403, 429):
        raise GoogleDown
    return r


def _events(calendar: str | None) -> str:
    return f"{API}/calendars/{quote(calendar or PRIMARY, safe='')}/events"


def calendars(http: httpx.Client, token: str) -> list[Calendar]:
    """Every calendar whose details the user may see, the main one first."""
    out: list[Calendar] = []
    params: dict[str, Any] = {"minAccessRole": "reader", "maxResults": 250}
    while True:
        r = _call(http, "GET", f"{API}/users/me/calendarList", token, params=params)
        if r.status_code != 200:
            raise GoogleDown
        body = r.json()
        for c in body.get("items", []):
            main = bool(c.get("primary"))
            if not main and str(c["id"]).endswith(SYSTEM):
                continue
            out.append(
                Calendar(
                    PRIMARY if main else str(c["id"]),
                    str(c.get("summaryOverride") or c.get("summary") or c["id"])[:200],
                    main or bool(c.get("selected")),
                    c.get("accessRole") in ("owner", "writer"),
                )
            )
        if not body.get("nextPageToken"):
            return sorted(out, key=lambda c: (c.id != PRIMARY, c.label.lower()))
        params["pageToken"] = body["nextPageToken"]


def changes(
    http: httpx.Client,
    token: str,
    sync_token: str | None,
    start: datetime,
    end: datetime,
    calendar: str | None = None,
) -> tuple[list[dict[str, Any]], str | None]:
    """Everything in the window, or only what changed since `sync_token`."""
    params: dict[str, Any] = {"singleEvents": "true", "maxResults": 250}
    if sync_token:
        params["syncToken"] = sync_token
    else:
        params |= {"timeMin": start.isoformat(), "timeMax": end.isoformat()}
    items: list[dict[str, Any]] = []
    while True:
        r = _call(http, "GET", _events(calendar), token, params=params)
        if r.status_code != 200:
            raise GoogleDown
        body = r.json()
        items += body.get("items", [])
        page = body.get("nextPageToken")
        if not page:
            return items, body.get("nextSyncToken")
        params["pageToken"] = page


def _moment(value: dict[str, str], tz: str) -> tuple[datetime, bool]:
    if "dateTime" in value:
        return datetime.fromisoformat(value["dateTime"]).astimezone(UTC), False
    return at(date.fromisoformat(value["date"]), time(0), tz), True


def read(item: dict[str, Any], tz: str) -> CalendarEvent | None:
    """None for cancelled or unusable items."""
    if item.get("status") == "cancelled" or "start" not in item or "end" not in item:
        return None
    starts, all_day = _moment(item["start"], tz)
    ends, _ = _moment(item["end"], tz)
    if ends <= starts:
        ends = starts + timedelta(minutes=30)
    declined = any(
        a.get("self") and a.get("responseStatus") == "declined" for a in item.get("attendees", [])
    )
    if declined:
        return None
    return CalendarEvent(
        item["id"],
        str(item.get("summary") or "Busy")[:300],
        starts,
        ends,
        all_day,
        str(item["location"])[:500] if item.get("location") else None,
        str(item["description"])[:2000] if item.get("description") else None,
        tentative=item.get("status") == "tentative",
        free=item.get("transparency") == "transparent",
        etag=item.get("etag"),
    )


def body_of(row: dict[str, Any], tz: str) -> dict[str, Any]:
    if row["all_day"]:
        start = {"date": to_local(row["starts_at"], tz).date().isoformat()}
        end = {"date": to_local(row["ends_at"], tz).date().isoformat()}
        if start == end:
            next_day = to_local(row["ends_at"], tz).date() + timedelta(days=1)
            end = {"date": next_day.isoformat()}
    else:
        start = {"dateTime": row["starts_at"].astimezone(UTC).isoformat(), "timeZone": tz}
        end = {"dateTime": row["ends_at"].astimezone(UTC).isoformat(), "timeZone": tz}
    return {
        "summary": row["title"],
        "location": row["location"] or "",
        "description": row["notes"] or "",
        "start": start,
        "end": end,
    }


def save(
    http: httpx.Client,
    token: str,
    event_id: str,
    body: dict[str, Any],
    known: bool,
    calendar: str | None = None,
) -> tuple[str, str | None]:
    """(id, etag). The id is ours, so repeating a create updates instead of adding a twin."""
    events = _events(calendar)
    if not known:
        r = _call(http, "POST", events, token, json={**body, "id": event_id})
        if r.status_code == 200:
            return event_id, r.json().get("etag")
        if r.status_code != 409:
            raise GoogleDown
    r = _call(http, "PATCH", f"{events}/{quote(event_id, safe='')}", token, json=body)
    if r.status_code != 200:
        raise GoogleDown
    return event_id, r.json().get("etag")


def remove(http: httpx.Client, token: str, event_id: str, calendar: str | None = None) -> None:
    _call(http, "DELETE", f"{_events(calendar)}/{quote(event_id, safe='')}", token)
