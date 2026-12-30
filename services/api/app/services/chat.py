"""One chat turn: save, understand, act, answer.

A plain message is one model call. One that deserves it goes past several specialists first."""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Callable, Sequence
from contextlib import suppress
from datetime import datetime, timedelta
from functools import partial
from typing import Any, Literal
from uuid import UUID

from .. import models as m
from ..ai import context, gateway, ledger, prompt
from ..ai.redact import redact
from ..ai.schemas import CheckIn, PlanMove, TaskUpdate, TurnResult
from ..db import Row, Tx, user_tx
from ..engine import conversation, quick, routing
from ..engine.dates import clock_text
from ..engine.templates import OFFLINE_REPLY, queued_reply
from ..errors import ApiError, not_found
from ..toolbox.device import NAMES
from . import (
    apply_turn,
    approvals,
    clock,
    devices,
    doing,
    files,
    instant,
    progress,
    questions,
    queue,
    runs,
    status,
    team,
    turn_tools,
    world,
)
from .turn_present import remember
from .turn_present import save as save_state

log = logging.getLogger("alita")
PER_MINUTE = 20
STUCK = timedelta(minutes=3)
LONGEST_WAIT = timedelta(days=14)
# After this many seconds, what there is has to do: the host ends a request after 120.
SECOND_THOUGHTS = 40
SUMMARISE_AFTER = 32
KEEP_VERBATIM = 16
CONFUSED = (
    "I got tangled up on that one and changed nothing. Could you say it another way, "
    "maybe one thing at a time?"
)


def next_try(now: datetime) -> datetime:
    """Just after the daily quota comes back."""
    return ledger.resets_at(now) + timedelta(minutes=2)


CardState = Literal[
    "undone",
    "approved",
    "rejected",
    "expired",
    "answered",
    "skipped",
    "done",
    "missed",
    "moved",
    "working",
    "failed",
    "unsure",
    "stopped",
]
ACTION_STATES: dict[str, CardState] = {
    "waiting": "working",
    "running": "working",
    "done": "done",
    "failed": "failed",
    "unsure": "unsure",
}
WORK_STATES: dict[str, CardState] = {
    **{"planning": "working", "running": "working", "waiting": "working", "checking": "working"},
    **{"done": "done", "partly": "done", "failed": "failed", "cancelled": "stopped"},
}
SETTLED: dict[str, CardState] = {
    "executed": "approved",
    "approved": "approved",
    "rejected": "rejected",
}


def message_models(tx: Tx, rows: Sequence[Row]) -> list[m.Message]:
    """Messages with cards that say what is true now, not when they were written."""
    out = [m.Message(**r) for r in rows]
    known = files.of(tx, [i for r in rows for i in r["file_ids"]])
    for message, r in zip(out, rows, strict=True):
        message.files = [known[i] for i in r["file_ids"] if i in known]
    cards = [c for message in out for c in message.cards]
    undoable = [c.undo_activity_id for c in cards if c.undo_activity_id]
    asked = [c.entity_id for c in cards if c.entity_id and _asks(c)]
    undone = (
        tx.all(
            """select id from activity_log
               where user_id = %(uid)s and id = any(%(ids)s) and undone_at is not null""",
            {"ids": undoable},
        )
        if undoable
        else []
    )
    settled = (
        tx.all(
            """select id, status, expires_at from approvals
               where user_id = %(uid)s and id = any(%(ids)s)""",
            {"ids": asked},
        )
        if asked
        else []
    )
    wondered = [c.entity_id for c in cards if c.type == "question" and c.entity_id]
    replies = {
        r["id"]: r
        for r in (
            tx.all(
                """select id, status, answer from questions
                   where user_id = %(uid)s and id = any(%(ids)s) and status <> 'open'""",
                {"ids": wondered},
            )
            if wondered
            else []
        )
    }
    doings = _doings(tx, [c for c in cards if c.type == "action" and c.entity_id])
    under_way = _under_way(tx, [c.entity_id for c in cards if c.type == "work" and c.entity_id])
    went = _went(tx, [c.entity_id for c in cards if c.type == "check_in" and c.entity_id])
    gone = {r["id"] for r in undone}
    now = clock.now()
    state: dict[UUID, CardState] = {
        r["id"]: SETTLED.get(r["status"], "expired")
        for r in settled
        if r["status"] != "pending" or r["expires_at"] <= now
    }
    for c in cards:
        if c.undo_activity_id in gone:
            c.state, c.undo_activity_id, c.actions = "undone", None, []
        elif c.entity_id in state and _asks(c):
            c.state, c.actions = state[c.entity_id], []
        elif c.type == "question" and c.entity_id in replies:
            settled_now = replies[c.entity_id]
            c.state, c.answer, c.actions = settled_now["status"], settled_now["answer"], []
        elif c.type == "action" and c.entity_id in doings:
            act = doings[c.entity_id]
            c.state, c.detail = ACTION_STATES[act["status"]], act["result"]
            if act["url"]:
                c.actions = [m.CardAction(kind="open_link", label="Open", target=act["url"])]
        elif c.type == "work" and c.entity_id:
            c.state = under_way.get(c.entity_id)
        elif c.type == "check_in" and c.entity_id:
            c.state = went.get(c.entity_id, "expired")
            c.actions = c.actions if c.state is None else []
    return out


