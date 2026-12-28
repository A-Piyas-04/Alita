"""Tasks, events, time blocks, promises and the plan itself."""

from __future__ import annotations

from datetime import date, datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Query

from .. import models as m
from ..auth import CurrentUser
from ..db import user_tx
from ..errors import ApiError
from ..services import (
    calendar,
    chat,
    clock,
    commitments,
    entities,
    followup,
    planner,
    recovery,
    tasks,
)
from .common import Cursor, IdempotencyKey, Limit, create_once, decode_cursor, encode_cursor

router = APIRouter(tags=["planner"])


# ---------------------------------------------------------------- tasks
@router.get("/tasks")
def list_tasks(
    user: CurrentUser,
    status: Annotated[list[m.TaskStatus] | None, Query()] = None,
    area_id: UUID | None = None,
    project_id: UUID | None = None,
    due_from: datetime | None = None,
    due_to: datetime | None = None,
    cursor: Cursor = None,
    limit: Limit = 50,
) -> m.Page[m.Task]:
    with user_tx(user.id) as tx:
        items = tasks.search(
            tx,
            clock.now(),
            status=list(status) if status else None,
            area_id=area_id,
            project_id=project_id,
            due_from=due_from,
            due_to=due_to,
            before=decode_cursor(cursor),
            limit=limit,
        )
    last = min(items, key=lambda t: (t.updated_at, t.id)) if len(items) == limit else None
    return m.Page(
        items=items, next_cursor=encode_cursor(last.updated_at, last.id) if last else None
    )


