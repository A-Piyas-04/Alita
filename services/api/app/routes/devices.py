"""The phones, computers and browsers someone is signed in on, and what they are asked to do."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter

from .. import models as m
from ..auth import CurrentUser
from ..db import user_tx
from ..services import devices

router = APIRouter(tags=["devices"], prefix="/devices")


@router.get("")
def list_devices(user: CurrentUser) -> list[m.Device]:
    with user_tx(user.id) as tx:
        return devices.listing(tx)


@router.put("/{device_id}/hands")
def show_up(device_id: UUID, body: m.DeviceHands, user: CurrentUser) -> m.Device:
    with user_tx(user.id) as tx:
        return devices.show_up(tx, device_id, body)


@router.post("/{device_id}/take")
def take_jobs(device_id: UUID, user: CurrentUser) -> list[m.DeviceJob]:
    """What waits for this device. Each is handed out once."""
    with user_tx(user.id) as tx:
        return devices.take(tx, device_id)


@router.post("/{device_id}/report")
def report_job(device_id: UUID, body: m.DeviceReport, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        devices.report(tx, device_id, body)
        return m.Done()
