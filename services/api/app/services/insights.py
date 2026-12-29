"""Signals become insights, insights become calm notifications, and one tap acts on them."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..db import Row, Tx
from ..engine import nudges, signals
from ..engine.dates import END_OF_DAY, at, in_daily_window, user_day
from ..engine.nudges import Candidate, NudgePrefs, Sent
from ..engine.reminders import Reminder
from ..engine.types import Prefs
from ..errors import ApiError, not_found
from . import approvals, commitments, drafts, entities, planner, queue, recovery, runs, tasks, world

OPEN = "status in ('new','shown') and resolved_at is null"
BRIEFS = ("brief.morning", "review.evening", "review.weekly")


def nudge_prefs(tx: Tx, profile: Row) -> NudgePrefs:
    enabled = runs.enabled_agents(tx)
    off = {k for k, on in profile["notification_prefs"].items() if not on}
    if profile["autonomy"].get("send_reminders") == "ask":
        off |= {"event_reminder", *nudges.FOLLOW_UPS}
    return NudgePrefs(
        tz=profile["timezone"],
        quiet_start=profile["quiet_start"],
        quiet_end=profile["quiet_end"],
        max_daily=profile["max_daily_nudges"],
        paused_until=profile["proactive_paused_until"],
        off_kinds=frozenset(off),
        off_agents=frozenset(a for a in signals.AGENT_OF.values() if a not in enabled),
        after_brief=None
        if "brief.morning" in off
        else nudges.after_brief(profile["quiet_end"], profile["briefing_time"]),
        follow_up=profile["follow_up"],
        focus_until=profile["focus_until"],
    )


# ---------------------------------------------------------------- detecting
def refresh(tx: Tx, now: datetime) -> list[Row]:
    """Brings the insight table in line with what is true right now."""
    enabled = runs.enabled_agents(tx)
    found = [
        s
        for s in signals.detect(world.load_snapshot(tx, now), now)
        if signals.AGENT_OF[s.kind] in enabled
    ]
    lowered: dict[str, str] = {}
    for s in found:
        severity = lowered.setdefault(
            s.kind, nudges.effective_severity("urgent", _outcomes(tx, s.kind))
        )
        value: str = s.severity if severity == "urgent" else nudges.LOWER[s.severity]
        tx.run(
            """insert into insights (user_id, kind, severity, title, body, entity_type, entity_id,
                 actions, dedupe_key, created_at)
               values (%(uid)s, %(kind)s, %(severity)s, %(title)s, %(body)s, %(etype)s, %(eid)s,
                 %(actions)s, %(key)s, %(now)s)
               on conflict (user_id, dedupe_key) do update set severity = excluded.severity,
                 title = excluded.title, body = excluded.body, actions = excluded.actions,
                 resolved_at = null
               where insights.severity <> excluded.severity or insights.title <> excluded.title
                 or insights.body <> excluded.body or insights.resolved_at is not null""",
            {
                "kind": s.kind,
                "severity": value,
                "title": s.title,
                "body": s.body,
                "etype": s.entity_type,
                "eid": s.entity_id,
                "actions": Jsonb(list(s.actions)),
                "key": s.dedupe_key,
                "now": now,
            },
        )
    tx.run(
        f"""update insights set resolved_at = %(now)s where user_id = %(uid)s
            and (status = 'snoozed' or {OPEN}) and resolved_at is null
            and dedupe_key <> all(%(keys)s)""",
        {"now": now, "keys": [s.dedupe_key for s in found]},
    )
    tx.run(
        """update insights set status = 'new', snoozed_until = null where user_id = %(uid)s
           and status = 'snoozed' and snoozed_until <= %(now)s""",
        {"now": now},
    )
    return listing(tx)


def _outcomes(tx: Tx, kind: str) -> list[str]:
    rows = tx.all(
        """select status from insights where user_id = %(uid)s and kind = %(kind)s
           and status in ('acted','dismissed') order by updated_at desc limit 3""",
        {"kind": kind},
    )
    return [r["status"] for r in rows]


def lowered_kinds(tx: Tx) -> list[str]:
    kinds = tx.all("select distinct kind from insights where user_id = %(uid)s order by kind")
    return [
        k["kind"]
        for k in kinds
        if nudges.effective_severity("urgent", _outcomes(tx, k["kind"])) != "urgent"
    ]


def listing(tx: Tx) -> list[Row]:
    return tx.all(
        f"""select * from insights where user_id = %(uid)s and {OPEN}
            order by array_position(array['urgent','normal','low'], severity), created_at desc
            limit 50"""
    )


# ---------------------------------------------------------------- telling the user
def _sent_today(tx: Tx, prefs: Prefs, now: datetime) -> list[Sent]:
    start = at(user_day(now, prefs), END_OF_DAY, prefs.tz) - timedelta(days=1)
    rows = tx.all(
        """select sent_at, urgent, data from notifications where user_id = %(uid)s
           and status = 'sent' and sent_at > %(from)s and sent_at <= %(now)s
           and coalesce(data->>'kind', '') <> all(%(briefs)s)""",
        {"from": start, "now": now, "briefs": list(BRIEFS)},
    )
    return [
        Sent(r["sent_at"], r["urgent"], r["data"].get("subject"), r["data"].get("kind") or "")
        for r in rows
    ]


def _notify(
    tx: Tx,
    now: datetime,
    *,
    title: str,
    body: str,
    data: dict[str, Any],
    urgent: bool = False,
    insight_id: Any = None,
    suppressed: str | None = None,
) -> Row:
    row = tx.one(
        """insert into notifications (user_id, insight_id, title, body, data, urgent, status,
             suppressed_reason, sent_at, created_at)
           values (%(uid)s, %(insight)s, %(title)s, %(body)s, %(data)s, %(urgent)s, %(status)s,
             %(reason)s, %(sent)s, %(now)s) returning *""",
        {
            "insight": insight_id,
            "title": title,
            "body": body,
            "data": Jsonb(data),
            "urgent": urgent,
            "status": "suppressed" if suppressed else "sent",
            "reason": suppressed,
            "sent": None if suppressed else now,
            "now": now,
        },
    )
    assert row is not None
    return row


def _untold(tx: Tx, open_insights: Sequence[Row]) -> list[Row]:
    """Insights nobody has been told about, or that became urgent since."""
    rows = tx.all(
        "select data, urgent from notifications where user_id = %(uid)s and data ? 'insights'"
    )
    told = {
        (str(i), bool(r["urgent"]) or str(i) in r["data"].get("told_urgent", []))
        for r in rows
        for i in r["data"]["insights"]
    }
    out = []
    for i in open_insights:
        key = str(i["id"])
        if (key, True) in told or (i["severity"] != "urgent" and (key, False) in told):
            continue
        out.append(i)
    return out


def route_of(row: Row) -> str:
    kind, entity = row["entity_type"], row["entity_id"]
    return {
        "task": f"/planner?task={entity}",
        "event": f"/planner?event={entity}",
        "commitment": f"/planner?promise={entity}",
        "block": "/planner",
        "day": "/planner",
        "goal": f"/life?goal={entity}",
        "person": f"/life?person={entity}",
        "area": f"/life?area={entity}",
        "draft": "/activity?tab=approvals",
    }.get(kind or "", "/today")


def _acts_before(tx: Tx, row: Row, now: datetime) -> datetime | None:
    column = {"task": ("tasks", "due_at"), "event": ("events", "starts_at")}.get(row["entity_type"])
    if column is None:
        return None
    moment = tx.value(
        f"select {column[1]} from {column[0]} where id = %(id)s and user_id = %(uid)s",
        {"id": row["entity_id"]},
    )
    return moment if moment and moment > now else None


def tell(tx: Tx, now: datetime, open_insights: Sequence[Row]) -> Row | None:
    """Runs every new insight through the filter. At most one notification comes out."""
    profile = world.profile(tx)
    prefs, engine_prefs = nudge_prefs(tx, profile), world.prefs_of(profile)
    sent = _sent_today(tx, engine_prefs, now)
    last = max((s.at for s in sent), default=None)
    going: list[Row] = []
    for i in _untold(tx, open_insights):
        candidate = Candidate(
            i["kind"],
            signals.AGENT_OF.get(i["kind"], "monitoring"),
            i["severity"],
            str(i["entity_id"]) if i["entity_id"] else None,
            _acts_before(tx, i, now),
        )
        ruling = nudges.judge(candidate, prefs, sent, now)
        urgent = i["severity"] == "urgent"
        if ruling.action == "send" and not urgent and last and now - last < nudges.BATCH_WINDOW:
            _look_again(tx, last + nudges.BATCH_WINDOW)
        elif ruling.action == "send":
            going.append(i)
        elif ruling.action == "hold" and ruling.until:
            _look_again(tx, ruling.until)
        elif ruling.reason in ("same_subject", "daily_cap"):
            data = {"kind": i["kind"], "insights": [str(i["id"])]}
            _notify(
                tx,
                now,
                title=i["title"],
                body=i["body"],
                data=data,
                urgent=urgent,
                insight_id=i["id"],
                suppressed=ruling.reason,
            )
    if not going:
        return None
    title, body = nudges.batch([(i["title"], i["body"]) for i in going])
    first = going[0]
    tx.run(
        "update insights set status = 'shown' where user_id = %(uid)s and id = any(%(ids)s) "
        "and status = 'new'",
        {"ids": [i["id"] for i in going]},
    )
    return _notify(
        tx,
        now,
        title=title,
        body=body,
        urgent=any(i["severity"] == "urgent" for i in going),
        insight_id=first["id"],
        data={
            "kind": first["kind"] if len(going) == 1 else "several",
            "insights": [str(i["id"]) for i in going],
            "subject": str(first["entity_id"]) if first["entity_id"] else None,
            "route": route_of(first) if len(going) == 1 else "/today",
            "task_id": str(first["entity_id"])
            if len(going) == 1 and first["entity_type"] == "task"
            else None,
        },
    )


def _look_again(tx: Tx, moment: datetime) -> None:
    queue.enqueue(
        tx, "signals.scan", moment, {"once": True}, f"signals.scan:hold:{moment:%Y%m%dT%H%M}"
    )


def remind(tx: Tx, now: datetime, r: Reminder) -> Row | None:
    """Fires one reminder, unless it was already told or the user would rather not hear it."""
    known = tx.one(
        "select 1 from notifications where user_id = %(uid)s and data->>'key' = %(key)s",
        {"key": r.key},
    )
    if known or (r.until and now >= r.until):
        return None
    profile = world.profile(tx)
    prefs = replace(nudge_prefs(tx, profile), after_brief=None)  # a reminder can't wait
    candidate = Candidate(
        r.kind, "planning", "urgent" if r.urgent else "normal", r.entity_id, r.until
    )
    ruling = nudges.judge(candidate, prefs, _sent_today(tx, world.prefs_of(profile), now), now)
    if ruling.action == "drop" or (
        ruling.action == "hold" and r.until and ruling.until and ruling.until >= r.until
    ):
        return None
    if ruling.action == "hold" and ruling.until:
        queue.enqueue(tx, "reminder.fire", ruling.until, _payload(r), f"reminder:{r.key}:held")
        return None
    return _notify(
        tx,
        now,
        title=r.title,
        body=r.body,
        urgent=r.urgent,
        data={
            "kind": r.kind,
            "key": r.key,
            "subject": r.entity_id,
            "route": r.route,
            "task_id": r.task_id,
            "block_id": r.entity_id if r.kind in nudges.FOLLOW_UPS else None,
        },
    )


def reroute(tx: Tx, notification_id: Any, route: str) -> Row:
    """Where a tap on it leads, known only once the conversation has it."""
    row = tx.one(
        """update notifications set data = data || jsonb_build_object('route', %(route)s::text)
           where id = %(id)s and user_id = %(uid)s returning *""",
        {"id": notification_id, "route": route},
    )
    assert row is not None
    return row


def may_notify(tx: Tx, kind: str, agent: str, now: datetime) -> bool:
    """Would the filter let a normal note of this kind through right now?"""
    profile = world.profile(tx)
    prefs = nudge_prefs(tx, profile)
    ruling = nudges.judge(
        Candidate(kind, agent, "normal", None),
        prefs,
        _sent_today(tx, world.prefs_of(profile), now),
        now,
    )
    return ruling.action == "send"


def notify_question(tx: Tx, now: datetime, row: Row, conversation_id: Any) -> Row:
    return _notify(
        tx,
        now,
        title=row["question"],
        body=row["why"] or "Tap to answer.",
        data={
            "kind": "question",
            "key": f"question:{row['id']}",
            "question": str(row["id"]),
            "options": row["options"],
            "route": f"/chat?conversation={conversation_id}",
        },
    )


def notify_plan(tx: Tx, now: datetime, title: str, body: str, conversation_id: Any) -> Row:
    route = f"/chat?conversation={conversation_id}"
    return _notify(tx, now, title=title, body=body, data={"kind": "plan_changed", "route": route})


def notify_thought(tx: Tx, now: datetime, text: str, conversation_id: Any) -> Row:
    route = f"/chat?conversation={conversation_id}"
    return _notify(
        tx,
        now,
        title="I've been thinking",
        body=text if len(text) <= 160 else text[:159].rstrip() + "…",
        data={"kind": "thought", "route": route},
    )


def _payload(r: Reminder) -> dict[str, Any]:
    if r.key.startswith(("event:", "block:", "checkin:")):
        return {"key": r.key}
    return {"kind": r.kind, "title": r.title, "body": r.body, "route": r.route}


def announce_brief(tx: Tx, now: datetime, kind: str, key: str, title: str, body: str) -> Row | None:
    """Briefs were asked for by the user, so they don't count against the cap. Pause still holds."""
    prefs = nudge_prefs(tx, world.profile(tx))
    if kind in prefs.off_kinds or (prefs.paused_until and now < prefs.paused_until):
        return None
    known = tx.one(
        "select 1 from notifications where user_id = %(uid)s and data->>'key' = %(key)s",
        {"key": key},
    )
    if known:
        return None
    if in_daily_window(now, prefs.quiet_start, prefs.quiet_end, prefs.tz):
        return None
    # What the brief has just said doesn't need a second notification.
    said = [i for i in listing(tx) if nudges.names(i["title"], f"{title} {body}")]
    data = {
        "kind": kind,
        "key": key,
        "route": "/today",
        "insights": [str(i["id"]) for i in said],
        "told_urgent": [str(i["id"]) for i in said if i["severity"] == "urgent"],
    }
    return _notify(tx, now, title=title, body=body, data=data)


