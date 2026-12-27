"""Memories and research."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query

from .. import models as m
from ..ai import gateway
from ..ai.redact import redact
from ..auth import CurrentUser
from ..db import user_tx
from ..errors import ApiError
from ..services import memories, research, runs

router = APIRouter(tags=["mind"])


@router.get("/memories")
def list_memories(
    user: CurrentUser,
    q: Annotated[str | None, Query(max_length=200)] = None,
    kind: m.MemoryKind | None = None,
) -> list[m.Memory]:
    words = (q or "").strip()
    # Letters as they are typed only match words. A real phrase is worth a search by meaning.
    vector = gateway.embed_query(redact(words)[0]) if len(words) >= 4 else None
    with user_tx(user.id) as tx:
        near = memories.similar(tx, vector, 20, clearly=True) if vector else []
        rows = memories.listing(tx, kind, words or None, [r["id"] for r in near])
        return [m.Memory(**r) for r in rows]


@router.post("/memories", status_code=201)
def create_memory(body: m.MemoryIn, user: CurrentUser) -> m.Memory:
    with user_tx(user.id) as tx:
        return m.Memory(**memories.create(tx, body.model_dump())[0])


@router.get("/memories/{memory_id}")
def get_memory(memory_id: UUID, user: CurrentUser) -> m.Memory:
    with user_tx(user.id) as tx:
        return m.Memory(**memories.one(tx, memory_id))


@router.patch("/memories/{memory_id}")
def update_memory(memory_id: UUID, body: m.MemoryPatch, user: CurrentUser) -> m.Memory:
    values = body.model_dump(exclude_unset=True)
    if "content" in values:
        memories.require_not_empty(values["content"])
    with user_tx(user.id) as tx:
        return m.Memory(**memories.edit(tx, memory_id, values)[0])


@router.delete("/memories/{memory_id}")
def delete_memory(memory_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        memories.delete(tx, memory_id)
        return m.Done()


@router.get("/research")
def list_research(user: CurrentUser) -> list[m.Research]:
    with user_tx(user.id) as tx:
        return [research.model(r) for r in research.listing(tx)]


@router.post("/research", status_code=201)
def create_research(body: m.ResearchIn, user: CurrentUser) -> m.Research:
    with user_tx(user.id) as tx:
        if "research" not in runs.enabled_agents(tx):
            raise ApiError("conflict", "Research is switched off. Turn it on under Agents.")
        return research.model(research.ask(tx, body.question))