def _doings(tx: Tx, cards: Sequence[m.Card]) -> dict[UUID, Row]:
    if not cards:
        return {}
    rows = tx.all(
        """select id, status, result, url from actions
           where user_id = %(uid)s and id = any(%(ids)s)""",
        {"ids": [c.entity_id for c in cards]},
    )
    return {r["id"]: r for r in rows}


def _under_way(tx: Tx, works: list[UUID]) -> dict[UUID, CardState | None]:
    """Nothing to say about work that comes back and rests until then."""
    if not works:
        return {}
    rows = tx.all(
        """select w.id, w.status, r.status as run from workflows w
             left join lateral (select status from workflow_runs
               where workflow_id = w.id and user_id = %(uid)s
               order by started_at desc limit 1) r on true
           where w.user_id = %(uid)s and w.id = any(%(ids)s)""",
        {"ids": works},
    )
    out: dict[UUID, CardState | None] = {}
    for r in rows:
        last = WORK_STATES.get(r["run"] or "")
        if r["status"] == "cancelled":
            out[r["id"]] = "stopped"
        else:
            out[r["id"]] = last if last == "working" or r["status"] == "finished" else None
    return out


def _went(tx: Tx, blocks: list[UUID]) -> dict[UUID, CardState | None]:
    """What became of planned work. None: she still doesn't know."""
    if not blocks:
        return {}
    rows = tx.all(
        """select b.id, b.told, b.ends_at, b.status, t.status as task from time_blocks b
           join tasks t on t.id = b.task_id
           where b.user_id = %(uid)s and b.id = any(%(ids)s)""",
        {"ids": blocks},
    )
    out: dict[UUID, CardState | None] = {}
    for r in rows:
        if r["told"] and r["status"] in ("done", "missed"):
            out[r["id"]] = r["status"]
        elif r["task"] not in ("todo", "in_progress"):
            out[r["id"]] = "expired"
        else:
            out[r["id"]] = "moved" if r["ends_at"] > clock.now() else None
    return out


def _asks(card: m.Card) -> bool:
    return any(a.kind == "review" for a in card.actions)


def message_model(tx: Tx, row: Row) -> m.Message:
    return message_models(tx, [row])[0]


