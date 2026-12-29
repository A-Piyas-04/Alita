"""Create, change, archive and delete for the plain things in the user's life, always audited."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID

from psycopg import sql
from psycopg.types.json import Jsonb

from ..db import Row, Tx
from ..errors import ApiError, not_found
from . import audit, clock, queue


@dataclass(frozen=True, slots=True)
class Entity:
    type: str
    table: str
    label: str
    name_column: str = "title"
    refs: Mapping[str, str] = field(default_factory=dict)
    archive: Mapping[str, Any] | None = None  # what "archive" writes; "now" means the clock
    json_columns: frozenset[str] = frozenset()


AREA = {"area_id": "life_areas"}
ROLE = {"responsibility_id": "responsibilities"}
ENTITIES = {
    e.type: e
    for e in (
        Entity("area", "life_areas", "area", "name", archive={"archived_at": "now"}),
        Entity(
            "responsibility", "responsibilities", "role", refs=AREA, archive={"status": "archived"}
        ),
        Entity(
            "person",
            "people",
            "person",
            "name",
            refs=AREA,
            archive={"archived_at": "now"},
            json_columns=frozenset({"contact"}),
        ),
        Entity(
            "rhythm",
            "rhythms",
            "time",
            refs={"responsibility_id": "responsibilities"},
            archive={"active": False},
        ),
        Entity("goal", "goals", "goal", refs=AREA, archive={"status": "dropped"}),
        Entity(
            "project",
            "projects",
            "project",
            refs={**AREA, **ROLE, "goal_id": "goals"},
            archive={"status": "dropped"},
        ),
        Entity("habit", "habits", "habit", refs=AREA, archive={"active": False}),
        Entity(
            "task",
            "tasks",
            "task",
            refs={
                **AREA,
                **ROLE,
                "project_id": "projects",
                "goal_id": "goals",
                "delegated_to": "people",
                "source_message_id": "messages",
            },
        ),
        Entity("event", "events", "event", refs=AREA),
        Entity(
            "block", "time_blocks", "planned time", refs={"task_id": "tasks", "habit_id": "habits"}
        ),
        Entity(
            "commitment",
            "commitments",
            "promise",
            refs={"person_id": "people", "task_id": "tasks"},
        ),
        Entity("reminder", "reminders", "reminder", refs={"task_id": "tasks"}),
        Entity(
            "file",
            "files",
            "file",
            "name",
            refs={
                "project_id": "projects",
                "task_id": "tasks",
                "person_id": "people",
                "conversation_id": "conversations",
            },
        ),
        Entity(
            "decision",
            "decisions",
            "decision",
            archive={"status": "dropped"},
            json_columns=frozenset({"options"}),
        ),
    )
}


@dataclass(frozen=True, slots=True)
class By:
    """Who is making a change, and why."""

    actor: str = "user"
    reason: str | None = None
    run_id: UUID | None = None


USER = By()


def get(tx: Tx, kind: str, entity_id: UUID | str) -> Row:
    e = ENTITIES[kind]
    row = tx.one(
        sql.SQL("select * from {} where id = %(id)s and user_id = %(uid)s").format(
            sql.Identifier(e.table)
        ),
        {"id": entity_id},
    )
    if row is None:
        raise not_found(f"That {e.label}")
    return row


def check_refs(tx: Tx, kind: str, values: Mapping[str, Any]) -> None:
    """Foreign keys ignore RLS, so ownership has to be checked by hand."""
    for column, table in ENTITIES[kind].refs.items():
        value = values.get(column)
        if value is None:
            continue
        found = tx.one(
            sql.SQL("select 1 from {} where id = %(id)s and user_id = %(uid)s").format(
                sql.Identifier(table)
            ),
            {"id": value},
        )
        if found is None:
            raise not_found(f"The {column.removesuffix('_id').replace('_', ' ')} you picked")
    people = values.get("person_ids")
    if people:
        count = tx.value(
            "select count(*) from people where user_id = %(uid)s and id = any(%(ids)s)",
            {"ids": list(people)},
        )
        if count != len(set(people)):
            raise not_found("One of the people you picked")


def _adapt(e: Entity, values: Mapping[str, Any]) -> dict[str, Any]:
    return {k: Jsonb(v) if k in e.json_columns else v for k, v in values.items()}


def insert(tx: Tx, kind: str, values: Mapping[str, Any]) -> Row:
    """Bare insert after ownership checks. Callers that need an audit row use `create`."""
    e = ENTITIES[kind]
    check_refs(tx, kind, values)
    data = _adapt(e, values)
    row = tx.one(
        sql.SQL("insert into {} (user_id{}) values (%(uid)s{}) returning *").format(
            sql.Identifier(e.table),
            sql.SQL("").join(sql.SQL(", {}").format(sql.Identifier(c)) for c in data),
            sql.SQL("").join(sql.SQL(", {}").format(sql.Placeholder(c)) for c in data),
        ),
        data,
    )
    assert row is not None
    return row


def write(tx: Tx, kind: str, entity_id: UUID | str, values: Mapping[str, Any]) -> Row:
    """Bare update after ownership checks."""
    e = ENTITIES[kind]
    check_refs(tx, kind, values)
    if not values:
        return get(tx, kind, entity_id)
    row = tx.one(
        sql.SQL("update {} set {} where id = %(_id)s and user_id = %(uid)s returning *").format(
            sql.Identifier(e.table),
            sql.SQL(", ").join(
                sql.SQL("{} = {}").format(sql.Identifier(c), sql.Placeholder(c)) for c in values
            ),
        ),
        {**_adapt(e, values), "_id": entity_id},
    )
    if row is None:
        raise not_found(f"That {e.label}")
    return row


def create(
    tx: Tx, kind: str, values: Mapping[str, Any], by: By = USER, summary: str | None = None
) -> tuple[Row, UUID]:
    e = ENTITIES[kind]
    row = insert(tx, kind, values)
    activity = audit.record(
        tx,
        actor=by.actor,
        action=f"{kind}.create",
        summary=summary or f'Added the {e.label} "{row[e.name_column]}"',
        entity_type=kind,
        entity_id=row["id"],
        reason=by.reason,
        before={},
        after=audit.snapshot(tx, e.table, [row["id"]]),
        undoable=True,
        run_id=by.run_id,
    )
    watch(tx, kind, by)
    return row, activity


def update(
    tx: Tx,
    kind: str,
    entity_id: UUID | str,
    values: Mapping[str, Any],
    by: By = USER,
    summary: str | None = None,
    action: str = "update",
    undoable: bool = True,
) -> tuple[Row, UUID | None]:
    e = ENTITIES[kind]
    current = get(tx, kind, entity_id)
    changed = {k: v for k, v in values.items() if current.get(k) != v}
    if not changed:
        return current, None
    before = audit.snapshot(tx, e.table, [entity_id])
    row = write(tx, kind, entity_id, changed)
    activity = audit.record(
        tx,
        actor=by.actor,
        action=f"{kind}.{action}",
        summary=summary or f'Changed the {e.label} "{row[e.name_column]}"',
        entity_type=kind,
        entity_id=row["id"],
        reason=by.reason,
        before=before,
        after=audit.snapshot(tx, e.table, [entity_id]),
        undoable=undoable,
        run_id=by.run_id,
    )
    watch(tx, kind, by)
    return row, activity


def archive(tx: Tx, kind: str, entity_id: UUID | str, by: By = USER) -> tuple[Row, UUID | None]:
    e = ENTITIES[kind]
    if e.archive is None:
        raise ApiError("invalid", f"A {e.label} can't be archived.")
    now = clock.now()
    values = {k: now if v == "now" else v for k, v in e.archive.items()}
    if kind == "responsibility":
        values["ended_on"] = tx.value(
            "select (now() at time zone timezone)::date from profiles where user_id = %(uid)s"
        )
    title = get(tx, kind, entity_id)[e.name_column]
    summary = f'Archived the {e.label} "{title}"'
    return update(tx, kind, entity_id, values, by, summary, "archive")


# Rows that disappear with their parent, and so belong in the undo snapshot.
CASCADES = {
    "task": (
        ("task_dependencies", "task_id"),
        ("task_dependencies", "depends_on"),
        ("time_blocks", "task_id"),
    ),
    "habit": (("habit_logs", "habit_id"), ("time_blocks", "habit_id")),
    "responsibility": (("rhythms", "responsibility_id"),),
}


# Rows that merely point at it: the pointer is cleared on delete and restored by an undo.
LINKS = {
    "task": (("commitments", "task_id"),),
    "goal": (("projects", "goal_id"), ("tasks", "goal_id")),
    "project": (("tasks", "project_id"),),
    "responsibility": (("projects", "responsibility_id"), ("tasks", "responsibility_id")),
    "person": (("commitments", "person_id"), ("tasks", "delegated_to")),
}
WATCHED = {"task", "event", "commitment", "block", "rhythm"}


def watch(tx: Tx, kind: str, by: By) -> None:
    """A change that could create or settle a problem gets looked at soon, once."""
    if kind in WATCHED and by.actor != "worker":
        queue.scan_soon(tx)
    if kind == "rhythm" and by.actor == "user":
        queue.adapt_soon(tx)


def delete(tx: Tx, kind: str, entity_id: UUID | str, by: By = USER) -> UUID:
    e = ENTITIES[kind]
    row = get(tx, kind, entity_id)
    before = audit.join(
        audit.snapshot(tx, e.table, [entity_id]),
        *(audit.snapshot(tx, t, [entity_id], column) for t, column in CASCADES.get(kind, ())),
        *(audit.snapshot(tx, t, [entity_id], column) for t, column in LINKS.get(kind, ())),
    )
    linked = {t: [r["id"] for r in before.get(t, [])] for t, _ in LINKS.get(kind, ())}
    tx.run(
        sql.SQL("delete from {} where id = %(id)s and user_id = %(uid)s").format(
            sql.Identifier(e.table)
        ),
        {"id": entity_id},
    )
    watch(tx, kind, by)
    return audit.record(
        tx,
        actor=by.actor,
        action=f"{kind}.delete",
        summary=f'Deleted the {e.label} "{row[e.name_column]}"',
        entity_type=kind,
        entity_id=entity_id,
        reason=by.reason,
        before=before,
        after=audit.join(*(audit.snapshot(tx, t, ids) for t, ids in linked.items())),
        undoable=True,
        run_id=by.run_id,
    )
