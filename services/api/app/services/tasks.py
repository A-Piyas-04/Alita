"""Tasks: the list with reasons, finishing, postponing and dependencies."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any
from uuid import UUID

from .. import models as m
from ..db import Row, Tx
from ..engine.dates import END_OF_DAY, to_local, when_text
from ..engine.graph import creates_cycle
from ..engine.priority import explain, rank
from ..errors import ApiError, not_found
from . import audit, clock, entities, world
from .entities import USER, By

SELECT = """
select t.*, coalesce((select array_agg(d.depends_on order by d.depends_on)
  from task_dependencies d where d.task_id = t.id), '{}') as depends_on
from tasks t where t.user_id = %(uid)s"""


def normalise(values: Mapping[str, Any], current: Row | None = None) -> dict[str, Any]:
    """Keep `due_kind` and `due_at` in step, and note where an estimate came from."""
    out = dict(values)
    if "due_at" in out or "due_kind" in out:
        due = out.get("due_at", current["due_at"] if current else None)
        kind = out.get("due_kind") or (current["due_kind"] if current else None)
        if out.get("due_kind") == "none" and out.get("due_at") is None:
            due = None
        out["due_at"] = due
        out["due_kind"] = "none" if due is None else ("hard" if kind in (None, "none") else kind)
    if "estimate_minutes" in out:
        out["estimate_source"] = "user" if out["estimate_minutes"] else "default"
    return out


def with_reasons(tx: Tx, rows: list[Row], now: datetime) -> list[m.Task]:
    w = world.load(tx, now)
    ranks = rank(w, now)
    known = {t.id: t for t in w.tasks}
    out = []
    for r in rows:
        p = ranks.get(str(r["id"]))
        task = m.Task(**r)
        if p is not None:
            task.why = explain(known[p.task_id], p, w, now, say_due=False)
            task.at_risk = p.at_risk
        out.append((-(p.score if p else -1), task))
    return [t for _, t in sorted(out, key=lambda x: x[0])]


def one(tx: Tx, task_id: UUID, now: datetime) -> m.Task:
    row = tx.one(SELECT + " and t.id = %(id)s", {"id": task_id})
    if row is None:
        raise not_found("That task")
    return with_reasons(tx, [row], now)[0]


def search(
    tx: Tx,
    now: datetime,
    status: list[str] | None = None,
    area_id: UUID | None = None,
    project_id: UUID | None = None,
    due_from: datetime | None = None,
    due_to: datetime | None = None,
    before: tuple[datetime, UUID] | None = None,
    limit: int = 50,
) -> list[m.Task]:
    """Open tasks come back by priority; closed ones newest first."""
    query = SELECT + " and t.status = any(%(status)s)"
    params: dict[str, Any] = {"status": status or ["todo", "in_progress"], "limit": limit}
    for clause, key, value in (
        (" and t.area_id = %(area)s", "area", area_id),
        (" and t.project_id = %(project)s", "project", project_id),
        (" and t.due_at >= %(due_from)s", "due_from", due_from),
        (" and t.due_at < %(due_to)s", "due_to", due_to),
    ):
        if value is not None:
            query += clause
            params[key] = value
    if before is not None:
        query += " and (t.updated_at, t.id) < (%(b_at)s, %(b_id)s)"
        params["b_at"], params["b_id"] = before
    query += " order by t.updated_at desc, t.id desc limit %(limit)s"
    return with_reasons(tx, tx.all(query, params), now)


def create(
    tx: Tx, values: Mapping[str, Any], by: By = USER, summary: str | None = None
) -> tuple[Row, UUID]:
    return entities.create(tx, "task", normalise(values), by, summary)


def change(
    tx: Tx, task_id: UUID, values: Mapping[str, Any], now: datetime, by: By = USER
) -> tuple[Row, UUID | None]:
    status = values.get("status")
    if status == "done":
        rest = {k: v for k, v in values.items() if k not in ("status", "actual_minutes")}
        if rest:
            entities.update(
                tx, "task", task_id, normalise(rest, entities.get(tx, "task", task_id)), by
            )
        return complete(tx, task_id, now, values.get("actual_minutes"), by)
    if status in ("cancelled", "delegated"):
        return close(tx, task_id, status, values, by)
    current = entities.get(tx, "task", task_id)
    data = normalise(values, current)
    if status and current["status"] == "done":
        data["completed_at"] = None
    row, activity = entities.update(tx, "task", task_id, data, by)
    if "title" in data and activity:
        tx.run(
            """update time_blocks set title = %(title)s
               where task_id = %(id)s and user_id = %(uid)s and status = 'planned'""",
            {"title": data["title"], "id": task_id},
        )
    return row, activity


def _with_blocks(tx: Tx, task_id: UUID) -> audit.Rows:
    blocks = tx.all(
        """select id from time_blocks where user_id = %(uid)s and task_id = %(id)s
           and status = 'planned'""",
        {"id": task_id},
    )
    return audit.join(
        audit.snapshot(tx, "tasks", [task_id]),
        audit.snapshot(tx, "time_blocks", [b["id"] for b in blocks]),
    )


def _finish(
    tx: Tx,
    task_id: UUID,
    values: Mapping[str, Any],
    action: str,
    summary: str,
    now: datetime,
    by: By,
) -> tuple[Row, UUID]:
    """Close a task and settle its blocks, as one step that one undo reverses."""
    before = _with_blocks(tx, task_id)
    past = "done" if action == "complete" else "missed"
    row = entities.write(tx, "task", task_id, values)
    tx.run(
        """delete from time_blocks where user_id = %(uid)s and task_id = %(id)s
           and status = 'planned' and starts_at > %(now)s""",
        {"id": task_id, "now": now},
    )
    tx.run(
        """update time_blocks set status = %(past)s, told = %(done)s, ends_at = least(ends_at,
             greatest(%(now)s, starts_at + interval '5 minutes'))
           where user_id = %(uid)s and task_id = %(id)s and status = 'planned'""",
        {"id": task_id, "now": now, "past": past, "done": past == "done"},
    )
    ids = [b["id"] for b in before["time_blocks"]]
    after = audit.join(
        audit.snapshot(tx, "tasks", [task_id]), audit.snapshot(tx, "time_blocks", ids)
    )
    activity = audit.record(
        tx,
        actor=by.actor,
        action=f"task.{action}",
        summary=summary,
        entity_type="task",
        entity_id=task_id,
        reason=by.reason,
        before=before,
        after=after,
        undoable=True,
        run_id=by.run_id,
    )
    entities.watch(tx, "task", by)
    return row, activity


def complete(
    tx: Tx, task_id: UUID, now: datetime, actual_minutes: int | None = None, by: By = USER
) -> tuple[Row, UUID | None]:
    row = entities.get(tx, "task", task_id)
    if row["status"] == "done":
        return row, None
    values: dict[str, Any] = {"status": "done", "completed_at": now}
    if actual_minutes is not None:
        values["actual_minutes"] = actual_minutes
    return _finish(tx, task_id, values, "complete", f'Finished "{row["title"]}"', now, by)


def close(
    tx: Tx, task_id: UUID, status: str, values: Mapping[str, Any], by: By = USER
) -> tuple[Row, UUID | None]:
    row = entities.get(tx, "task", task_id)
    if row["status"] == status:
        return row, None
    now = clock.now()
    summary = (
        f'Dropped "{row["title"]}"' if status == "cancelled" else f'Handed over "{row["title"]}"'
    )
    kept = {k: v for k, v in normalise(values, row).items() if k != "actual_minutes"}
    return _finish(tx, task_id, {**kept, "status": status}, status, summary, now, by)


def postpone(
    tx: Tx, task_id: UUID, body: m.TaskPostpone, now: datetime, by: By = USER
) -> tuple[Row, UUID]:
    """The user pushes work later. The deadline only moves if they say so."""
    row = entities.get(tx, "task", task_id)
    if body.not_before <= now:
        raise ApiError("invalid", "Pick a time that's still ahead.")
    prefs = world.load_prefs(tx)
    before = _with_blocks(tx, task_id)
    values: dict[str, Any] = {
        "not_before": body.not_before,
        "postponed_count": row["postponed_count"] + 1,
    }
    if body.due_at is not None:
        values |= normalise({"due_at": body.due_at}, row)
    entities.write(tx, "task", task_id, values)
    tx.run(
        """delete from time_blocks where user_id = %(uid)s and task_id = %(id)s
           and status = 'planned' and starts_at < %(until)s and ends_at > %(now)s""",
        {"id": task_id, "until": body.not_before, "now": now},
    )
    ids = [b["id"] for b in before["time_blocks"]]
    activity = audit.record(
        tx,
        actor=by.actor,
        action="task.postpone",
        summary=f'Put off "{row["title"]}" until {when_text(body.not_before, now, prefs)}',
        entity_type="task",
        entity_id=task_id,
        reason=by.reason,
        before=before,
        after=audit.join(
            audit.snapshot(tx, "tasks", [task_id]), audit.snapshot(tx, "time_blocks", ids)
        ),
        undoable=True,
        run_id=by.run_id,
    )
    entities.watch(tx, "task", by)
    return entities.get(tx, "task", task_id), activity


def edges(tx: Tx) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for r in tx.all("select task_id, depends_on from task_dependencies where user_id = %(uid)s"):
        out.setdefault(str(r["task_id"]), []).append(str(r["depends_on"]))
    return out


def set_dependencies(tx: Tx, task_id: UUID, depends_on: list[UUID], by: By = USER) -> UUID:
    task = entities.get(tx, "task", task_id)
    wanted = list(dict.fromkeys(depends_on))
    for d in wanted:
        entities.get(tx, "task", d)
    if creates_cycle(edges(tx), str(task_id), [str(d) for d in wanted]):
        raise ApiError("invalid", "Those tasks would end up waiting for each other.")
    before = audit.snapshot(tx, "task_dependencies", [task_id], "task_id")
    tx.run(
        "delete from task_dependencies where user_id = %(uid)s and task_id = %(id)s",
        {"id": task_id},
    )
    for d in wanted:
        tx.run(
            """insert into task_dependencies (user_id, task_id, depends_on)
               values (%(uid)s, %(id)s, %(dep)s)""",
            {"id": task_id, "dep": d},
        )
    return audit.record(
        tx,
        actor=by.actor,
        action="task.dependencies",
        summary=f'Changed what "{task["title"]}" waits for',
        entity_type="task",
        entity_id=task_id,
        reason=by.reason,
        before=before,
        after=audit.snapshot(tx, "task_dependencies", [task_id], "task_id"),
        undoable=True,
        run_id=by.run_id,
    )


def is_date_only(due: datetime, tz: str) -> bool:
    return to_local(due, tz).time().replace(second=0, microsecond=0) == END_OF_DAY
