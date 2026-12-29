"""Outside calendars: connecting, syncing, writing back, and letting go cleanly."""

from __future__ import annotations

import logging
import secrets
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import crypto
from .. import models as m
from ..config import get_settings
from ..db import Row, Tx, system, user_tx
from ..errors import ApiError
from ..tools import fetch, google_calendar, ics
from ..tools.ics import CalendarEvent
from . import audit, clock, queue, world

GMAIL_SCOPES = (
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/gmail.compose",
)
NAMES = {"google_calendar": "Google Calendar", "gmail": "Gmail"}

log = logging.getLogger("alita")
Provider = Literal["google_calendar", "ics", "github", "gmail"]
ALL: tuple[Provider, ...] = ("google_calendar", "ics", "gmail", "github")
PAST = timedelta(days=1)
AHEAD = timedelta(days=60)
FULL_EVERY = timedelta(days=7)
STATE_LIFE = timedelta(minutes=10)
CALENDAR_TYPES = ("text/calendar", "text/plain", "application/octet-stream")
CALENDAR_BYTES = 5_000_000
SOURCE = {"google_calendar": "google", "ics": "ics"}


def load(tx: Tx, provider: str) -> Row | None:
    with tx.elevated():
        return tx.one(
            "select * from integrations where user_id = %(uid)s and provider = %(p)s",
            {"p": provider},
        )


def _store(tx: Tx, provider: str, **values: Any) -> None:
    names = list(values)
    with tx.elevated():
        tx.run(
            f"""insert into integrations (user_id, provider{"".join(", " + n for n in names)})
                values (%(uid)s, %(p)s{"".join(f", %({n})s" for n in names)})
                on conflict (user_id, provider) do update set
                {", ".join(f"{n} = excluded.{n}" for n in names)}""",
            {**values, "p": provider},
        )


def listing(tx: Tx) -> list[m.Integration]:
    out = []
    for provider in ALL:
        row = load(tx, provider)
        if row is not None:
            out.append(_model(row))
        else:
            ready = provider in ("ics", "github") or get_settings().google_enabled
            out.append(
                m.Integration(provider=provider, status="disconnected" if ready else "unavailable")
            )
    return out


def _model(row: Row) -> m.Integration:
    settings = row["settings"]
    found = [m.CalendarChoice(**c) for c in settings.get("calendars", [])]
    return m.Integration(**{**row, "label": settings.get("label"), "calendars": found})


def connected(tx: Tx) -> bool:
    """Is there a calendar to keep in step with?"""
    with tx.elevated():
        return bool(
            tx.one(
                """select 1 from integrations where user_id = %(uid)s and status = 'connected'
                     and provider in ('google_calendar', 'ics')"""
            )
        )


def usable(tx: Tx) -> set[str]:
    with tx.elevated():
        rows = tx.all(
            "select provider from integrations where user_id = %(uid)s and status = 'connected'"
        )
    return {r["provider"] for r in rows}


def _log(tx: Tx, action: str, summary: str, reason: str | None = None) -> None:
    audit.record(
        tx,
        actor="automation" if reason else "user",
        action=action,
        summary=summary,
        entity_type="integration",
        reason=reason,
    )


# ---------------------------------------------------------------- a private calendar link
def connect_ics(user_id: UUID, url: str) -> m.Integration:
    link = "https://" + url.removeprefix("webcal://") if url.startswith("webcal://") else url
    sealed = crypto.seal(link)
    now = clock.now()
    with user_tx(user_id) as tx:
        tz = world.profile(tx)["timezone"]
    events = _read_ics(link, tz, now)
    host = link.split("/")[2]
    with user_tx(user_id) as tx:
        _store(
            tx,
            "ics",
            credentials_enc=sealed,
            status="connected",
            last_error=None,
            last_synced_at=now,
            settings=Jsonb({"label": host}),
        )
        _log(tx, "integration.connect", f"Connected a calendar from {host}")
        _write(tx, "ics", events, now, whole=True)
        _keep_syncing(tx, now)
        row = load(tx, "ics")
    assert row is not None
    return _model(row)