def _conversation(tx: Tx, body: m.ChatIn) -> UUID:
    if body.conversation_id:
        row = tx.one(
            "select id from conversations where id = %(id)s and user_id = %(uid)s",
            {"id": body.conversation_id},
        )
        if row is None:
            raise not_found("That conversation")
        return UUID(str(row["id"]))
    if body.answering:
        # Answered from Today or a notification: it belongs where she asked it.
        row = tx.one(
            """select m.conversation_id from questions q join messages m on m.id = q.message_id
               where q.id = %(id)s and q.user_id = %(uid)s""",
            {"id": body.answering},
        )
        if row is not None:
            return UUID(str(row["conversation_id"]))
    title = body.text if len(body.text) <= 60 else body.text[:59].rstrip() + "…"
    row = tx.one(
        """insert into conversations (user_id, title, agent)
           values (%(uid)s, %(title)s, %(agent)s) returning id""",
        {"title": redact(title)[0], "agent": body.agent},
    )
    assert row is not None
    return UUID(str(row["id"]))


def _limit(tx: Tx) -> None:
    count = tx.value(
        """select count(*) from messages where user_id = %(uid)s and role = 'user'
           and created_at > now() - interval '1 minute'"""
    )
    if count >= PER_MINUTE:
        raise ApiError("rate_limited", "That's a lot at once. Give me a minute to catch up.")


def _repeat(tx: Tx, user_id: UUID, client_id: UUID) -> m.ChatOut | None:
    """The same message sent twice gets the first answer, not a second turn."""
    row = tx.one(
        "select * from messages where user_id = %(uid)s and client_message_id = %(id)s",
        {"id": client_id},
    )
    if row is None:
        return None
    reply = tx.one(
        """select * from messages where user_id = %(uid)s and reply_to = %(id)s
           and status = 'complete' order by created_at desc limit 1""",
        {"id": row["id"]},
    )
    if reply is None and row["status"] in ("processing", "failed"):
        age = tx.value("select now() - %(at)s::timestamptz", {"at": row["created_at"]})
        if row["status"] == "failed" or age > STUCK:
            _mark(tx, row["id"], "queued")
            row["status"] = "queued"
            queue.enqueue(
                tx, "chat.retry", clock.now(), {"message_id": str(row["id"])}, f"chat:{row['id']}"
            )
    return m.ChatOut(
        conversation_id=row["conversation_id"],
        user_message=message_model(tx, row),
        reply=message_model(tx, reply) if reply else None,
        ai=status.of(world.profile(tx)["timezone"]),
    )


def _written(at: datetime | None, now: datetime) -> datetime:
    """A device's clock can be wrong, but a message is never from the future or from last month."""
    return min(now, max(at, now - LONGEST_WAIT)) if at else now


def send(user_id: UUID, body: m.ChatIn) -> m.ChatOut:
    text, _ = redact(body.text)
    with user_tx(user_id) as tx:
        # Serialises two copies of the same message, so only one of them starts a turn.
        tx.run(
            "select pg_advisory_xact_lock(hashtextextended(%(key)s, 0))",
            {"key": f"{user_id}:{body.client_message_id}"},
        )
        earlier = _repeat(tx, user_id, body.client_message_id)
        if earlier is not None:
            return earlier
        _limit(tx)
        attached = [files.one(tx, i)["id"] for i in dict.fromkeys(body.file_ids)]
        conversation_id = _conversation(tx, body)
        row = tx.one(
            """insert into messages (user_id, conversation_id, role, content, input_mode, status,
                 client_message_id, written_at, file_ids)
               values (%(uid)s, %(conv)s, 'user', %(text)s, %(mode)s, 'processing', %(client)s,
                 %(written)s, %(files)s)
               returning *""",
            {
                "conv": conversation_id,
                "text": text,
                "mode": body.input_mode,
                "client": body.client_message_id,
                "written": _written(body.written_at, clock.now()),
                "files": attached,
            },
        )
        assert row is not None
        _belongs_here(tx, attached, conversation_id)
        if body.answering:
            question = questions.one(tx, body.answering)
            questions.settle(tx, question["id"], "answered", clock.now(), text, row["id"])
        tx.run(
            "update conversations set updated_at = now() where id = %(id)s",
            {"id": conversation_id},
        )
    try:
        reply = answer(
            user_id, row, think_harder=body.think_harder, agent=body.agent, where=body.where
        )
    except gateway.AiUnavailable as exc:
        return _queue(user_id, row, exc.out_of_quota)
    except Exception:
        # Whatever broke, the message is saved. Mark it so a retry isn't mistaken for a repeat.
        with user_tx(user_id) as tx:
            _mark(tx, row["id"], "failed")
        raise
    with user_tx(user_id) as tx:
        return _out(tx, row, reply)


