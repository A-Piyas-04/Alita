"""The part of a turn that hands work over: something she goes and does by herself."""

from __future__ import annotations

from collections.abc import Sequence
from typing import TYPE_CHECKING, Any

from .. import models as m
from ..ai.schemas import WorkChange, WorkOrder
from ..db import Row
from ..errors import ApiError
from . import work

if TYPE_CHECKING:
    from .apply_turn import Turn


def orders(t: Turn, items: Sequence[WorkOrder]) -> None:
    if not items or not t.is_on("automation"):
        return
    for item in items:
        goal = t.ctx.plain(item.goal).strip()
        title = t.ctx.plain(item.title).strip()
        if not goal or not title:
            continue
        twin = next(
            (
                r
                for r in work.listing(t.tx)
                if r["status"] == "active" and r["title"].lower() == title.lower()
            ),
            None,
        )
        if twin:
            t.repeats += 1
            _card(t, twin)
            continue
        first = t.moment(item.first_at, title) if item.first_at else None
        until = t.moment(item.until, title) if item.until else None
        values: dict[str, Any] = {
            **item.model_dump(include={"skill", "every", "at", "days", "month_day", "event"}),
            **{"title": title, "goal": goal, "first_at": first, "expires_at": until},
            **{"output": item.output, "notify": item.notify},
        }
        try:
            row = work.create(
                t.tx,
                values,
                t.by("automation"),
                conversation_id=t.conversation_id,
                message_id=t.message_id,
            )
        except ApiError as exc:
            t.note(exc.message)
            continue
        t.did_it("automation", f"took on “{row['title']}”")
        _card(t, row)


def _card(t: Turn, row: Row) -> None:
    t.card(
        "work",
        row["title"],
        work.when(row, t.prefs),
        entity_id=row["id"],
        actions=[m.CardAction(kind="open_work", label="Follow it", target=str(row["id"]))],
    )


WORDS = {"pause": "paused", "resume": "went on with", "cancel": "stopped", "run_now": "started"}


def changes(t: Turn, items: Sequence[WorkChange]) -> None:
    for item in items:
        known = t.ctx.handles.find(item.id, "work")
        if known is None:
            t.missing("piece of work")
            continue
        by = t.by("automation")
        try:
            if item.change == "pause":
                row = work.pause(t.tx, known, by)
            elif item.change == "resume":
                row = work.resume(t.tx, known, by)
            elif item.change == "cancel":
                row = work.cancel(t.tx, known, by)
            elif item.change == "run_now":
                row = work.run_now(t.tx, known, by)
            else:
                row = _updated(t, known, item, by)
        except ApiError as exc:
            t.note(exc.message)
            continue
        t.did_it("automation", f"{WORDS.get(item.change, 'changed')} “{row['title']}”")
        _card(t, row)


def _updated(t: Turn, known: str, item: WorkChange, by: Any) -> Row:
    values = item.model_dump(
        include={"every", "at", "days", "month_day", "notify"}, exclude_none=True
    )
    if item.goal:
        values["goal"] = t.ctx.plain(item.goal)
    if item.until:
        values["expires_at"] = t.moment(item.until, "the end of it")
    return work.change(t.tx, known, values, by)