def _keep_syncing(tx: Tx, now: datetime) -> None:
    from ..jobs import schedule

    schedule.ensure(tx, now)


def _read_ics(link: str, tz: str, now: datetime) -> list[CalendarEvent]:
    try:
        page = fetch.get(link, CALENDAR_TYPES, max_bytes=CALENDAR_BYTES)
        return ics.parse(page.text, tz, now - PAST, now + AHEAD)
    except (fetch.Blocked, ics.BadCalendar) as exc:
        raise ApiError("invalid", str(exc)) from exc


# ---------------------------------------------------------------- Google
def google_start(tx: Tx, provider: Literal["google_calendar", "gmail"] = "google_calendar") -> str:
    if not get_settings().google_enabled:
        more = " A private link works too." if provider == "google_calendar" else ""
        raise ApiError("conflict", f"{NAMES[provider]} isn't set up yet.{more}")
    state, verifier = secrets.token_urlsafe(32), google_calendar.new_verifier()
    with tx.elevated():
        tx.run(
            """insert into oauth_states (state, user_id, code_verifier_enc, provider)
               values (%(state)s, %(uid)s, %(verifier)s, %(provider)s)""",
            {"state": state, "verifier": crypto.seal(verifier), "provider": provider},
        )
    scopes = GMAIL_SCOPES if provider == "gmail" else google_calendar.SCOPES
    return google_calendar.auth_url(state, verifier, scopes)


def google_finish(state: str, code: str) -> str:
    """Which of the two was connected. The state is used up whatever happens next, so a link
    can't be replayed."""
    with system() as conn:
        row = conn.execute(
            """delete from oauth_states where state = %s and created_at > now() - %s
               returning user_id, code_verifier_enc, provider""",
            (state, STATE_LIFE),
        ).fetchone()
    if row is None:
        raise ApiError("conflict", "That connection link has expired. Start again from Settings.")
    user_id: UUID = row["user_id"]
    provider = row["provider"]
    with google_calendar.client() as http:
        token = google_calendar.exchange(http, code, crypto.unseal(row["code_verifier_enc"]))
    now = clock.now()
    with user_tx(user_id) as tx:
        _store(
            tx,
            provider,
            credentials_enc=crypto.seal(token),
            status="connected",
            last_error=None,
            settings=Jsonb({"label": NAMES[provider]}),
        )
        _log(tx, "integration.connect", f"Connected {NAMES[provider]}")
        if provider == "gmail":
            return "gmail"
        queue.enqueue(tx, "calendar.sync", now, {"once": True}, "calendar.sync:soon")
        _keep_syncing(tx, now)
    return str(provider)


# ---------------------------------------------------------------- syncing
def sync(user_id: UUID, now: datetime) -> int:
    """Both providers, one at a time. A broken one is marked and never stops the other."""
    changed = 0
    for provider in ("google_calendar", "ics"):
        with user_tx(user_id) as tx:
            row = load(tx, provider)
            tz = world.profile(tx)["timezone"]
        if row is None or row["status"] != "connected":
            continue
        last = row["last_synced_at"]
        # A link is only worth asking hourly.
        if provider == "ics" and last and now - last < timedelta(minutes=55):
            continue
        try:
            changed += (
                _sync_google(user_id, row, tz, now)
                if provider == "google_calendar"
                else _sync_ics(user_id, row, tz, now)
            )
        except google_calendar.NeedsReauth:
            _mark(user_id, provider, "needs_reauth", "Google needs you to connect again.")
        except google_calendar.GoogleDown:
            _mark(user_id, provider, "connected", "Google didn't answer. I'll try again.")
        except ApiError as exc:
            _mark(user_id, provider, "connected", exc.message)
    return changed


