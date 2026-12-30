"""The part of a turn that is about being there: what may change at all, reminders, what she says
aloud, what she puts on the screen, and what "that one" will mean in the next message."""

from __future__ import annotations

from collections.abc import Sequence
from datetime import timedelta
from typing import TYPE_CHECKING, Any
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..ai.context import HANDLE, PREFIX
from ..ai.schemas import Go, ReminderSet, TurnResult
from ..engine import conversation
from ..engine.dates import user_day
from ..errors import ApiError
from . import instant, reminding, show

if TYPE_CHECKING:
    from .apply_turn import Turn

WHAT_IF = "That was a what-if, so nothing changed."
CARD_KIND: dict[str, str] = {
    **{"task_created": "task", "task_updated": "task", "check_in": "block"},
    **{"event_created": "event", "event_updated": "event"},
    **{"commitment": "commitment", "reminder": "reminder", "work": "work"},
}
OPENS_ON: dict[str, m.ScreenName] = {
    **{"task": "tasks", "event": "planner", "block": "planner", "reminder": "planner"},
    **{"work": "work", "file": "files"},
    **{"commitment": "life", "goal": "life", "project": "life", "person": "life"},
}


# ---------------------------------------------------------------- what may change
def held_back(t: Turn, r: TurnResult) -> TurnResult:
    """Someone thinking aloud doesn't find their week rearranged. Returns what may be done."""
    gate = conversation.gate(r.intent, t.message)
    if gate == "open":
        return r
    if gate == "closed":
        if _would_change(r):
            t.note(WHAT_IF)
        said = {"intent", "topic", "questions", "show", "go", "speech", "reply"}
        return TurnResult(**r.model_dump(include=said))
    new = [x.title for x in r.tasks_create] + [x.title for x in r.events_create]
    new += [x.title for x in r.commitments_create]
    new += [x.title for x in r.profile_changes if x.change == "add"]
    new += [x.text for x in r.reminders if not x.id]
    new += [x.title for x in r.work]
    if not new:
        return r
    t.card(
        "notice",
        "Not on any list yet",
        ", ".join(dict.fromkeys(new)),
        actions=[m.CardAction(kind="quick_add", label="Add it", target=new[0])],
    )
    return r.model_copy(
        update={
            "tasks_create": [],
            "events_create": [],
            "commitments_create": [],
            "profile_changes": [x for x in r.profile_changes if x.change != "add"],
            "reminders": [x for x in r.reminders if x.id],
            "work": [],
        }
    )


def _would_change(r: TurnResult) -> bool:
    return (
        r.replan != "none"
        or bool(r.use)
        or any(
            getattr(r, name)
            for name in (
                *(
                    "tasks_create",
                    "tasks_update",
                    "events_create",
                    "events_update",
                    "moves",
                    "week",
                ),
                *("commitments_create", "commitments_update", "profile_changes", "reminders"),
                *("work", "work_changes"),
            )
        )
    )


# ---------------------------------------------------------------- reminders
def reminders(t: Turn, items: Sequence[ReminderSet]) -> None:
    for item in items:
        try:
            _reminder(t, item)
        except ApiError as exc:
            t.note(exc.message)


def _reminder(t: Turn, item: ReminderSet) -> None:
    known = t.ctx.handles.find(item.id, "reminder")
    if item.id and known is None:
        t.missing("reminder")
        return
    by = t.by("planning")
    if known and item.cancel:
        row, activity = reminding.cancel(t.tx, known, by)
        t.did_it("planning", f"cancelled the reminder “{row['title']}”")
        t.cards.append(instant.card(row, "cancelled", activity).model_dump(mode="json"))
        return
    at = t.moment(item.at, item.text or "the reminder")
    title = " ".join(item.text.split())
    if known:
        values: dict[str, Any] = {"at": at, "title": title, "repeats": item.repeat}
        changes = {k: v for k, v in values.items() if v}  # not mentioned, not changed
        row, activity = reminding.change(t.tx, known, changes, by)
    elif at is None or not title:
        t.note("Tell me when, and I'll remind you.")
        return
    else:
        twin = next(
            (r for r in reminding.listing(t.tx) if r["title"] == title and r["at"] == at), None
        )
        if twin:
            t.repeats += 1
            return
        row, activity = reminding.add(
            t.tx, title, at, item.repeat or "none", by, source_message_id=t.message_id
        )
    when = reminding.words(row, t.now, t.prefs)
    t.did_it("planning", f"set a reminder for “{row['title']}”")
    t.cards.append(instant.card(row, when, activity).model_dump(mode="json"))


# ---------------------------------------------------------------- the screen
def screen(t: Turn, go: Go | None) -> list[m.UiAction]:
    """Where to take them. Asked for: go there. Not asked: at most point at what just changed."""
    out = [_go(t, go)] if go else []
    where = t.ctx.where
    if not out and where and where.screen in ("planner", "tasks", "today"):
        for card in t.cards:
            kind = CARD_KIND.get(card["type"])
            if kind and card["entity_id"]:
                out.append(
                    m.UiAction(type="highlight", entity_type=kind, entity_id=card["entity_id"])
                )
    return out[:4]


def _go(t: Turn, go: Go) -> m.UiAction:
    day = show.parse_day(go.day)
    today = user_day(t.now, t.prefs)
    if day and abs(day - today) > timedelta(days=400):
        day = None
    kind, row_id = t.ctx.handles.rows.get((go.id or "").strip("[]() "), ("", ""))
    if kind in OPENS_ON:
        return m.UiAction(
            type="open_entity",
            screen=OPENS_ON[kind],
            entity_type=kind,
            entity_id=UUID(row_id),
            day=day,
        )
    return m.UiAction(type="navigate", screen=go.to, day=day)


# ---------------------------------------------------------------- what stays in mind
def remember(t: Turn, topic: str, raw_reply: str, conversation_id: Any) -> None:
    """The next message's "it" is what was just changed, then what she just talked about."""
    touched: list[tuple[str, str, str]] = []
    for card in t.cards:
        kind = CARD_KIND.get(card["type"])
        if kind and card["entity_id"]:
            touched.append((kind, str(card["entity_id"]), card["title"]))
    known = {(k, i) for k, i, _ in touched}
    w = t.ctx.world
    titles = {x.id: x.title for x in w.tasks} | {x.id: x.title for x in w.events}
    titles |= {x.id: x.title for x in w.blocks}
    for found in HANDLE.finditer(raw_reply):
        kind, row_id = t.ctx.handles.rows.get(found["handle"], ("", ""))
        if kind in PREFIX and (kind, row_id) not in known:
            touched.append((kind, row_id, titles.get(row_id, "")))
    where = t.ctx.where
    if where and where.entity_type and where.entity_id:
        looking_at = (where.entity_type, str(where.entity_id))
        if t.ctx.handles.name_of(*looking_at) and looking_at not in known:
            touched.append((*looking_at, titles.get(looking_at[1], "")))
    save(t.tx, conversation_id, conversation.advance(t.ctx.state, t.now, topic, touched))


def save(tx: Any, conversation_id: Any, state: conversation.State) -> None:
    tx.run(
        "update conversations set state = %(s)s where id = %(id)s and user_id = %(uid)s",
        {"s": Jsonb(state.dump()), "id": conversation_id},
    )
