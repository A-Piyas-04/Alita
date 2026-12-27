"""The user's profile, devices, data and exit."""

from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Query, Response

from .. import models as m
from ..auth import CurrentUser
from ..db import user_tx
from ..errors import ApiError
from ..services import account, clock

router = APIRouter(tags=["me"])


@router.get("/me")
def get_me(user: CurrentUser) -> m.Profile:
    from ..services import world

    with user_tx(user.id) as tx:
        return account.model(world.profile(tx), user.email)


@router.patch("/me")
def update_me(body: m.ProfilePatch, user: CurrentUser) -> m.Profile:
    with user_tx(user.id) as tx:
        return account.model(account.update(tx, body, clock.now()), user.email)


@router.delete("/me", status_code=204)
def delete_me(user: CurrentUser, confirm: Annotated[str, Query()] = "") -> Response:
    if confirm != "delete everything":
        raise ApiError("invalid", "Type “delete everything” to confirm.")
    account.leave(user.id)
    return Response(status_code=204)


@router.get("/export")
def export(user: CurrentUser, response: Response) -> dict[str, Any]:
    response.headers["Content-Disposition"] = 'attachment; filename="alita-export.json"'
    with user_tx(user.id) as tx:
        return account.export(tx, user.email, clock.now())


@router.put("/devices/{device_id}")
def save_device(device_id: UUID, body: m.DeviceIn, user: CurrentUser) -> m.Device:
    with user_tx(user.id) as tx:
        return m.Device(**account.save_device(tx, device_id, body, clock.now()))


@router.delete("/devices/{device_id}")
def drop_device(device_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        account.drop_device(tx, device_id)
        return m.Done()


@router.get("/reminders/upcoming")
def upcoming(user: CurrentUser) -> m.Reminders:
    with user_tx(user.id) as tx:
        return account.upcoming(tx, clock.now())