def _mark(user_id: UUID, provider: str, status: str, error: str) -> None:
    with user_tx(user_id) as tx:
        mark(tx, provider, status, error)


def mark(tx: Tx, provider: str, status: str, error: str) -> None:
    _store(tx, provider, status=status, last_error=error)


# ---------------------------------------------------------------- GitHub
def connect_github(user_id: UUID, token: str) -> m.Integration:
    """With a token they made themselves, for the repositories they chose."""
    from ..toolbox import github
    from ..toolbox.base import ToolTrouble

    sealed = crypto.seal(token)
    try:
        with github.client(token) as http:
            who = github.ask(http, "GET", "/user")["login"]
    except ToolTrouble as exc:
        raise ApiError("invalid", "GitHub doesn't accept that token.") from exc
    with user_tx(user_id) as tx:
        _store(
            tx,
            "github",
            credentials_enc=sealed,
            status="connected",
            last_error=None,
            settings=Jsonb({"label": who}),
        )
        _log(tx, "integration.connect", f"Connected GitHub as {who}")
        row = load(tx, "github")
    assert row is not None
    return _model(row)


def _sync_ics(user_id: UUID, row: Row, tz: str, now: datetime) -> int:
    events = _read_ics(crypto.unseal(row["credentials_enc"]), tz, now)
    with user_tx(user_id) as tx:
        count = _write(tx, "ics", events, now, whole=True)
        _store(tx, "ics", last_synced_at=now, last_error=None)
        return count


def choose_calendars(tx: Tx, ids: Sequence[str]) -> m.Integration:
    """Which calendars of the account count. The next sync brings them in or takes them out."""
    row = load(tx, "google_calendar")
    if row is None:
        raise ApiError("conflict", "Connect Google Calendar first.")
    known = row["settings"].get("calendars", [])
    if set(ids) - {c["id"] for c in known}:
        raise ApiError("invalid", "I don't know that calendar.")
    chosen = [{**c, "on": c["id"] in ids} for c in known]
    settings = {**row["settings"], "calendars": chosen, "full_sync_at": None}
    _store(tx, "google_calendar", settings=Jsonb(settings))
    names = [c["label"] for c in chosen if c["on"]]
    _log(tx, "integration.update", f"Reads {', '.join(names) or 'none'} from Google Calendar")
    queue.enqueue(tx, "calendar.sync", clock.now(), {"once": True}, "calendar.sync:soon")
    fresh = load(tx, "google_calendar")
    assert fresh is not None
    return _model(fresh)


def _choices(
    known: Sequence[dict[str, Any]], found: Sequence[google_calendar.Calendar]
) -> list[dict[str, Any]]:
    """What Google has now, with the user's own choices kept. New ones start as Google shows
    them."""
    on = {c["id"]: c["on"] for c in known}
    return [
        {"id": c.id, "label": c.label, "on": on.get(c.id, c.shown), "writable": c.writable}
        for c in found
    ]


