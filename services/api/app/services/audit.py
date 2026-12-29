"""Who changed what and why, in the same transaction as the change. Undo works from here."""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any
from uuid import UUID

from psycopg import sql
from psycopg.types.json import Jsonb

from ..db import Row, Tx
from ..errors import ApiError, not_found

# Parents before children, so an undo can put rows back in this order.
UNDO_ORDER = (
    *("life_areas", "goals", "projects", "people", "responsibilities", "habits", "habit_logs"),
    *("rhythms", "tasks", "task_dependencies", "events", "time_blocks", "commitments", "decisions"),
    *("reminders", "memories", "drafts", "files"),
)
NOT_RESTORED = {"id", "user_id", "created_at", "updated_at", "embedding"}
Rows = dict[str, list[dict[str, Any]]]


def snapshot(tx: Tx, table: str, ids: Iterable[UUID | str], column: str = "id") -> Rows:
    query = sql.SQL(
        "select to_jsonb(t) - 'embedding' as row from {} t "
        "where user_id = %(uid)s and {} = any(%(ids)s::uuid[])"
    ).format(sql.Identifier(table), sql.Identifier(column))
    return {table: [r["row"] for r in tx.all(query, {"ids": [str(i) for i in ids]})]}


def join(*parts: Rows) -> Rows:
    out: Rows = {}
    for part in parts:
        for table, rows in part.items():
            out.setdefault(table, []).extend(rows)
    return out


def record(
    tx: Tx,
    *,
    actor: str,
    action: str,
    summary: str,
    entity_type: str | None = None,
    entity_id: UUID | str | None = None,
    reason: str | None = None,
    before: Mapping[str, Any] | None = None,
    after: Mapping[str, Any] | None = None,
    undoable: bool = False,
    run_id: UUID | None = None,
) -> UUID:
    row = tx.one(
        """insert into activity_log
             (user_id, run_id, actor, action, entity_type, entity_id, summary, reason,
              before, after, undoable)
           values (%(uid)s, %(run)s, %(actor)s, %(action)s, %(etype)s, %(eid)s, %(summary)s,
                   %(reason)s, %(before)s, %(after)s, %(undoable)s)
           returning id""",
        {
            "run": run_id,
            "actor": actor,
            "action": action,
            "etype": entity_type,
            "eid": entity_id,
            "summary": summary[:500],
            "reason": reason,
            "before": Jsonb(before) if before is not None else None,
            "after": Jsonb(after) if after is not None else None,
            "undoable": undoable,
        },
    )
    assert row is not None
    return UUID(str(row["id"]))


CHANGED = ApiError("conflict", "This has changed since, so undoing it would lose newer edits.")


def undo(tx: Tx, activity_id: UUID) -> Row:
    entry = tx.one(
        "select * from activity_log where id = %(id)s and user_id = %(uid)s for update",
        {"id": activity_id},
    )
    if entry is None:
        raise not_found("That entry")
    if entry["undone_at"] is not None:
        raise ApiError("conflict", "That's already undone.")
    if not entry["undoable"]:
        raise ApiError("conflict", "This one can't be undone.")
    before: Rows = entry["before"] or {}
    after: Rows = entry["after"] or {}
    tables = [t for t in UNDO_ORDER if t in before or t in after]
    for table in tables:
        if table == "task_dependencies":
            continue
        _check_untouched(tx, table, before.get(table, []), after.get(table, []))
    for table in reversed(tables):
        _remove_created(tx, table, before.get(table, []), after.get(table, []), entry)
    for table in tables:
        for row in before.get(table, []):
            _put_back(tx, table, row)
    tx.run("update activity_log set undone_at = now() where id = %(id)s", {"id": activity_id})
    record(
        tx,
        actor="user",
        action="undo",
        summary=f"Undid: {entry['summary']}",
        entity_type=entry["entity_type"],
        entity_id=entry["entity_id"],
    )
    return entry


def _check_untouched(
    tx: Tx, table: str, before: list[dict[str, Any]], after: list[dict[str, Any]]
) -> None:
    ids = [r["id"] for r in [*before, *after]]
    now = {r["id"]: r for r in snapshot(tx, table, ids)[table]}
    expected = {r["id"]: r for r in after}
    for row_id in ids:
        current, then = now.get(row_id), expected.get(row_id)
        if (current is None) != (then is None):
            raise CHANGED
        if current and then and current.get("updated_at") != then.get("updated_at"):
            raise CHANGED


def _remove_created(
    tx: Tx,
    table: str,
    before: list[dict[str, Any]],
    after: list[dict[str, Any]],
    entry: Row,
) -> None:
    if table == "task_dependencies":
        tx.run(
            "delete from task_dependencies where user_id = %(uid)s and task_id = %(id)s",
            {"id": entry["entity_id"]},
        )
        return
    kept = {r["id"] for r in before}
    created = [r["id"] for r in after if r["id"] not in kept]
    if created:
        tx.run(
            sql.SQL("delete from {} where user_id = %(uid)s and id = any(%(ids)s::uuid[])").format(
                sql.Identifier(table)
            ),
            {"ids": created},
        )


def _put_back(tx: Tx, table: str, row: dict[str, Any]) -> None:
    name = sql.Identifier(table)
    data = {**row, "user_id": str(tx.user_id)}
    exists = table != "task_dependencies" and tx.one(
        sql.SQL("select 1 from {} where id = %(id)s and user_id = %(uid)s").format(name),
        {"id": row["id"]},
    )
    if exists:
        columns = sql.SQL(", ").join(sql.Identifier(c) for c in row if c not in NOT_RESTORED)
        tx.run(
            sql.SQL(
                "update {t} set ({c}) = (select {c} from "
                "jsonb_populate_record(null::public.{t}, %(row)s)) "
                "where id = %(id)s and user_id = %(uid)s"
            ).format(t=name, c=columns),
            {"row": Jsonb(data), "id": row["id"]},
        )
        return
    columns = sql.SQL(", ").join(sql.Identifier(c) for c in data)
    tx.run(
        sql.SQL(
            "insert into {t} ({c}) select {c} from jsonb_populate_record(null::public.{t}, %(row)s)"
        ).format(t=name, c=columns),
        {"row": Jsonb(data)},
    )
