"""Areas, roles, goals, projects, people, habits and decisions."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from fastapi import APIRouter

from .. import models as m
from ..auth import CurrentUser
from ..db import Tx, user_tx
from ..services import clock, entities, life, rhythms
from .common import IdempotencyKey, create_once

router = APIRouter(tags=["life"])


def _values(body: Any) -> dict[str, Any]:
    return dict(body.model_dump(exclude_unset=True))


def _create(tx: Tx, kind: str, body: Any, key: str | None) -> dict[str, Any]:
    row: dict[str, Any] = create_once(
        tx,
        key,
        kind,
        lambda: entities.create(tx, kind, _values(body))[0],
        lambda i: entities.get(tx, kind, i),
    )
    return row


def _remove(user_id: UUID, kind: str, entity_id: UUID, forever: bool) -> m.Done:
    with user_tx(user_id) as tx:
        if forever:
            return m.Done(activity_id=entities.delete(tx, kind, entity_id))
        return m.Done(activity_id=entities.archive(tx, kind, entity_id)[1])


@router.get("/life")
def overview(user: CurrentUser) -> m.Life:
    with user_tx(user.id) as tx:
        return life.overview(tx, clock.now())


@router.get("/areas")
def list_areas(user: CurrentUser) -> list[m.Area]:
    with user_tx(user.id) as tx:
        return [m.Area(**r) for r in life.rows(tx, "area")]


@router.post("/areas", status_code=201)
def create_area(
    body: m.AreaIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Area:
    with user_tx(user.id) as tx:
        return m.Area(**_create(tx, "area", body, idempotency_key))


@router.patch("/areas/{area_id}")
def update_area(area_id: UUID, body: m.AreaPatch, user: CurrentUser) -> m.Area:
    with user_tx(user.id) as tx:
        return m.Area(**entities.update(tx, "area", area_id, _values(body))[0])


@router.delete("/areas/{area_id}")
def archive_area(area_id: UUID, user: CurrentUser, forever: bool = False) -> m.Done:
    return _remove(user.id, "area", area_id, forever)


@router.get("/responsibilities")
def list_responsibilities(user: CurrentUser) -> list[m.Responsibility]:
    with user_tx(user.id) as tx:
        return [m.Responsibility(**r) for r in life.rows(tx, "responsibility")]


@router.post("/responsibilities", status_code=201)
def create_responsibility(
    body: m.ResponsibilityIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Responsibility:
    with user_tx(user.id) as tx:
        return m.Responsibility(**_create(tx, "responsibility", body, idempotency_key))


@router.patch("/responsibilities/{responsibility_id}")
def update_responsibility(
    responsibility_id: UUID, body: m.ResponsibilityPatch, user: CurrentUser
) -> m.Responsibility:
    with user_tx(user.id) as tx:
        row = entities.update(tx, "responsibility", responsibility_id, _values(body))[0]
        return m.Responsibility(**row)


@router.delete("/responsibilities/{responsibility_id}")
def archive_responsibility(
    responsibility_id: UUID, user: CurrentUser, forever: bool = False
) -> m.Done:
    return _remove(user.id, "responsibility", responsibility_id, forever)


@router.get("/rhythms")
def list_rhythms(user: CurrentUser) -> list[m.Rhythm]:
    with user_tx(user.id) as tx:
        return [m.Rhythm(**r) for r in life.rows(tx, "rhythm") if r["active"]]


@router.post("/rhythms", status_code=201)
def create_rhythm(
    body: m.RhythmIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Rhythm:
    with user_tx(user.id) as tx:
        values = rhythms.check(tx, body.model_dump())
        row = create_once(
            tx,
            idempotency_key,
            "rhythm",
            lambda: entities.create(tx, "rhythm", values)[0],
            lambda i: entities.get(tx, "rhythm", i),
        )
        return m.Rhythm(**row)


@router.patch("/rhythms/{rhythm_id}")
def update_rhythm(rhythm_id: UUID, body: m.RhythmPatch, user: CurrentUser) -> m.Rhythm:
    with user_tx(user.id) as tx:
        values = rhythms.check(tx, _values(body), entities.get(tx, "rhythm", rhythm_id))
        return m.Rhythm(**entities.update(tx, "rhythm", rhythm_id, values)[0])


@router.delete("/rhythms/{rhythm_id}")
def delete_rhythm(rhythm_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=entities.delete(tx, "rhythm", rhythm_id))


@router.get("/goals")
def list_goals(user: CurrentUser) -> list[m.Goal]:
    with user_tx(user.id) as tx:
        return [m.Goal(**r) for r in life.rows(tx, "goal")]


@router.post("/goals", status_code=201)
def create_goal(
    body: m.GoalIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Goal:
    with user_tx(user.id) as tx:
        return m.Goal(**_create(tx, "goal", body, idempotency_key))


@router.patch("/goals/{goal_id}")
def update_goal(goal_id: UUID, body: m.GoalPatch, user: CurrentUser) -> m.Goal:
    with user_tx(user.id) as tx:
        values = {**_values(body), "last_reviewed_at": clock.now()}
        return m.Goal(**entities.update(tx, "goal", goal_id, values)[0])


@router.delete("/goals/{goal_id}")
def archive_goal(goal_id: UUID, user: CurrentUser, forever: bool = False) -> m.Done:
    return _remove(user.id, "goal", goal_id, forever)


@router.get("/projects")
def list_projects(user: CurrentUser) -> list[m.Project]:
    with user_tx(user.id) as tx:
        return [m.Project(**r) for r in life.rows(tx, "project")]


@router.post("/projects", status_code=201)
def create_project(
    body: m.ProjectIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Project:
    with user_tx(user.id) as tx:
        return m.Project(**_create(tx, "project", body, idempotency_key))


@router.patch("/projects/{project_id}")
def update_project(project_id: UUID, body: m.ProjectPatch, user: CurrentUser) -> m.Project:
    with user_tx(user.id) as tx:
        return m.Project(**entities.update(tx, "project", project_id, _values(body))[0])


@router.delete("/projects/{project_id}")
def archive_project(project_id: UUID, user: CurrentUser, forever: bool = False) -> m.Done:
    return _remove(user.id, "project", project_id, forever)


@router.get("/people")
def list_people(user: CurrentUser) -> list[m.Person]:
    with user_tx(user.id) as tx:
        return [m.Person(**r) for r in life.rows(tx, "person")]


@router.post("/people", status_code=201)
def create_person(
    body: m.PersonIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Person:
    with user_tx(user.id) as tx:
        return m.Person(**_create(tx, "person", body, idempotency_key))


@router.patch("/people/{person_id}")
def update_person(person_id: UUID, body: m.PersonPatch, user: CurrentUser) -> m.Person:
    with user_tx(user.id) as tx:
        return m.Person(**entities.update(tx, "person", person_id, _values(body))[0])


@router.delete("/people/{person_id}")
def archive_person(person_id: UUID, user: CurrentUser, forever: bool = False) -> m.Done:
    return _remove(user.id, "person", person_id, forever)


@router.get("/habits")
def list_habits(user: CurrentUser) -> list[m.Habit]:
    with user_tx(user.id) as tx:
        return life.habits(tx, clock.now())


@router.post("/habits", status_code=201)
def create_habit(
    body: m.HabitIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Habit:
    with user_tx(user.id) as tx:
        return m.Habit(**_create(tx, "habit", body, idempotency_key))


@router.patch("/habits/{habit_id}")
def update_habit(habit_id: UUID, body: m.HabitPatch, user: CurrentUser) -> m.Habit:
    with user_tx(user.id) as tx:
        return m.Habit(**entities.update(tx, "habit", habit_id, _values(body))[0])


@router.delete("/habits/{habit_id}")
def archive_habit(habit_id: UUID, user: CurrentUser, forever: bool = False) -> m.Done:
    return _remove(user.id, "habit", habit_id, forever)


@router.post("/habits/{habit_id}/log")
def log_habit(habit_id: UUID, body: m.HabitLogIn, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=life.log_habit(tx, habit_id, body, clock.now()))


@router.get("/decisions")
def list_decisions(user: CurrentUser) -> list[m.Decision]:
    with user_tx(user.id) as tx:
        return [m.Decision(**r) for r in life.rows(tx, "decision")]


@router.post("/decisions", status_code=201)
def create_decision(
    body: m.DecisionIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Decision:
    with user_tx(user.id) as tx:
        row = _create(tx, "decision", body, idempotency_key)
        life.after_decision(tx, row)
        return m.Decision(**row)


@router.patch("/decisions/{decision_id}")
def update_decision(decision_id: UUID, body: m.DecisionPatch, user: CurrentUser) -> m.Decision:
    with user_tx(user.id) as tx:
        return m.Decision(**life.change_decision(tx, decision_id, _values(body), clock.now()))