def _belongs_here(tx: Tx, attached: Sequence[UUID], conversation_id: UUID) -> None:
    tx.run(
        """update files set conversation_id = %(conv)s where user_id = %(uid)s
             and id = any(%(ids)s) and conversation_id is null""",
        {"conv": conversation_id, "ids": list(attached)},
    )


def _mark(tx: Tx, message_id: Any, status: str) -> None:
    tx.run(
        "update messages set status = %(s)s where id = %(id)s and user_id = %(uid)s",
        {"s": status, "id": message_id},
    )


def _out(tx: Tx, user_row: Row, reply: Row) -> m.ChatOut:
    fresh = tx.one("select * from messages where id = %(id)s", {"id": user_row["id"]})
    assert fresh is not None
    return m.ChatOut(
        conversation_id=user_row["conversation_id"],
        user_message=message_model(tx, fresh),
        reply=message_model(tx, reply),
        ai=status.of(world.profile(tx)["timezone"]),
        ui=reply.get("ui", []),
    )


def _queue(user_id: UUID, row: Row, out_of_quota: bool) -> m.ChatOut:
    """No model now. Keep the message, say so plainly, and answer when there is one."""
    now = clock.now()
    with user_tx(user_id) as tx:
        tz = world.profile(tx)["timezone"]
        reset = ledger.resets_at(now)
        when = next_try(now) if out_of_quota else now + timedelta(minutes=5)
        text = queued_reply(clock_text(reset, tz)) if out_of_quota else OFFLINE_REPLY
        _mark(tx, row["id"], "queued")
        queue.enqueue(tx, "chat.retry", when, {"message_id": str(row["id"])}, f"chat:{row['id']}")
        card = m.Card(
            type="notice",
            title="Saved for later",
            detail="Need it on your list right now?",
            actions=[m.CardAction(kind="quick_add", label="Add it myself")],
        )
        reply = _insert_reply(tx, row, text, [card.model_dump(mode="json")])
        out = _out(tx, row, reply)
        if out.ai.state == "ready":
            out.ai = m.AiStatus(state="unavailable", message="My thinking is out of reach for now.")
        return out


def _insert_reply(tx: Tx, row: Row, text: str, cards: list[dict[str, Any]]) -> Row:
    from psycopg.types.json import Jsonb

    reply = tx.one(
        """insert into messages (user_id, conversation_id, role, content, cards, reply_to,
             created_at)
           values (%(uid)s, %(conv)s, 'alita', %(text)s, %(cards)s, %(to)s, clock_timestamp())
           returning *""",
        {
            "conv": row["conversation_id"],
            "text": text,
            "cards": Jsonb(cards),
            "to": row["id"],
        },
    )
    assert reply is not None
    return reply


def _at_once(user_id: UUID, row: Row, now: datetime) -> Row | None:
    """A plain look or a plain order is answered by code, in a blink."""
    if row["written_at"] and now - row["written_at"] > context.HELD_UP:
        return None  # "in ten minutes" was said a while ago
    with user_tx(user_id) as tx:
        thread = tx.value(
            "select agent from conversations where id = %(id)s", {"id": row["conversation_id"]}
        )
        said = (
            None
            if thread
            else instant.reply(tx, row["conversation_id"], row["id"], row["content"], now)
        )
        if said is None:
            return None
        reply = _insert_reply(tx, row, "", [])
        cards = [c.model_dump(mode="json") for c in said.cards]
        apply_turn.save_cards(tx, reply["id"], said.text, cards, None, said.panels)
        _keep_in_mind(tx, row["conversation_id"], said, now)
        _mark(tx, row["id"], "complete")
        fresh = tx.one("select * from messages where id = %(id)s", {"id": reply["id"]})
        return fresh