# ---------------------------------------------------------------- acting on one
def one(tx: Tx, insight_id: UUID) -> Row:
    row = tx.one(
        "select * from insights where id = %(id)s and user_id = %(uid)s", {"id": insight_id}
    )
    if row is None:
        raise not_found("That note")
    return row


def settle(tx: Tx, insight_id: UUID, status: str, until: datetime | None = None) -> None:
    one(tx, insight_id)
    tx.run(
        """update insights set status = %(status)s, snoozed_until = %(until)s
           where id = %(id)s and user_id = %(uid)s""",
        {"status": status, "until": until, "id": insight_id},
    )


def act(tx: Tx, insight_id: UUID, action: str, now: datetime) -> m.ActOut:
    row = one(tx, insight_id)
    if action not in {a["kind"] for a in row["actions"]}:
        raise ApiError("invalid", "That isn't something I can do from here.")
    entity = row["entity_id"]
    out = _act(tx, row, action, entity, now)
    if action != "open":
        settle(tx, insight_id, "dismissed" if action == "dismiss" else "acted")
    return out


def _act(tx: Tx, row: Row, action: str, entity: UUID, now: datetime) -> m.ActOut:
    prefs = world.load_prefs(tx)
    if action == "open":
        return m.ActOut(message="", route=route_of(row))
    if action == "talk":
        return m.ActOut(message="", prompt=PROMPTS.get(row["kind"], "{}").format(_subject(row)))
    if action == "replan":
        today = row["dedupe_key"].endswith(str(user_day(now, prefs)))
        proposal = planner.propose(
            tx, "today" if row["kind"] == "overload" and today else "week", now
        )
        return m.ActOut(message=proposal.summary, proposal=proposal)
    if action == "complete":
        tasks.complete(tx, entity, now)
        return m.ActOut(message="Done. One less thing.")
    if action == "drop":
        tasks.close(tx, entity, "cancelled", {})
        return m.ActOut(message="Dropped. That frees some room.")
    if action == "fulfilled":
        commitments.fulfil(tx, entity)
        return m.ActOut(message="Good. That promise is closed.")
    if action == "contacted":
        entities.update(tx, "person", entity, {"last_contact_at": now})
        return m.ActOut(message="Noted.")
    if action == "recover":
        return _recover(tx, row, entity, now)
    if action == "draft":
        return _draft(tx, row, entity)
    return m.ActOut(message="All right, I'll leave it.")