def _sync_google(user_id: UUID, row: Row, tz: str, now: datetime) -> int:
    settings = row["settings"]
    full_at = settings.get("full_sync_at")
    stale = full_at is None or now - datetime.fromisoformat(full_at) > FULL_EVERY
    window = (now - PAST, now + AHEAD)
    tokens: dict[str, str | None] = {} if stale else dict(settings.get("tokens", {}))
    read: list[tuple[dict[str, Any], list[CalendarEvent], list[str], bool]] = []
    seen: set[str] = set()  # an invitation in two calendars is one event
    with google_calendar.client() as http:
        access = google_calendar.access_token(http, crypto.unseal(row["credentials_enc"]))
        calendars = settings.get("calendars", [])
        if stale or not calendars:
            calendars = _choices(calendars, google_calendar.calendars(http, access))
        for c in (c for c in calendars if c["on"]):
            token = tokens.get(c["id"])
            try:
                items, following = google_calendar.changes(http, access, token, *window, c["id"])
            except google_calendar.FullSyncNeeded:
                token = None
                items, following = google_calendar.changes(http, access, None, *window, c["id"])
            tokens[c["id"]] = following
            found = {i["id"]: google_calendar.read(i, tz) for i in items if "id" in i}
            events = [e for i, e in found.items() if e is not None and i not in seen]
            seen |= {e.external_id for e in events}
            read.append((c, events, [i for i, e in found.items() if e is None], token is None))
    on = [c["id"] for c in calendars if c["on"]]
    settings = {
        **settings,
        "calendars": calendars,
        "tokens": {k: v for k, v in tokens.items() if k in on},
        "full_sync_at": now.isoformat() if stale else full_at,
    }
    with user_tx(user_id) as tx:
        count = _forget_calendars(tx, on)
        for c, events, gone, whole in read:
            count += _write(tx, "google_calendar", events, now, whole, gone, c)
        _store(
            tx,
            "google_calendar",
            last_synced_at=now,
            last_error=None,
            settings=Jsonb(settings),
        )
        return count


def _forget_calendars(tx: Tx, on: Sequence[str]) -> int:
    """Events of calendars the user switched off. What she made herself stays."""
    return tx.run(
        """delete from events where user_id = %(uid)s and source = 'google'
           and coalesce(external_calendar, 'primary') <> all(%(on)s)""",
        {"on": list(on)},
    )


def _write(
    tx: Tx,
    provider: Provider,
    events: Sequence[CalendarEvent],
    now: datetime,
    whole: bool,
    gone: Sequence[str] = (),
    calendar: dict[str, Any] | None = None,
) -> int:
    """Bring our copies in line. `whole` means anything missing from `events` was deleted."""
    source = SOURCE[provider]
    main = calendar is None or calendar["id"] == google_calendar.PRIMARY
    of = {"cal": None if main or calendar is None else calendar["id"]}
    changed = 0
    for e in events:
        values = {
            "title": e.title,
            "starts": e.starts_at,
            "ends": e.ends_at,
            "all_day": e.all_day,
            "location": e.location,
            "notes": e.notes,
            "etag": e.etag,
            "ext": e.external_id,
            "status": "tentative" if e.tentative else "confirmed",
            "source": source,
            "flex": "flexible" if e.free else "fixed",
            "read_only": bool(calendar) and not (calendar or {}).get("writable", True),
            **of,
        }
        known = tx.run(
            """update events set title = %(title)s, starts_at = %(starts)s, ends_at = %(ends)s,
                 all_day = %(all_day)s, location = %(location)s, notes = %(notes)s,
                 external_etag = %(etag)s, status = %(status)s
               where user_id = %(uid)s and external_id = %(ext)s
                 and source = any(array[%(source)s, 'alita'])
                 and (title, starts_at, ends_at, all_day, status) is distinct from
                   (%(title)s, %(starts)s, %(ends)s, %(all_day)s, %(status)s)""",
            values,
        )
        changed += known
        if known:
            continue
        changed += tx.run(
            """insert into events (user_id, title, starts_at, ends_at, all_day, location, notes,
                 external_etag, status, source, external_id, flexibility, external_calendar,
                 read_only)
               select %(uid)s, %(title)s, %(starts)s, %(ends)s, %(all_day)s, %(location)s,
                 %(notes)s, %(etag)s, %(status)s, %(source)s, %(ext)s, %(flex)s, %(cal)s,
                 %(read_only)s
               where not exists (select 1 from events where user_id = %(uid)s
                 and external_id = %(ext)s and source = any(array[%(source)s, 'alita']))""",
            values,
        )
    if whole:
        changed += tx.run(
            """delete from events where user_id = %(uid)s and source = %(source)s
               and external_calendar is not distinct from %(cal)s
               and ends_at > %(from)s and external_id <> all(%(ids)s)""",
            {"source": source, "from": now - PAST, "ids": [e.external_id for e in events], **of},
        )
    if gone:
        changed += tx.run(
            """delete from events where user_id = %(uid)s and source = %(source)s
               and external_calendar is not distinct from %(cal)s and external_id = any(%(ids)s)""",
            {"source": source, "ids": list(gone), **of},
        )
        changed += tx.run(
            """update events set status = 'cancelled' where user_id = %(uid)s
               and source = 'alita' and external_id = any(%(ids)s) and status <> 'cancelled'""",
            {"ids": list(gone)},
        )
    if changed:
        name = "Google Calendar" if source == "google" else "your calendar link"
        _log(tx, "calendar.sync", f"Took over {changed} changes from {name}", "Regular sync")
        queue.scan_soon(tx)
    return changed