def _keep_in_mind(tx: Tx, conversation_id: Any, said: instant.Answer, now: datetime) -> None:
    raw = tx.value("select state from conversations where id = %(id)s", {"id": conversation_id})
    touched = [
        (str(r.entity_type), str(r.entity_id), r.title)
        for panel in said.panels
        for r in panel.rows
        if r.entity_type and r.entity_id
    ]
    touched += [
        ("reminder", str(c.entity_id), c.title)
        for c in said.cards
        if c.type == "reminder" and c.entity_id
    ]
    state = conversation.advance(conversation.load(raw, now), now, None, touched)
    save_state(tx, conversation_id, state)


def _think(
    prompt_text: str, ctx: context.Context, harder: bool, hurry: Callable[[], bool]
) -> TurnResult | None:
    """One call, plus one repair if the JSON or a handle is wrong. None if it still is."""
    handles, seen = ctx.handles, ctx.media
    purpose: gateway.Purpose = "hard_decision" if harder else "chat"
    try:
        result = _sort_out(gateway.generate(purpose, prompt_text, TurnResult, media=seen), handles)
        problem = _unknown_handles(result, handles)
        if not problem:
            return result
        fallback: TurnResult | None = result
    except gateway.BadJson as exc:
        problem, fallback = exc.problem, None
    if hurry():
        return fallback
    log.info("turn needs repair: %s", re.sub(r"'[^']*'|input_value.*", "…", problem)[:200])
    try:
        again = gateway.generate(
            "chat", prompt.repair(prompt_text, problem), TurnResult, media=seen
        )
        return _sort_out(again, handles)
    except (gateway.BadJson, gateway.AiUnavailable):
        return fallback


def _sort_out(r: TurnResult, handles: context.Handles) -> TurnResult:
    """Said in the wrong list, but clear enough. Asking again would cost a call and seconds."""
    planned = [x for x in r.events_update if handles.find(x.id, "block")]
    r.events_update = [x for x in r.events_update if x not in planned]
    r.moves += [PlanMove(id=x.id, to=x.start, reason=x.reason) for x in planned]
    reported = [x for x in r.check_ins if handles.find(x.id, "task")]
    r.check_ins = [x for x in r.check_ins if x not in reported]
    known = {x.id for x in r.tasks_update}
    r.tasks_update += [_as_update(x) for x in reported if x.how != "missed" and x.id not in known]
    return r


def _as_update(x: CheckIn) -> TaskUpdate:
    status: Literal["done", "in_progress"] | None = "done" if x.how == "finished" else None
    if status is None and not x.minutes:
        status = "in_progress"
    return TaskUpdate(
        id=x.id,
        status=status,
        actual_minutes=x.minutes,
        user_confirmed=True,
        reason="You told me how it went",
    )


def _unknown_handles(r: TurnResult, handles: context.Handles) -> str:
    """Names the handles that don't exist, so the model can fix them."""
    refs = {x.ref for x in r.tasks_create} | {x.ref for x in r.events_create}
    used = [(x.id, "task") for x in r.tasks_update if x.id not in refs]
    used += [(x.id, "event") for x in r.events_update]
    used += [(x.id, "commitment") for x in r.commitments_update]
    used += [(x.replaces, "memory") for x in r.memories if x.replaces]
    used += [(x.id, "block") for x in r.check_ins]
    used += [(x.id, "block") for x in r.moves if not handles.find(x.id, "task")]
    bad = [f"{h} is not a {kind} in CONTEXT" for h, kind in used if not handles.find(h, kind)]
    return "; ".join(bad)


def answer(
    user_id: UUID,
    row: Row,
    *,
    think_harder: bool = False,
    agent: str | None = None,
    where: m.Where | None = None,
) -> Row:
    """One turn, with what it cost added to the conversation, also when it broke halfway."""
    with gateway.metered() as used:
        try:
            return _turn(user_id, row, think_harder, agent, where)
        finally:
            if used.calls:
                with user_tx(user_id) as tx:
                    tx.run(
                        """update conversations set ai_calls = ai_calls + %(calls)s,
                             tokens_in = tokens_in + %(in)s, tokens_out = tokens_out + %(out)s
                           where id = %(id)s and user_id = %(uid)s""",
                        {
                            "id": row["conversation_id"],
                            "calls": used.calls,
                            "in": used.tokens_in,
                            "out": used.tokens_out,
                        },
                    )


