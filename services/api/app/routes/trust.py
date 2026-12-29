"""Agents, approvals, drafts and the activity log: seeing and steering what ALITA does."""

from __future__ import annotations

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Query

from .. import models as m
from ..agents.registry import AGENTS, BY_SLUG
from ..ai.redact import redact
from ..auth import CurrentUser
from ..db import Row, Tx, user_tx
from ..engine import wishes
from ..errors import ApiError
from ..services import activity, approvals, audit, drafts, queue
from .common import Cursor, Limit, decode_cursor, next_cursor

router = APIRouter(tags=["trust"])


# ---------------------------------------------------------------- agents
def _agents(tx: Tx) -> list[m.Agent]:
    settings: dict[str, Row] = {
        r["agent"]: r for r in tx.all("select * from agent_settings where user_id = %(uid)s")
    }
    last: dict[str, Row] = {
        r["agent"]: r
        for r in tx.all(
            """select distinct on (agent) agent, summary, started_at from agent_runs
               where user_id = %(uid)s and status = 'done' order by agent, started_at desc"""
        )
    }
    out = []
    for a in AGENTS:
        mine, run = settings.get(a.slug), last.get(a.slug)
        out.append(
            m.Agent(
                slug=a.slug,
                name=a.name,
                description=a.description,
                enabled=mine["enabled"] if mine else True,
                can_disable=a.can_disable,
                extra_instructions=mine["extra_instructions"] if mine else None,
                kept_to=list(wishes.read(mine["extra_instructions"]).lines)
                if mine and a.slug == "planning"
                else [],
                last_run_at=run["started_at"] if run else None,
                last_summary=run["summary"] if run else None,
            )
        )
    return out


@router.get("/agents")
def list_agents(user: CurrentUser) -> list[m.Agent]:
    with user_tx(user.id) as tx:
        return _agents(tx)


@router.get("/agents/working")
def working(user: CurrentUser) -> list[m.AgentRun]:
    """Who is thinking at this very moment. Anything older than a minute was cut off."""
    with user_tx(user.id) as tx:
        rows = tx.all(
            """select * from agent_runs where user_id = %(uid)s and status = 'running'
                 and started_at > now() - interval '1 minute' order by started_at, agent"""
        )
    return [m.AgentRun(**r) for r in rows]


@router.patch("/agents/{slug}")
def update_agent(slug: m.AgentSlug, body: m.AgentPatch, user: CurrentUser) -> m.Agent:
    agent = BY_SLUG[slug]
    values = body.model_dump(exclude_unset=True)
    if values.get("enabled") is False and not agent.can_disable:
        raise ApiError("conflict", f"{agent.name} can't be switched off: I need it to work at all.")
    if "extra_instructions" in values:
        values["extra_instructions"] = redact(values["extra_instructions"] or "")[0].strip() or None
    with user_tx(user.id) as tx:
        for column in values:
            tx.run(
                f"""insert into agent_settings (user_id, agent, {column})
                    values (%(uid)s, %(agent)s, %(value)s)
                    on conflict (user_id, agent) do update set {column} = excluded.{column}""",
                {"agent": slug, "value": values[column]},
            )
        if values:
            what = (
                f"Switched {agent.name} {'on' if values['enabled'] else 'off'}"
                if "enabled" in values
                else f"Changed your instructions for {agent.name}"
            )
            audit.record(tx, actor="user", action="agent.update", summary=what)
            if slug == "planning":
                queue.adapt_soon(tx)
        return next(a for a in _agents(tx) if a.slug == slug)


