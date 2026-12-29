"""Reminders the user set. What rings, and when, is their decision alone."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter

from .. import models as m
from ..auth import CurrentUser
from ..db import user_tx
from ..services import entities, reminding
from .common import IdempotencyKey, create_once

router = APIRouter(tags=["reminders"], prefix="/own-reminders")


@router.get("")
def list_own_reminders(user: CurrentUser) -> list[m.OwnReminder]:
    with user_tx(user.id) as tx:
        return [m.OwnReminder(**r) for r in reminding.listing(tx)]


@router.post("", status_code=201)
def create_own_reminder(
    body: m.OwnReminderIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.OwnReminder:
    with user_tx(user.id) as tx:
        made: m.OwnReminder = create_once(
            tx,
            idempotency_key,
            "reminder",
            lambda: reminding.add(tx, body.title, body.at, body.repeats, task_id=body.task_id)[0],
            lambda i: m.OwnReminder(**entities.get(tx, "reminder", i)),
        )
        return made


@router.patch("/{reminder_id}")
def update_own_reminder(
    reminder_id: UUID, body: m.OwnReminderPatch, user: CurrentUser
) -> m.OwnReminder:
    with user_tx(user.id) as tx:
        values = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v}
        return m.OwnReminder(**reminding.change(tx, reminder_id, values)[0])


@router.delete("/{reminder_id}")
def cancel_own_reminder(reminder_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=reminding.cancel(tx, reminder_id)[1])