def _turn(
    user_id: UUID, row: Row, think_harder: bool, agent: str | None, where: m.Where | None
) -> Row:
    """Runs a turn for a saved user message. No transaction is open while the model thinks."""
    now = clock.now()
    text = row["content"]
    progress.tell("heard")
    if not agent and not think_harder and not row["file_ids"]:
        ready = _yes_or_no(user_id, row) or _at_once(user_id, row, now)
        if ready is not None:
            return ready
    vector = gateway.embed_query(text)
    talking = where is not None and where.voice_mode in ("quick", "live")
    path = routing.route(text, think_harder, talking)
    with user_tx(user_id) as tx:
        profile = world.profile(tx)
        enabled = runs.enabled_agents(tx)
        thread = tx.one(
            "select agent from conversations where id = %(id)s", {"id": row["conversation_id"]}
        )
        here = where.device_id if where else None
        around = devices.around(tx, here)
        tools = turn_tools.on(doing.allowed(tx, devices.able(around, here)), enabled)
        chosen = doing.grants(tx)
        ctx = context.build(
            tx,
            conversation_id=row["conversation_id"],
            message_id=row["id"],
            message=text,
            input_mode=row["input_mode"],
            vector=vector,
            now=now,
            written_at=row["written_at"],
            wide=path.wide or (where is not None and where.voice_mode == "dump"),
            where=where,
            file_ids=row["file_ids"],
            tools="\n\n".join(filter(None, [doing.menu(tools), devices.words(around, here)])),
        )
    first = agent or (thread["agent"] if thread else None)
    parts = prompt.fragments(enabled, first)
    name = profile["display_name"]
    views: list[team.View] = []
    seen: list[doing.Seen] = []

    started = time.monotonic()

    def hurry() -> bool:
        return time.monotonic() - started > SECOND_THOUGHTS

    def think(harder: bool) -> TurnResult | None:
        """One pass by ALITA herself, with what her team said and her tools found so far."""
        progress.tell("thinking")
        so_far = [team.words(views)] if views else []
        so_far += [doing.found(seen)] if seen else []
        text = ctx.heard("\n\n".join(so_far)) if so_far else ctx.text
        return _think(prompt.chat(name, parts, text), ctx, harder, hurry)

    def gather() -> None:
        who = team.pick(row["content"], enabled, first)
        progress.tell("asking", ", ".join(apply_turn.AGENT_NAMES[a] for a in who))
        views.extend(
            team.consult(
                user_id,
                ctx.text,
                who,
                display_name=name,
                extra=enabled,
                plain=ctx.plain,
                message_id=row["id"],
            )
        )

    def look(first: TurnResult) -> TurnResult:
        """Once per message. What she wants done is only taken from her answer afterwards."""
        wishes, trouble = turn_tools.lookups(first.use, tools, chosen, ctx.handles.find)
        if not wishes:
            if trouble:
                first.reply = f"{first.reply} {trouble[0]}".strip()
            return first
        links = {"conversation_id": row["conversation_id"]}
        seen.extend(doing.look(user_id, wishes, links, partial(devices.ask, here=here)))
        with suppress(gateway.AiUnavailable):
            again = think(False)
            if again is not None:
                again.use = [u for u in again.use if not _reads(u.tool)]
                return again
        lost = "I looked it up, but couldn't sum it up just now. Ask me again in a moment."
        return TurnResult(topic=first.topic, intent="question", reply=lost)

    def _reads(name: str) -> bool:
        tool = tools.get(name.strip())
        return tool is None or (tool.risk == "read" and doing.verdict(tool, chosen) == "auto")

    can_ask = team.available()
    if can_ask and path.team:
        gather()
    result = think(think_harder)
    if result is not None and result.needs_team and can_ask and not (views or talking or hurry()):
        gather()
        if views:
            with suppress(gateway.AiUnavailable):  # her first answer still stands
                result = think(think_harder) or result
    if result is not None and result.use and not hurry():
        result = look(result)
    with user_tx(user_id) as tx:
        if result is None:
            _mark(tx, row["id"], "complete")
            return _insert_reply(tx, row, CONFUSED, [])
        reply_row = _insert_reply(tx, row, "", [])
        turn = apply_turn.Turn(
            tx=tx,
            ctx=ctx,
            message=text,
            message_id=row["id"],
            reply_id=reply_row["id"],
            now=now,
            enabled=enabled,
            autonomy=profile["autonomy"],
            conversation_id=row["conversation_id"],
            tools=tools,
            device=here,
            swayed=bool(row["file_ids"]) or any(s.out and s.out.foreign for s in seen),
        )
        progress.tell("doing")
        done = apply_turn.apply(turn, result)
        remember(turn, result.topic, result.reply, row["conversation_id"])
        if views:
            done.cards.append(team.card(views).model_dump(mode="json"))
        apply_turn.save_cards(tx, reply_row["id"], done.reply, done.cards, done.speech, done.panels)
        _mark(tx, row["id"], "complete")
        _maybe_summarise(tx, row["conversation_id"])
        fresh = tx.one("select * from messages where id = %(id)s", {"id": reply_row["id"]})
        assert fresh is not None
    for action_id in turn.actions:
        doing.run(user_id, action_id)
    return {**fresh, "ui": done.ui}