def push(user_id: UUID, event_id: str, now: datetime) -> None:
    """Writes one event to Google. Only called for approved or user-made changes."""
    with user_tx(user_id) as tx:
        connection = load(tx, "google_calendar")
        tz = world.profile(tx)["timezone"]
        event = tx.one(
            "select * from events where id = %(id)s and user_id = %(uid)s", {"id": event_id}
        )
    if event is None or connection is None or connection["status"] != "connected":
        return
    if event["source"] == "ics" or event["read_only"]:
        return
    home = event["external_calendar"]
    known = event["external_id"] is not None
    remote_id = event["external_id"] or UUID(str(event["id"])).hex
    try:
        with google_calendar.client() as http:
            access = google_calendar.access_token(
                http, crypto.unseal(connection["credentials_enc"])
            )
            if event["status"] == "cancelled":
                if known:
                    google_calendar.remove(http, access, remote_id, home)
                return
            body = google_calendar.body_of(event, tz)
            _, etag = google_calendar.save(http, access, remote_id, body, known, home)
    except google_calendar.NeedsReauth:
        _mark(user_id, "google_calendar", "needs_reauth", "Google needs you to connect again.")
        return
    with user_tx(user_id) as tx:
        tx.run(
            """update events set external_id = %(ext)s, external_etag = %(etag)s
               where id = %(id)s and user_id = %(uid)s""",
            {"ext": remote_id, "etag": etag, "id": event_id},
        )
        audit.record(
            tx,
            actor="automation",
            action="calendar.push",
            summary=f'Wrote "{event["title"]}" to Google Calendar',
            entity_type="event",
            entity_id=event_id,
            reason="You approved it or changed it yourself",
        )


def disconnect(user_id: UUID, provider: Provider) -> None:
    """Takes the permission back, and the imported events with it."""
    with user_tx(user_id) as tx:
        row = load(tx, provider)
    if row is None:
        return
    with user_tx(user_id) as tx:
        # Google takes back everything at once, so not while the other one is still in use.
        alone = len(usable(tx) & set(NAMES)) < 2
    if provider in NAMES and row["credentials_enc"] and alone:
        try:
            token = crypto.unseal(row["credentials_enc"])
        except ApiError:
            token = None
        if token:
            with google_calendar.client() as http:
                google_calendar.revoke(http, token)
    with user_tx(user_id) as tx:
        if provider in SOURCE:
            tx.run(
                "delete from events where user_id = %(uid)s and source = %(source)s",
                {"source": SOURCE[provider]},
            )
        if provider == "google_calendar":
            tx.run(
                """update events set external_id = null, external_etag = null
                   where user_id = %(uid)s and source = 'alita'"""
            )
        with tx.elevated():
            tx.run(
                "delete from integrations where user_id = %(uid)s and provider = %(p)s",
                {"p": provider},
            )
        what = {"github": "GitHub", "gmail": "Gmail"}.get(provider)
        gone = f"Disconnected {what}" if what else "Disconnected a calendar and removed its events"
        _log(tx, "integration.disconnect", gone)
        queue.scan_soon(tx)