# What the button starts, in the user's own voice: they see it as their message.
PROMPTS = {
    "postponed": "I keep putting off “{}”. Help me make it smaller, or tell me to let it go.",
    "stale_goal": "Let's talk about my goal “{}”. It has been quiet lately.",
    "area_neglected": "Help me make some room for {} this week.",
}
ENDINGS = (" keeps slipping", " has been quiet", " this week")


def _subject(row: Row) -> str:
    title = str(row["title"]).removeprefix("Not much ")
    for ending in ENDINGS:
        title = title.removesuffix(ending)
    return title


def _recover(tx: Tx, row: Row, entity: UUID, now: datetime) -> m.ActOut:
    found = recovery.for_commitment(tx, entity, now)
    return m.ActOut(message=found.message, proposal=found.proposal, approval_id=found.approval_id)


def _draft(tx: Tx, row: Row, entity: UUID) -> m.ActOut:
    """A short message without a model call. The user can change every word before approving."""
    values: dict[str, Any] = {
        "person_id": None,
        "commitment_id": None,
        "recipient": None,
        "channel": "other",
        "subject": None,
    }
    if row["entity_type"] == "commitment":
        c = commitments.one(tx, entity)
        values |= {"person_id": c["person_id"], "commitment_id": c["id"], "recipient": c["who"]}
        values["body"] = (
            f"Hi{_name(c['who'])}, just checking in on {c['title']}. "
            "When do you think you could get it to me?"
        )
    elif row["entity_type"] == "draft":
        d = drafts.one(tx, entity)
        values |= {k: d[k] for k in ("person_id", "commitment_id", "recipient", "channel")}
        values["body"] = (
            f"Hi{_name(d['recipient'])}, following up on my last message. "
            "Did you get a chance to look at it?"
        )
    else:
        p = entities.get(tx, "person", entity)
        values |= {"person_id": p["id"], "recipient": p["name"]}
        values["body"] = f"Hi{_name(p['name'])}, it's been a while! How have you been?"
    draft = drafts.create(tx, values)
    approval = approvals.create(
        tx,
        agent="communication",
        action_type="draft.approve",
        title=f"Message to {values['recipient'] or 'them'}",
        rationale=row["title"] + ".",
        payload={"draft_id": str(draft["id"]), "lines": []},
    )
    return m.ActOut(
        message="Here's a short message. Change anything you like.", approval_id=approval["id"]
    )


def _name(who: str | None) -> str:
    return f" {who}" if who else ""