@router.post("/tasks", status_code=201)
def create_task(
    body: m.TaskIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Task:
    with user_tx(user.id) as tx:
        values = body.model_dump(exclude_unset=True)
        task: m.Task = create_once(
            tx,
            idempotency_key,
            "task",
            lambda: tasks.create(tx, values)[0],
            lambda i: tasks.one(tx, i, clock.now()),
        )
        return task


@router.get("/tasks/{task_id}")
def get_task(task_id: UUID, user: CurrentUser) -> m.Task:
    with user_tx(user.id) as tx:
        return tasks.one(tx, task_id, clock.now())


@router.patch("/tasks/{task_id}")
def update_task(task_id: UUID, body: m.TaskPatch, user: CurrentUser) -> m.Task:
    with user_tx(user.id) as tx:
        tasks.change(tx, task_id, body.model_dump(exclude_unset=True), clock.now())
        return tasks.one(tx, task_id, clock.now())


@router.delete("/tasks/{task_id}")
def delete_task(task_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=entities.delete(tx, "task", task_id))


@router.post("/tasks/{task_id}/complete")
def complete_task(task_id: UUID, body: m.TaskComplete, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=tasks.complete(tx, task_id, clock.now(), body.actual_minutes)[1])


@router.post("/tasks/{task_id}/postpone")
def postpone_task(task_id: UUID, body: m.TaskPostpone, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=tasks.postpone(tx, task_id, body, clock.now())[1])


@router.post("/tasks/{task_id}/recover")
def recover_task(task_id: UUID, user: CurrentUser) -> m.Recovered:
    with user_tx(user.id) as tx:
        return recovery.for_task(tx, task_id, clock.now())


@router.put("/tasks/{task_id}/dependencies")
def set_dependencies(task_id: UUID, body: m.DependenciesIn, user: CurrentUser) -> m.Task:
    with user_tx(user.id) as tx:
        tasks.set_dependencies(tx, task_id, body.depends_on)
        return tasks.one(tx, task_id, clock.now())


# ---------------------------------------------------------------- events
@router.get("/events")
def list_events(
    user: CurrentUser,
    from_: Annotated[datetime, Query(alias="from")],
    to: datetime,
) -> list[m.Event]:
    with user_tx(user.id) as tx:
        rows = tx.all(
            """select * from events where user_id = %(uid)s and status <> 'cancelled'
                 and ends_at > %(from)s and starts_at < %(to)s order by starts_at limit 1000""",
            {"from": from_, "to": to},
        )
        return [m.Event(**r) for r in rows]


def _in_order(values: dict[str, Any]) -> dict[str, Any]:
    if values["ends_at"] <= values["starts_at"]:
        raise ApiError("invalid", "The end has to come after the start.")
    return values


@router.post("/events", status_code=201)
def create_event(
    body: m.EventIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Event:
    values = _in_order(body.model_dump(exclude_unset=True))
    with user_tx(user.id) as tx:
        row = create_once(
            tx,
            idempotency_key,
            "event",
            lambda: entities.create(tx, "event", values)[0],
            lambda i: entities.get(tx, "event", i),
        )
        return m.Event(**row)


@router.get("/events/{event_id}")
def get_event(event_id: UUID, user: CurrentUser) -> m.Event:
    with user_tx(user.id) as tx:
        return m.Event(**entities.get(tx, "event", event_id))


@router.patch("/events/{event_id}")
def update_event(event_id: UUID, body: m.EventPatch, user: CurrentUser) -> m.Event:
    with user_tx(user.id) as tx:
        return m.Event(**calendar.change_event(tx, event_id, body.model_dump(exclude_unset=True)))


@router.delete("/events/{event_id}")
def delete_event(event_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=calendar.remove_event(tx, event_id))


# ---------------------------------------------------------------- the plan
@router.get("/planner")
def get_planner(
    user: CurrentUser, from_: Annotated[date, Query(alias="from")], to: date
) -> m.Planner:
    with user_tx(user.id) as tx:
        return planner.overview(tx, from_, to, clock.now())


@router.post("/planner/replan")
def replan(body: m.ReplanIn, user: CurrentUser) -> m.Proposal:
    with user_tx(user.id) as tx:
        return planner.propose(tx, body.scope, clock.now())


@router.post("/planner/apply")
def apply_plan(body: m.ApplyIn, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=planner.apply(tx, body.proposal_id, clock.now()))


@router.post("/blocks", status_code=201)
def create_block(
    body: m.BlockIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Block:
    with user_tx(user.id) as tx:
        row = create_once(
            tx,
            idempotency_key,
            "block",
            lambda: planner.add_block(tx, body, clock.now())[0],
            lambda i: entities.get(tx, "block", i),
        )
        return m.Block(**row)


@router.patch("/blocks/{block_id}")
def update_block(block_id: UUID, body: m.BlockPatch, user: CurrentUser) -> m.Block:
    with user_tx(user.id) as tx:
        return m.Block(**planner.change_block(tx, block_id, body, clock.now()))


@router.post("/blocks/{block_id}/check-in")
def check_in(block_id: UUID, body: m.CheckInIn, user: CurrentUser) -> m.Message:
    """How planned work went, in one tap. She answers in the conversation."""
    with user_tx(user.id) as tx:
        return chat.message_model(tx, followup.answer(tx, block_id, body.how, clock.now()))


@router.delete("/blocks/{block_id}")
def delete_block(block_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=entities.delete(tx, "block", block_id))


# ---------------------------------------------------------------- promises
@router.get("/commitments")
def list_commitments(
    user: CurrentUser,
    status: Annotated[list[m.CommitmentStatus] | None, Query()] = None,
) -> list[m.Commitment]:
    with user_tx(user.id) as tx:
        rows = commitments.listing(tx, list(status) if status else None)
        return [commitments.model(r) for r in rows]


@router.post("/commitments", status_code=201)
def create_commitment(
    body: m.CommitmentIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Commitment:
    with user_tx(user.id) as tx:
        row = create_once(
            tx,
            idempotency_key,
            "commitment",
            lambda: entities.create(tx, "commitment", body.model_dump(exclude_unset=True))[0],
            lambda i: commitments.one(tx, i),
        )
        return commitments.model(row)


@router.patch("/commitments/{commitment_id}")
def update_commitment(
    commitment_id: UUID, body: m.CommitmentPatch, user: CurrentUser
) -> m.Commitment:
    with user_tx(user.id) as tx:
        commitments.change(tx, commitment_id, body.model_dump(exclude_unset=True))
        return commitments.model(commitments.one(tx, commitment_id))


@router.post("/commitments/{commitment_id}/confirm-new-date")
def confirm_new_date(
    commitment_id: UUID, body: m.ConfirmNewDate, user: CurrentUser
) -> m.Commitment:
    with user_tx(user.id) as tx:
        row = commitments.confirm_new_date(tx, commitment_id, body.new_due_at, clock.now())
        return commitments.model(row)


@router.post("/commitments/{commitment_id}/declined")
def declined(commitment_id: UUID, user: CurrentUser) -> m.Declined:
    with user_tx(user.id) as tx:
        message, options = commitments.declined(tx, commitment_id, clock.now())
        return m.Declined(message=message, options=[m.PlanOption(**o) for o in options])


@router.post("/commitments/{commitment_id}/recover")
def recover_commitment(commitment_id: UUID, user: CurrentUser) -> m.Recovered:
    with user_tx(user.id) as tx:
        return recovery.for_commitment(tx, commitment_id, clock.now())
