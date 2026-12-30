"""Work she does by herself, the skills she does it with, and the address other apps can call."""

from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool

from .. import models as m
from ..auth import CurrentUser
from ..config import get_settings
from ..db import Row, Tx, user_tx
from ..errors import ApiError
from ..services import doing, happenings, skills, work
from .common import IdempotencyKey, create_once

router = APIRouter(tags=["work"])
RUNS = 10


def _shown(tx: Tx, row: Row) -> m.Work:
    return work.models(tx, [row], RUNS)[0]


@router.get("/work")
def list_work(user: CurrentUser) -> list[m.Work]:
    with user_tx(user.id) as tx:
        return work.models(tx, work.listing(tx))


@router.post("/work", status_code=201)
def create_work(
    body: m.WorkIn, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> m.Work:
    with user_tx(user.id) as tx:
        made: m.Work = create_once(
            tx,
            idempotency_key,
            "work",
            lambda: work.create(tx, body.model_dump()),
            lambda i: _shown(tx, work.one(tx, i)),
        )
        return made


@router.get("/work/{work_id}")
def read_work(work_id: UUID, user: CurrentUser) -> m.Work:
    with user_tx(user.id) as tx:
        return _shown(tx, work.one(tx, work_id))


@router.patch("/work/{work_id}")
def update_work(work_id: UUID, body: m.WorkPatch, user: CurrentUser) -> m.Work:
    with user_tx(user.id) as tx:
        return _shown(tx, work.change(tx, work_id, body.model_dump(exclude_unset=True)))


@router.post("/work/{work_id}/pause")
def pause_work(work_id: UUID, user: CurrentUser) -> m.Work:
    with user_tx(user.id) as tx:
        return _shown(tx, work.pause(tx, work_id))


@router.post("/work/{work_id}/resume")
def resume_work(work_id: UUID, user: CurrentUser) -> m.Work:
    with user_tx(user.id) as tx:
        return _shown(tx, work.resume(tx, work_id))


@router.post("/work/{work_id}/cancel")
def cancel_work(work_id: UUID, user: CurrentUser) -> m.Work:
    with user_tx(user.id) as tx:
        return _shown(tx, work.cancel(tx, work_id))


@router.post("/work/{work_id}/run")
def run_work(work_id: UUID, user: CurrentUser) -> m.Work:
    with user_tx(user.id) as tx:
        return _shown(tx, work.run_now(tx, work_id))


@router.post("/work/{work_id}/hook")
def make_hook(work_id: UUID, user: CurrentUser, request: Request) -> m.Hook:
    """A new address, and the old one stops working. It can't be shown a second time."""
    with user_tx(user.id) as tx:
        token = work.address(tx, work_id)
    base = str(request.base_url).rstrip("/")
    if get_settings().vercel:
        base = base.replace("http://", "https://")
    return m.Hook(url=f"{base}/v1/hooks/{token}")


@router.post("/hooks/{token}", status_code=202)
async def call_hook(token: str, request: Request) -> m.Accepted:
    """No sign-in: whoever has the address may start this one thing, and learns nothing."""
    body = b""
    async for part in request.stream():
        body += part
        if len(body) > happenings.HOOK_BYTES:
            raise ApiError("invalid", "That's more than 32 KB.")
    await run_in_threadpool(happenings.call, token, body.decode("utf-8", "replace"))
    return m.Accepted()


# ---------------------------------------------------------------- skills
@router.get("/skills")
def list_skills(user: CurrentUser) -> list[m.Skill]:
    with user_tx(user.id) as tx:
        return [skills.model(s) for s in skills.every(tx).values()]


@router.post("/skills", status_code=201)
def add_skill(body: m.SkillIn, user: CurrentUser) -> m.Skill:
    with user_tx(user.id) as tx:
        return skills.model(skills.save(tx, body.text, doing.names()))


@router.put("/skills/{slug}")
def update_skill(slug: str, body: m.SkillIn, user: CurrentUser) -> m.Skill:
    with user_tx(user.id) as tx:
        skills.one(tx, slug)
        return skills.model(skills.save(tx, body.text, doing.names(), slug))


@router.patch("/skills/{slug}")
def switch_skill(slug: str, body: m.SkillPatch, user: CurrentUser) -> m.Skill:
    with user_tx(user.id) as tx:
        return skills.model(skills.switch(tx, slug, body.enabled))


@router.delete("/skills/{slug}")
def delete_skill(slug: str, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        skills.remove(tx, slug)
    return m.Done(activity_id=None)
