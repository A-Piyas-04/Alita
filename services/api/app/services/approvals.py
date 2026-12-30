"""Actions waiting for a yes. Approving re-checks the present before doing anything."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from datetime import date, datetime, time
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..db import Row, Tx, user_tx
from ..engine.dates import when_text
from ..errors import ApiError, not_found
from ..toolbox.base import ToolTrouble
from . import (
    clock,
    commitments,
    devices,
    doing,
    drafts,
    entities,
    memories,
    planner,
    queue,
    runs,
    tasks,
    work_wake,
    world,
)
from .entities import By

Payload = dict[str, Any]


class Stale(Exception):
    """The thing changed since the question was asked. `fresh` is the same question, updated."""

    def __init__(self, fresh: Payload) -> None:
        super().__init__("stale")
        self.fresh = fresh


@dataclass(frozen=True, slots=True)
class Outcome:
    message: str
    activity_id: UUID | None = None
    action_id: UUID | None = None  # happens outside, after this is saved


def line(label: str, before: str | None = None, after: str | None = None) -> dict[str, Any]:
    return {"label": label, "before": before, "after": after}


def create(
    tx: Tx,
    *,
    agent: str,
    action_type: str,
    title: str,
    rationale: str,
    payload: Mapping[str, Any],
    message_id: UUID | None = None,
) -> Row:
    row = tx.one(
        """insert into approvals
             (user_id, agent, action_type, title, rationale, payload, message_id, created_at,
              expires_at)
           values (%(uid)s, %(agent)s, %(type)s, %(title)s, %(why)s, %(payload)s, %(message)s,
                   %(now)s, %(now)s::timestamptz + interval '7 days') returning *""",
        {
            "agent": agent,
            "type": action_type,
            "title": title[:300],
            "why": rationale,
            "payload": Jsonb(dict(payload)),
            "message": message_id,
            "now": clock.now(),
        },
    )
    assert row is not None
    return row


def model(tx: Tx, row: Row) -> m.Approval:
    payload = row["payload"]
    draft = None
    if payload.get("draft_id"):
        try:
            draft = m.Draft(**drafts.one(tx, payload["draft_id"]))
        except ApiError:
            draft = None
    status = row["status"]
    if status == "pending" and row["expires_at"] <= clock.now():
        status = "expired"
    lines = [m.CardLine(**x) for x in payload.get("lines", [])]
    return m.Approval(**{**row, "status": status, "lines": lines, "draft": draft})


def listing(
    tx: Tx, status: str | None = None, before: tuple[datetime, UUID] | None = None, limit: int = 50
) -> list[Row]:
    params: dict[str, Any] = {"now": clock.now(), "limit": limit}
    query = "select * from approvals where user_id = %(uid)s"
    if status == "pending":
        query += " and status = 'pending' and expires_at > %(now)s"
    elif status == "expired":
        query += " and (status = 'expired' or (status = 'pending' and expires_at <= %(now)s))"
    elif status:
        query += " and status = %(status)s"
        params["status"] = status
    if before is not None:
        query += " and (created_at, id) < (%(b_at)s, %(b_id)s)"
        params["b_at"], params["b_id"] = before
    return tx.all(query + " order by created_at desc, id desc limit %(limit)s", params)


def one(tx: Tx, approval_id: UUID, lock: bool = False) -> Row:
    row = tx.one(
        "select * from approvals where id = %(id)s and user_id = %(uid)s"
        + (" for update" if lock else ""),
        {"id": approval_id},
    )
    if row is None:
        raise not_found("That request")
    return row


def _settle(tx: Tx, approval_id: UUID, status: str, result: Mapping[str, Any]) -> Row:
    row = tx.one(
        """update approvals set status = %(status)s, decided_at = %(now)s, result = %(result)s
           where id = %(id)s and user_id = %(uid)s returning *""",
        {
            "status": status,
            "now": clock.now(),
            "result": Jsonb(dict(result)),
            "id": approval_id,
        },
    )
    assert row is not None
    if row["payload"].get("step_id"):
        work_wake.wake(tx, row["payload"]["step_id"])
    return row


def _open(tx: Tx, approval_id: UUID) -> Row:
    row = one(tx, approval_id, lock=True)
    if row["status"] != "pending":
        raise ApiError("conflict", "You've already decided on this one.")
    if row["expires_at"] <= clock.now():
        # Written outside this transaction's fate: the nightly clean-up also marks it.
        raise ApiError("conflict", "This request is over a week old, so I've let it go.")
    return row


def reject(tx: Tx, approval_id: UUID) -> Row:
    row = _open(tx, approval_id)
    draft_id = row["payload"].get("draft_id")
    if draft_id:
        tx.run(
            """update drafts set status = 'discarded'
               where id = %(id)s and user_id = %(uid)s and status = 'draft'""",
            {"id": draft_id},
        )
    from . import audit

    audit.record(
        tx,
        actor="user",
        action="approval.reject",
        summary=f"Said no to: {row['title']}",
        entity_type="approval",
        entity_id=approval_id,
    )
    return _settle(tx, approval_id, "rejected", {"message": "Left as it was."})


def approve(tx: Tx, approval_id: UUID, edits: m.ApprovalEdit | None) -> m.ApproveOut:
    row = _open(tx, approval_id)
    payload: Payload = dict(row["payload"])
    if row["action_type"] == "tool.run":
        payload |= {"approval_id": row["id"], "message_id": row["message_id"]}
    changes = edits.model_dump(exclude_unset=True, exclude_none=True) if edits else {}
    execute = EXECUTORS.get(row["action_type"])
    if execute is None:
        raise ApiError("invalid", "I don't know how to do that yet.")
    run_id = runs.record(tx, "automation", "user", f"Did what you approved: {row['title']}")
    by = By(row["agent"], f"You approved it. {row['rationale']}".strip(), run_id)
    try:
        # A savepoint, so a half-done bulk action leaves nothing behind when part of it is stale.
        with tx.conn.transaction():
            outcome = execute(tx, payload, changes, by)
    except Stale as stale:
        fresh = create(
            tx,
            agent=row["agent"],
            action_type=row["action_type"],
            title=row["title"],
            rationale=row["rationale"],
            payload=stale.fresh,
            message_id=row["message_id"],
        )
        message = "Things changed since I asked, so here's the question again, up to date."
        old = _settle(
            tx, approval_id, "expired", {"message": message, "replaced_by": str(fresh["id"])}
        )
        return m.ApproveOut(approval=model(tx, old), message=message, replaced_by=fresh["id"])
    except ApiError as exc:
        if exc.code not in ("not_found", "conflict"):
            raise
        failed = _settle(tx, approval_id, "failed", {"message": exc.message})
        return m.ApproveOut(approval=model(tx, failed), message=exc.message)
    if outcome.action_id:
        said = {"message": outcome.message, "action_id": str(outcome.action_id)}
        waiting = _settle(tx, approval_id, "approved", said)
        return m.ApproveOut(
            approval=model(tx, waiting), message=outcome.message, action_id=outcome.action_id
        )
    done = _settle(tx, approval_id, "executed", {"message": outcome.message})
    return m.ApproveOut(
        approval=model(tx, done), message=outcome.message, activity_id=outcome.activity_id
    )


def say_yes(user_id: UUID, approval_id: UUID, edits: m.ApprovalEdit | None = None) -> m.ApproveOut:
    """Approve, and then do what happens outside. That never runs inside our transaction."""
    with user_tx(user_id) as tx:
        out = approve(tx, approval_id, edits)
    if out.action_id is None:
        return out
    row = doing.run(user_id, out.action_id)
    with user_tx(user_id) as tx:
        out.approval = model(tx, one(tx, approval_id))
    out.message = row["result"] or out.message
    out.url = row["url"]
    return out


# ---------------------------------------------------------------- what each kind of approval does
def _unchanged(tx: Tx, kind: str, payload: Payload, refresh: Callable[[Row], Payload]) -> Row:
    """The row, if it is still as it was when the question was asked."""
    row = entities.get(tx, kind, payload["id"])
    if payload.get("seen") and row["updated_at"].isoformat() != payload["seen"]:
        raise Stale({**payload, **refresh(row), "seen": row["updated_at"].isoformat()})
    return row


PROFILE_KINDS = {
    "responsibility": "responsibility",
    "goal": "goal",
    "project": "project",
    "person": "person",
    "habit": "habit",
    "life_area": "area",
}
PAUSED: dict[str, dict[str, Any]] = {
    "responsibility": {"status": "paused"},
    "goal": {"status": "paused"},
    "project": {"status": "paused"},
    "habit": {"active": False},
}


def change_profile(tx: Tx, p: Payload, edits: Mapping[str, Any], by: By) -> Outcome:
    kind = PROFILE_KINDS[p["kind"]]
    name_column = entities.ENTITIES[kind].name_column
    title = str(edits.get("title") or p["title"])
    details = edits.get("details", p.get("details"))
    values: dict[str, Any] = {name_column: title}
    if details and kind in ("responsibility", "project", "person"):
        values["notes"] = details
    if details and kind == "goal":
        values["why"] = details
    if p.get("target_date") and kind in ("goal", "project"):
        values["target_date"] = date.fromisoformat(p["target_date"])
    if p.get("area_id") and kind != "area":
        values["area_id"] = p["area_id"]
    if p["change"] == "add":
        if kind == "responsibility":
            values["started_on"] = clock.now().date()
        _, activity = entities.create(tx, kind, values, by)
        return Outcome(f"Added {title} to your life profile.", activity)
    row = _unchanged(tx, kind, p, lambda r: {"title": r[name_column]})
    if p["change"] == "archive":
        _, done = entities.archive(tx, kind, row["id"], by)
        return Outcome(f"Archived {row[name_column]}. It's kept under Chapters.", done)
    if p["change"] == "pause":
        if kind not in PAUSED:
            raise ApiError("conflict", "That can be archived, but not paused.")
        _, done = entities.update(tx, kind, row["id"], PAUSED[kind], by, action="pause")
        return Outcome(f"Paused {row[name_column]}.", done)
    _, done = entities.update(tx, kind, row["id"], values, by)
    return Outcome(f"Updated {title}.", done)


def _draft(tx: Tx, p: Payload, edits: Mapping[str, Any], by: By) -> Outcome:
    row = drafts.one(tx, p["draft_id"])
    if row["status"] in ("sent", "discarded"):
        raise ApiError("conflict", "That message is already dealt with.")
    changes = {k: edits[k] for k in ("subject", "body") if k in edits}
    if p.get("commitment_id"):
        promise = commitments.one(tx, p["commitment_id"])
        if promise["status"] not in ("open", "renegotiating"):
            raise ApiError("conflict", "That promise is already settled, so nothing needs saying.")
        due = edits.get("proposed_due_at") or p.get("proposed_due_at")
        if due is not None:
            moment = datetime.fromisoformat(due) if isinstance(due, str) else due
            if moment <= clock.now():
                raise ApiError("conflict", "The date in this message has passed. Ask me again.")
            commitments.renegotiate(tx, promise["id"], moment, by)
    activity = drafts.approve(tx, row["id"], changes, by)
    who = row["recipient"] or "them"
    return Outcome(f"The message to {who} is ready. Send it, then tell me you did.", activity)


def _commitment_cancel(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    row = _unchanged(tx, "commitment", p, lambda r: {})
    _, activity = entities.update(
        tx, "commitment", row["id"], {"status": "cancelled"}, by, action="cancel"
    )
    return Outcome(
        f"“{row['title']}” is no longer promised. Let them know if you haven't.", activity
    )


def _commitment_fulfil(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    row = _unchanged(tx, "commitment", p, lambda r: {})
    return Outcome(f"Marked “{row['title']}” as delivered.", commitments.fulfil(tx, row["id"], by))


def _moments(values: Mapping[str, Any]) -> dict[str, Any]:
    names = ("due_at", "not_before", "starts_at", "ends_at")
    return {
        k: datetime.fromisoformat(v) if k in names and isinstance(v, str) else v
        for k, v in values.items()
    }


def _task_change(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    row = _unchanged(tx, "task", p, lambda r: {})
    _, activity = tasks.change(tx, row["id"], _moments(p["values"]), clock.now(), by)
    return Outcome(f"Updated “{row['title']}”.", activity)


def _event_move(tx: Tx, p: Payload, edits: Mapping[str, Any], by: By) -> Outcome:
    now = clock.now()
    prefs = world.load_prefs(tx)

    def refresh(r: Row) -> Payload:
        current = when_text(r["starts_at"], now, prefs)
        target = when_text(datetime.fromisoformat(p["values"]["starts_at"]), now, prefs)
        return {"lines": [line("When", current, target)]}

    row = _unchanged(tx, "event", p, refresh)
    chosen = {k: edits[k] for k in ("starts_at", "ends_at") if k in edits}
    values = {**_moments(p["values"]), **chosen}
    if "starts_at" in chosen and "ends_at" not in chosen:
        values["ends_at"] = values["starts_at"] + (row["ends_at"] - row["starts_at"])
    if values["ends_at"] <= values["starts_at"]:
        raise ApiError("invalid", "The end has to come after the start.")
    summary = f'Moved "{row["title"]}" to {when_text(values["starts_at"], now, prefs)}'
    _, activity = entities.update(tx, "event", row["id"], values, by, summary, "move")
    return Outcome(summary + ".", activity)


def _event_cancel(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    row = _unchanged(tx, "event", p, lambda r: {})
    summary = f'Cancelled "{row["title"]}"'
    _, activity = entities.update(
        tx, "event", row["id"], {"status": "cancelled"}, by, summary, "cancel"
    )
    return Outcome(summary + ".", activity)


def _memory_replace(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    old = memories.one(tx, p["id"])
    if old["status"] != "active":
        raise ApiError("conflict", "That memory has already been replaced.")
    _, activity = memories.supersede(tx, p["id"], p["values"], by)
    return Outcome("Corrected what I remember.", activity)


def _plan_apply(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    now = clock.now()
    proposal = planner.load_proposal(tx, UUID(p["proposal_id"]))
    if not planner.still_fits(tx, proposal, now):
        fresh = planner.propose(tx, proposal.scope, now)
        raise Stale(
            {"proposal_id": str(fresh.id), "lines": plan_lines(tx, fresh, now)},
        )
    return Outcome(proposal.summary, planner.commit(tx, proposal, by, now))


def plan_lines(tx: Tx, p: m.Proposal, now: datetime) -> list[dict[str, Any]]:
    prefs = world.load_prefs(tx)
    out = [
        line(c.title, when_text(c.from_start, now, prefs), when_text(c.starts_at, now, prefs))
        for c in p.move
        if c.from_start
    ]
    out += [line(c.title, None, when_text(c.starts_at, now, prefs)) for c in p.add]
    out += [line(c.title, when_text(c.starts_at, now, prefs), "taken off") for c in p.remove]
    return out[:12]


def _calendar_push(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    row = entities.get(tx, "event", p["id"])
    if row["status"] == "cancelled":
        raise ApiError("conflict", "That event has been cancelled.")
    queue.enqueue(tx, "calendar.push", clock.now(), {"event_id": str(row["id"])})
    return Outcome(f"“{row['title']}” is on its way to Google Calendar.")


def _bulk(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    fresh, stale = [], False
    done = 0
    for item in p["items"]:
        try:
            EXECUTORS[item["action_type"]](tx, dict(item["payload"]), {}, by)
            done += 1
            fresh.append(item)
        except Stale as s:
            stale = True
            fresh.append({**item, "payload": s.fresh})
    if stale:
        raise Stale({**p, "items": fresh})
    return Outcome(f"Made all {done} changes.")


def _week_change(tx: Tx, p: Payload, _: Mapping[str, Any], by: By) -> Outcome:
    values = {
        k: time.fromisoformat(v) if k in ("starts", "ends") else v
        for k, v in (p.get("values") or {}).items()
    }
    activity: UUID | None
    if p.get("id") is None:
        row, activity = entities.create(tx, "rhythm", {**values, "source": "chat"}, by)
        text = f"“{row['title']}” is in your week now."
    else:
        row = entities.get(tx, "rhythm", p["id"])
        if values:
            _, activity = entities.update(tx, "rhythm", row["id"], values, by)
            text = f"Changed “{row['title']}” in your week."
        else:
            activity = entities.delete(tx, "rhythm", row["id"], by)
            text = f"“{row['title']}” is no longer in your week."
    queue.adapt_soon(tx)
    return Outcome(text, activity)


def _tool_run(tx: Tx, p: Payload, edits: Mapping[str, Any], by: By) -> Outcome:
    here = UUID(p["device"]) if p.get("device") else None
    tool = doing.allowed(tx, devices.able(devices.around(tx, here), here)).get(p["tool"])
    if tool is None:
        raise ApiError("conflict", "That isn't allowed or connected any more.")
    given = {**p["args"], **{k: v for k, v in edits.items() if k in p["args"]}}
    try:
        args = doing.check(tool, given)
        target = devices.pick(tx, tool, args, here) if tool.device else None
    except ToolTrouble as exc:
        raise ApiError("invalid", exc.message) from exc
    row = doing.plan(
        tx,
        tool,
        args,
        doing.key_of("approval", p["approval_id"]),
        approval_id=p["approval_id"],
        message_id=p["message_id"],
        step_id=p.get("step_id"),
        device_id=target,
    )
    return Outcome("On it.", action_id=row["id"])


Executor = Callable[[Tx, Payload, Mapping[str, Any], By], Outcome]
EXECUTORS: dict[str, Executor] = {
    "profile.change": change_profile,
    "week.change": _week_change,
    "draft.approve": _draft,
    "commitment.cancel": _commitment_cancel,
    "commitment.fulfil": _commitment_fulfil,
    "task.change": _task_change,
    "event.move": _event_move,
    "event.cancel": _event_cancel,
    "memory.replace": _memory_replace,
    "plan.apply": _plan_apply,
    "calendar.push": _calendar_push,
    "bulk": _bulk,
    "tool.run": _tool_run,
}
