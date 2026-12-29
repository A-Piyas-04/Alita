"""Health checks and the doors for the scheduler. Not part of /v1."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends

from .. import models as m
from ..ai import gateway, ledger
from ..auth import CurrentUser, worker_only
from ..config import get_settings
from ..db import system, user_tx
from ..jobs import worker
from ..services import clock, world
from ..services.status import of as ai_status

public = APIRouter(tags=["system"])
internal = APIRouter(
    prefix="/internal", dependencies=[Depends(worker_only)], include_in_schema=False
)


@public.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


def usage(tz: str) -> m.AiUsage:
    s = get_settings()
    roles = (
        ("main", s.gemini_model_main),
        ("backup", s.gemini_model_backup),
        ("smart", s.gemini_model_smart),
    )
    models = []
    for role, name in roles:
        u = ledger.usage(name)
        models.append(
            m.ModelUse(role=role, model=name, used=u.used, limit=u.limit, available=u.available)
        )
    return m.AiUsage(
        status=ai_status(tz),
        models=models,
        resets_at=ledger.resets_at(clock.now()),
        background_share=ledger.BACKGROUND_SHARE,
    )


@public.get("/v1/ai/usage")
def ai_usage(user: CurrentUser) -> m.AiUsage:
    with user_tx(user.id) as tx:
        tz = world.profile(tx)["timezone"]
    return usage(tz)


@public.get("/health/deep")
def deep(user: CurrentUser) -> m.HealthDeep:
    with user_tx(user.id) as tx:
        tz = world.profile(tx)["timezone"]
    with system() as conn:
        row = conn.execute(
            """select count(*) filter (where status = 'dead')::int as dead,
                 count(*) filter (where status = 'queued'
                   and run_at < now() - interval '10 minutes')
                   ::int as late from jobs"""
        ).fetchone()
    assert row is not None
    s = get_settings()
    provider = gateway.provider()
    names = (s.gemini_model_main, s.gemini_model_backup, s.gemini_model_smart, s.gemini_model_embed)
    exist = {name: provider.exists(name) for name in names}
    return m.HealthDeep(
        ok=all(exist.values()) and row["late"] == 0,
        database=True,
        models=exist,
        late_jobs=row["late"],
        dead_jobs=row["dead"],
        ai=usage(tz),
    )


@internal.post("/worker/run")
def run_worker() -> dict[str, int]:
    return worker.run_due()


@internal.get("/keepalive")
def keepalive() -> dict[str, Any]:
    """Once a day: keeps the free database awake and repairs the job chain."""
    return {"users": worker.repair(), **worker.run_due()}