@router.get("/agents/{slug}/runs")
def agent_runs(
    slug: m.AgentSlug, user: CurrentUser, cursor: Cursor = None, limit: Limit = 50
) -> m.Page[m.AgentRun]:
    before = decode_cursor(cursor)
    with user_tx(user.id) as tx:
        rows = tx.all(
            """select * from agent_runs where user_id = %(uid)s and agent = %(agent)s
                 and (%(at)s::timestamptz is null or (started_at, id) < (%(at)s, %(id)s))
               order by started_at desc, id desc limit %(limit)s""",
            {
                "agent": slug,
                "limit": limit,
                "at": before[0] if before else None,
                "id": before[1] if before else None,
            },
        )
    items = [m.AgentRun(**r) for r in rows]
    return m.Page(items=items, next_cursor=next_cursor(rows, limit, "started_at"))


# ---------------------------------------------------------------- approvals
ApprovalStatus = Literal["pending", "approved", "rejected", "expired", "executed", "failed"]


@router.get("/approvals")
def list_approvals(
    user: CurrentUser,
    status: ApprovalStatus | None = None,
    cursor: Cursor = None,
    limit: Limit = 50,
) -> m.Page[m.Approval]:
    with user_tx(user.id) as tx:
        rows = approvals.listing(tx, status, decode_cursor(cursor), limit)
        items = [approvals.model(tx, r) for r in rows]
    return m.Page(items=items, next_cursor=next_cursor(rows, limit))


@router.get("/approvals/{approval_id}")
def get_approval(approval_id: UUID, user: CurrentUser) -> m.Approval:
    with user_tx(user.id) as tx:
        return approvals.model(tx, approvals.one(tx, approval_id))


@router.post("/approvals/{approval_id}/approve")
def approve(approval_id: UUID, body: m.ApproveIn, user: CurrentUser) -> m.ApproveOut:
    with user_tx(user.id) as tx:
        return approvals.approve(tx, approval_id, body.edits)


@router.post("/approvals/{approval_id}/reject")
def reject(approval_id: UUID, user: CurrentUser) -> m.Approval:
    with user_tx(user.id) as tx:
        return approvals.model(tx, approvals.reject(tx, approval_id))


# ---------------------------------------------------------------- drafts
@router.get("/drafts")
def list_drafts(
    user: CurrentUser,
    status: Annotated[
        list[Literal["draft", "approved", "sent", "discarded"]] | None, Query()
    ] = None,
) -> list[m.Draft]:
    with user_tx(user.id) as tx:
        return [m.Draft(**r) for r in drafts.listing(tx, list(status) if status else None)]


@router.patch("/drafts/{draft_id}")
def update_draft(draft_id: UUID, body: m.DraftPatch, user: CurrentUser) -> m.Draft:
    with user_tx(user.id) as tx:
        drafts.edit(tx, draft_id, body.model_dump(exclude_unset=True, exclude_none=True))
        return m.Draft(**drafts.one(tx, draft_id))


@router.post("/drafts/{draft_id}/sent")
def draft_sent(draft_id: UUID, user: CurrentUser) -> m.Draft:
    with user_tx(user.id) as tx:
        drafts.mark_sent(tx, draft_id)
        return m.Draft(**drafts.one(tx, draft_id))


# ---------------------------------------------------------------- activity
@router.get("/activity")
def list_activity(
    user: CurrentUser,
    actor: Annotated[str | None, Query(max_length=40)] = None,
    entity: UUID | None = None,
    cursor: Cursor = None,
    limit: Limit = 50,
) -> m.Page[m.Activity]:
    with user_tx(user.id) as tx:
        rows = activity.listing(tx, actor, entity, decode_cursor(cursor), limit)
        now, prefs = activity.today(tx)
        items = [activity.model(r, now, prefs) for r in rows]
    return m.Page(items=items, next_cursor=next_cursor(rows, limit))


@router.post("/activity/{activity_id}/undo")
def undo(activity_id: UUID, user: CurrentUser) -> m.Activity:
    with user_tx(user.id) as tx:
        activity.undo(tx, activity_id)
        now, prefs = activity.today(tx)
        row = tx.one(
            "select * from activity_log where id = %(id)s and user_id = %(uid)s",
            {"id": activity_id},
        )
        assert row is not None
        return activity.model(row, now, prefs)
