"""The answers code gives at once. No model, so they also work when there is none."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from .. import models as m
from ..db import Tx
from ..engine import quick
from ..engine.availability import day_capacity
from ..engine.dates import clock_text, minutes_text, user_day, when_text
from ..engine.types import World
from ..errors import ApiError
from . import activity, reminding, show, today, world
from .entities import By


@dataclass
class Answer:
    text: str
    cards: list[m.Card] = field(default_factory=list)
    panels: list[m.Panel] = field(default_factory=list)


def reply(tx: Tx, conversation_id: Any, message_id: Any, text: str, now: datetime) -> Answer | None:
    """None: this needs a head."""
    prefs = world.load_prefs(tx)
    asked = quick.read(text, now, prefs)
    if asked is None:
        return None
    if asked.what == "undo":
        return _undo(tx, conversation_id)
    if asked.what == "remind":
        return _remind(tx, asked, message_id, now)
    w = world.load(tx, now)
    return WAYS[asked.what](tx, w, now)


def _next(tx: Tx, w: World, now: datetime) -> Answer:
    items = today.next_items(tx, w, now)
    if not items:
        return Answer("Nothing coming up in the next day and a half. The time is yours.")
    first = items[0]
    tz = w.prefs.tz
    if first.starts_at <= now and first.ends_at:
        text = f"Right now it's {first.title}, until {clock_text(first.ends_at, tz)}."
        after = next((i for i in items[1:] if i.starts_at > now), None)
        if after:
            text += f" Then {after.title}, {when_text(after.starts_at, now, w.prefs)}."
    else:
        due = "is due" if first.kind == "due" else "is next,"
        text = f"{first.title} {due} {when_text(first.starts_at, now, w.prefs)}."
    return Answer(text)


def _day(offset: int) -> Callable[[Tx, World, datetime], Answer]:
    def answer(tx: Tx, w: World, now: datetime) -> Answer:
        which = user_day(now, w.prefs) + timedelta(days=offset)
        panel = show.day(tx, w, which, now)
        word = "today" if offset == 0 else "tomorrow"
        room = day_capacity(which, w, now)["open"]
        if not panel.rows:
            left = " more" if offset == 0 else ""
            text = f"Nothing{left} planned {word}."
        else:
            n = len(panel.rows)
            first = panel.rows[0]
            assert first.at is not None
            when = "on now" if first.at <= now else f"at {clock_text(first.at, w.prefs.tz)}"
            left = " still to come" if offset == 0 else ""
            what = f"One thing{left} {word}:" if n == 1 else f"{n} things{left} {word}. First"
            text = f"{what} {first.title}, {when}."
        if room >= 30:
            text += f" You have {minutes_text(room)} free for work."
        return Answer(text, panels=[panel] if panel.rows else [])

    return answer


def _week(tx: Tx, w: World, now: datetime) -> Answer:
    return Answer("Here are your next seven days.", panels=[show.week(tx, w, now)])


def _free(tx: Tx, w: World, now: datetime) -> Answer:
    room = day_capacity(user_day(now, w.prefs), w, now)["open"]
    busy = next((e for e in w.events if not e.all_day and e.starts_at <= now < e.ends_at), None)
    text = f"You're in {busy.title} until {clock_text(busy.ends_at, w.prefs.tz)}. " if busy else ""
    text += (
        f"About {minutes_text(room)} of working time is still free today."
        if room
        else "No working time is left free today."
    )
    return Answer(text, panels=[show.day(tx, w, user_day(now, w.prefs), now)])


WAYS: dict[str, Callable[[Tx, World, datetime], Answer]] = {
    "next": _next,
    "today": _day(0),
    "tomorrow": _day(1),
    "week": _week,
    "free": _free,
}


def _remind(tx: Tx, asked: quick.Quick, message_id: Any, now: datetime) -> Answer:
    assert asked.at is not None
    by = By("planning", "You asked in chat")
    row, activity_id = reminding.add(
        tx, asked.text, asked.at, asked.repeat, by, source_message_id=message_id
    )
    when = reminding.words(row, now, world.load_prefs(tx))
    return Answer(f"I'll remind you {when}.", cards=[card(row, when, activity_id)])


def card(row: dict[str, Any], when: str, activity_id: UUID | None) -> m.Card:
    return m.Card(
        type="reminder",
        title=row["title"],
        detail=when[:1].upper() + when[1:],
        actions=[m.CardAction(kind="edit_reminder", label="Edit", target=str(row["id"]))]
        if row["status"] == "active"
        else [],
        entity_id=row["id"],
        undo_activity_id=activity_id,
    )


def _undo(tx: Tx, conversation_id: Any) -> Answer | None:
    """Takes back everything her last answer here did, the latest first."""
    row = tx.one(
        """select cards from messages where user_id = %(uid)s and conversation_id = %(conv)s
             and role = 'alita' and status = 'complete' order by created_at desc limit 1""",
        {"conv": conversation_id},
    )
    ids = [c["undo_activity_id"] for c in (row or {}).get("cards", []) if c["undo_activity_id"]]
    left = tx.all(
        """select id, summary from activity_log where user_id = %(uid)s
             and id = any(%(ids)s::uuid[]) and undone_at is null and undoable
           order by created_at desc, id desc""",
        {"ids": ids},
    )
    if not left:
        return None
    done, stuck = [], 0
    for entry in left:
        try:
            with tx.conn.transaction():
                activity.undo(tx, entry["id"])
                done.append(entry["summary"])
        except ApiError:
            stuck += 1
    if not done:
        return Answer("That has changed since, so undoing it would lose something newer.")
    text = "Undone." if len(done) == 1 else f"Undone, all {len(done)} of them."
    if stuck:
        text = f"I undid {len(done)}. The rest has changed since, so I left it."
    detail = None if len(done) == 1 else "\n".join(done[1:])
    return Answer(text, cards=[m.Card(type="notice", title=done[0], detail=detail)])
