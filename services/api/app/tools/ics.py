"""Reads a calendar file into plain events, with repeats already worked out."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

import icalendar
import recurring_ical_events

from ..engine.dates import at, to_utc


class BadCalendar(Exception):
    pass


@dataclass(frozen=True, slots=True)
class CalendarEvent:
    external_id: str
    title: str
    starts_at: datetime
    ends_at: datetime
    all_day: bool
    location: str | None
    notes: str | None
    tentative: bool = False
    free: bool = False
    etag: str | None = None


def _utc(value: datetime | date, tz: str) -> datetime:
    if not isinstance(value, datetime):
        return at(value, time(0), tz)
    return to_utc(value, tz) if value.tzinfo is None else value.astimezone(UTC)


def _text(event: Any, name: str, limit: int) -> str | None:
    value = str(event.get(name) or "").strip()
    return value[:limit] or None


def parse(data: str, tz: str, start: datetime, end: datetime) -> list[CalendarEvent]:
    try:
        calendar = icalendar.Calendar.from_ical(data)
        found = recurring_ical_events.of(calendar, skip_bad_series=True).between(start, end)
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise BadCalendar("That file isn't a calendar I can read.") from exc
    out: dict[str, CalendarEvent] = {}
    for event in found:
        if str(event.get("STATUS", "")).upper() == "CANCELLED" or "DTSTART" not in event:
            continue
        first = event["DTSTART"].dt
        all_day = not isinstance(first, datetime)
        starts = _utc(first, tz)
        last = event["DTEND"].dt if "DTEND" in event else None
        ends = _utc(last, tz) if last is not None else starts
        if ends <= starts:
            ends = (
                _utc(first + timedelta(days=1), tz) if all_day else starts + timedelta(minutes=30)
            )
        uid = str(event.get("UID") or f"{starts.isoformat()}-{event.get('SUMMARY', '')}")
        key = f"{uid}:{starts:%Y%m%dT%H%M}"[:900]
        out[key] = CalendarEvent(
            key,
            _text(event, "SUMMARY", 300) or "Busy",
            starts,
            ends,
            all_day,
            _text(event, "LOCATION", 500),
            _text(event, "DESCRIPTION", 2000),
            tentative=str(event.get("STATUS", "")).upper() == "TENTATIVE",
            free=str(event.get("TRANSP", "")).upper() == "TRANSPARENT",
        )
    return sorted(out.values(), key=lambda e: (e.starts_at, e.external_id))
