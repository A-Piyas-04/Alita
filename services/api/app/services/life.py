"""The Life Hub: everything the user is, has promised themselves, and has moved on from."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from .. import models as m
from ..db import Row, Tx
from ..engine.dates import user_day
from ..errors import ApiError
from . import approvals, audit, entities, world
from .apply_turn import remind_decision

MAX_RHYTHMS = 40
ORDER = {
    "area": "sort_order, created_at",
    "responsibility": "status, created_at",
    "rhythm": "active desc, starts, title",
    "goal": "status, target_date nulls last, created_at",
    "project": "status, target_date nulls last, created_at",
    "person": "name",
    "habit": "active desc, preferred_time nulls last, created_at",
    "decision": "status <> 'open', created_at desc",
}


def rows(tx: Tx, kind: str) -> list[Row]:
    """Archived ones included: the clients show them as chapters."""
    table = entities.ENTITIES[kind].table
    return tx.all(f"select * from {table} where user_id = %(uid)s order by {ORDER[kind]} limit 500")


def habits(tx: Tx, now: datetime) -> list[m.Habit]:
    today = user_day(now, world.load_prefs(tx))
    done: dict[Any, list[Any]] = {}
    for r in tx.all(
        """select habit_id, done_on from habit_logs
           where user_id = %(uid)s and done_on > %(since)s order by done_on""",
        {"since": today - timedelta(days=7)},
    ):
        done.setdefault(r["habit_id"], []).append(r["done_on"])
    return [m.Habit(**r, done_dates=done.get(r["id"], [])) for r in rows(tx, "habit")]


def overview(tx: Tx, now: datetime) -> m.Life:
    proposals = [
        r for r in approvals.listing(tx, "pending") if r["action_type"] == "profile.change"
    ]
    return m.Life(
        areas=[m.Area(**r) for r in rows(tx, "area")],
        responsibilities=[m.Responsibility(**r) for r in rows(tx, "responsibility")],
        rhythms=[m.Rhythm(**r) for r in rows(tx, "rhythm") if r["active"]],
        goals=[m.Goal(**r) for r in rows(tx, "goal")],
        projects=[m.Project(**r) for r in rows(tx, "project")],
        people=[m.Person(**r) for r in rows(tx, "person")],
        habits=habits(tx, now),
        decisions=[m.Decision(**r) for r in rows(tx, "decision")],
        proposals=[approvals.model(tx, r) for r in proposals],
    )


def check_rhythm(tx: Tx, values: Mapping[str, Any], current: Row | None = None) -> dict[str, Any]:
    """The rules a person would expect, said in words before the database says them in codes."""
    data = dict(values)
    after = {**(current or {}), **data}
    if after.get("starts") == after.get("ends"):
        raise ApiError("invalid", "The end has to be a different time from the start.")
    if after.get("takes") == "own" and not after.get("responsibility_id"):
        raise ApiError("invalid", "Say which job or role these hours belong to.")
    if data.get("days"):
        data["days"] = sorted(set(data["days"]))
    if (
        current is None
        and tx.value("select count(*) from rhythms where user_id = %(uid)s and active")
        >= MAX_RHYTHMS
    ):
        raise ApiError("invalid", "That's a very full week. Change one of these times instead.")
    return data


def log_habit(tx: Tx, habit_id: UUID, body: m.HabitLogIn, now: datetime) -> UUID | None:
    habit = entities.get(tx, "habit", habit_id)
    day = body.done_on or user_day(now, world.load_prefs(tx))
    params = {"habit": habit_id, "day": day}
    logged = tx.one(
        """select id from habit_logs
           where habit_id = %(habit)s and done_on = %(day)s and user_id = %(uid)s""",
        params,
    )
    if bool(logged) == body.done:
        return None
    if body.done:
        row = tx.one(
            """insert into habit_logs (user_id, habit_id, done_on)
               values (%(uid)s, %(habit)s, %(day)s) returning id""",
            params,
        )
        assert row is not None
        before, after = {}, audit.snapshot(tx, "habit_logs", [row["id"]])
    else:
        assert logged is not None
        before, after = audit.snapshot(tx, "habit_logs", [logged["id"]]), {}
        tx.run(
            "delete from habit_logs where id = %(id)s and user_id = %(uid)s", {"id": logged["id"]}
        )
    return audit.record(
        tx,
        actor="user",
        action="habit.log" if body.done else "habit.unlog",
        summary=f'{"Did" if body.done else "Unmarked"} "{habit["title"]}"',
        entity_type="habit",
        entity_id=habit_id,
        before=before,
        after=after,
        undoable=True,
    )


def after_decision(tx: Tx, row: Row) -> None:
    remind_decision(tx, row)


def change_decision(tx: Tx, decision_id: UUID, values: Mapping[str, Any], now: datetime) -> Row:
    data = dict(values)
    if data.get("choice") and "status" not in data:
        data["status"] = "decided"
    if data.get("status") == "decided":
        data["decided_at"] = now
    row = entities.update(tx, "decision", decision_id, data)[0]
    remind_decision(tx, row)
    return row