def _yes_or_no(user_id: UUID, row: Row) -> Row | None:
    """ "Yes, do it" right after a question of hers, when there is only one it can mean."""
    answer = quick.consent(row["content"])
    if answer is None:
        return None
    with user_tx(user_id) as tx:
        asked = tx.all(
            """select * from approvals where user_id = %(uid)s and status = 'pending'
                 and expires_at > %(now)s and message_id = (
                   select id from messages where user_id = %(uid)s and role = 'alita'
                     and conversation_id = %(conv)s and status = 'complete'
                   order by created_at desc limit 1)
                 and not exists (select 1 from questions q where q.user_id = %(uid)s
                   and q.message_id = approvals.message_id and q.status = 'open')""",
            {"conv": row["conversation_id"], "now": clock.now()},
        )
        tools = doing.tools(tx, NAMES)
    if len(asked) != 1:
        return None
    one = asked[0]
    ui: list[m.UiAction] = []
    tool = tools.get(one["payload"].get("tool", ""))
    if (
        answer == "yes"
        and tool is not None
        and (tool.risk == "send" or tool.outside or (tool.device and tool.risk == "act"))
    ):
        # A voice in the room or a word misheard must not send anything.
        said = "That one I only do after you've looked at it and tapped it yourself."
        ui = [m.UiAction(type="navigate", screen="approvals")]
    elif answer == "yes":
        progress.tell("doing")
        said = approvals.say_yes(user_id, one["id"]).message
    else:
        with user_tx(user_id) as tx:
            approvals.reject(tx, one["id"])
        said = "All right, I've left it."
    with user_tx(user_id) as tx:
        reply = _insert_reply(tx, row, said, [])
        _mark(tx, row["id"], "complete")
    return {**reply, "ui": ui}


def _maybe_summarise(tx: Tx, conversation_id: Any) -> None:
    count = tx.value(
        """select count(*) from messages m join conversations c on c.id = m.conversation_id
           where c.id = %(id)s and m.user_id = %(uid)s
             and (c.summarized_until is null or m.created_at > c.summarized_until)""",
        {"id": conversation_id},
    )
    if count > SUMMARISE_AFTER:
        queue.enqueue(
            tx,
            "conversation.summarize",
            clock.now(),
            {"conversation_id": str(conversation_id)},
            f"summarize:{conversation_id}",
        )
