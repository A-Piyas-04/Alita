"""What ALITA has asked, what came back, and what she'd like to know next."""

from __future__ import annotations

import re
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..db import Row, Tx
from ..engine import curiosity
from ..engine.curiosity import Gap, Known, Role, Slipped
from ..engine.dates import in_daily_window
from ..engine.types import World
from ..errors import ApiError, not_found
from . import insights, voice, world

SAME = 0.6
HELLO = (
    "Hi{name}, I'm ALITA. I'd rather get to know you than guess, so I'll ask things as we go. "
    "Answer in your own words, as much or as little as you like, and I'll build your week around "
    "your real life."
)


# ---------------------------------------------------------------- what is unknown
def known(tx: Tx, w: World) -> Known:
    roles = tx.all(
        """select r.id, r.title, a.kind from responsibilities r
           left join life_areas a on a.id = r.area_id
           where r.user_id = %(uid)s and r.status = 'active' order by r.created_at, r.title, r.id"""
    )
    counts = tx.one(
        """select
          (select count(*) from goals where user_id = %(uid)s and status = 'active') as goals,
          (select count(*) from people where user_id = %(uid)s and archived_at is null) as people,
          (select count(*) from habits where user_id = %(uid)s and active) as habits,
          (select coalesce(onboarded_at, created_at) from profiles where user_id = %(uid)s)
            as since"""
    )
    assert counts is not None
    slipped = tx.all(
        """select t.id, t.title, count(*)::int as times from time_blocks b
           join tasks t on t.id = b.task_id
           where b.user_id = %(uid)s and b.status = 'missed' and b.told
             and t.status in ('todo','in_progress')
           group by t.id, t.title having count(*) >= 2 order by t.id"""
    )
    return Known(
        world=w,
        since=counts["since"],
        roles=tuple(Role(str(r["id"]), r["title"], r["kind"]) for r in roles),
        goals=counts["goals"],
        people=counts["people"],
        habits=counts["habits"],
        slipped=tuple(Slipped(str(r["id"]), r["title"], r["times"]) for r in slipped),
    )


def settled(tx: Tx) -> dict[str, tuple[str, datetime]]:
    rows = tx.all(
        """select distinct on (topic) topic, status, coalesce(settled_at, asked_at) as at
           from questions where user_id = %(uid)s order by topic, asked_at desc"""
    )
    return {r["topic"]: (r["status"], r["at"]) for r in rows}


def worth_asking(tx: Tx, w: World, now: datetime) -> tuple[list[Gap], curiosity.Familiarity]:
    """The unknowns that weren't settled lately, and how well she knows this person."""
    found = curiosity.gaps(known(tx, w), now)
    left = curiosity.fresh(found, settled(tx), now)
    # Hours that wait for their OK are a question already.
    proposed = tx.all(
        """select payload->'values'->>'responsibility_id' as role from approvals
           where user_id = %(uid)s and status = 'pending' and action_type = 'week.change'"""
    )
    waiting = {f"hours:{r['role']}" for r in proposed}
    left = [g for g in left if g.topic not in waiting]
    return left, curiosity.familiarity(left)


# ---------------------------------------------------------------- asking
def _words(text: str) -> set[str]:
    return set(re.findall(r"\w{3,}", text.lower()))


def alike(a: str, b: str, share: float = SAME) -> bool:
    x, y = _words(a), _words(b)
    return bool(x and y) and len(x & y) / min(len(x), len(y)) >= share


def open_rows(tx: Tx) -> list[Row]:
    return tx.all(
        """select * from questions where user_id = %(uid)s and status = 'open'
           order by asked_at desc limit 12"""
    )


def asked_before(tx: Tx, question: str, now: datetime) -> bool:
    """The model words things its own way, so the same question is recognised by its words."""
    rows = tx.all(
        """select question from questions where user_id = %(uid)s and status <> 'open'
           and settled_at > %(since)s order by settled_at desc limit 60""",
        {"since": now - curiosity.RESTS["skipped"]},
    )
    return any(alike(question, r["question"]) for r in rows)


def just_asked(tx: Tx, topic: str, question: str, now: datetime) -> bool:
    """Still waiting for an answer to this. Asking again right away is nagging."""
    return any(
        now - r["asked_at"] < curiosity.WAITS_FOR_ANSWER
        and (r["topic"] == topic or alike(question, r["question"]))
        for r in open_rows(tx)
    )


def ask(tx: Tx, gap: Gap, now: datetime, message_id: UUID | str | None = None) -> Row:
    """Writes the question down. One that is already open is asked again, not twice."""
    row = tx.one(
        """insert into questions (user_id, topic, agent, question, why, options, entity_type,
             entity_id, message_id, asked_at)
           values (%(uid)s, %(topic)s, %(agent)s, %(question)s, %(why)s, %(options)s, %(etype)s,
             %(eid)s, %(message)s, %(now)s)
           on conflict (user_id, topic) where status = 'open' do update set
             question = excluded.question, why = excluded.why, options = excluded.options,
             message_id = excluded.message_id, asked_at = excluded.asked_at
           returning *""",
        {
            "topic": gap.topic,
            "agent": gap.agent,
            "question": gap.question[:400],
            "why": gap.why or None,
            "options": Jsonb([o[:60] for o in gap.options[:5]]),
            "etype": gap.entity_type,
            "eid": gap.entity_id,
            "message": message_id,
            "now": now,
        },
    )
    assert row is not None
    return row


def card(row: Row) -> m.Card:
    target = str(row["id"])
    return m.Card(
        type="question",
        title=row["question"],
        detail=row["why"],
        entity_id=row["id"],
        actions=[
            *(m.CardAction(kind="answer", label=o, target=target) for o in row["options"]),
            m.CardAction(kind="skip", label="Skip", target=target),
        ],
    )


def attach(tx: Tx, rows: Sequence[Row], message_id: Any) -> None:
    tx.run(
        "update questions set message_id = %(m)s where user_id = %(uid)s and id = any(%(ids)s)",
        {"m": message_id, "ids": [r["id"] for r in rows]},
    )


def hello(tx: Tx, now: datetime) -> Row | None:
    """The first thing she ever says: who she is, and the one question everything hangs on."""
    w = world.load(tx, now)
    left, _ = worth_asking(tx, w, now)
    if not left or tx.one("select 1 from questions where user_id = %(uid)s limit 1"):
        return None
    name = world.profile(tx)["display_name"]
    row = ask(tx, left[0], now)
    message = voice.say(tx, HELLO.format(name=f" {name}" if name else ""), [card(row)])
    attach(tx, [row], message["id"])
    return row


def ask_unprompted(tx: Tx, w: World, now: datetime) -> Row | None:
    """At most one question, and only at a moment when someone might want to answer it."""
    profile = world.profile(tx)
    quiet = in_daily_window(now, profile["quiet_start"], profile["quiet_end"], w.prefs.tz)
    paused = profile["proactive_paused_until"]
    if profile["onboarded_at"] is None or quiet or (paused and now < paused):
        return None
    left, how_well = worth_asking(tx, w, now)
    history = tx.one(
        """select max(asked_at) as last, count(*) filter (where status = 'open')::int as waiting
           from questions where user_id = %(uid)s"""
    )
    assert history is not None
    waiting = {r["topic"] for r in open_rows(tx)}
    left = [g for g in left if g.topic not in waiting]
    if not left or not curiosity.may_ask(w, how_well, now, history["last"], history["waiting"]):
        return None
    if not insights.may_notify(tx, "question", left[0].agent, now):
        return None
    row = ask(tx, left[0], now)
    message = voice.say(tx, "Something I'd like to know:", [card(row)])
    attach(tx, [row], message["id"])
    insights.notify_question(tx, now, row, message["conversation_id"])
    return row


# ---------------------------------------------------------------- answers
def one(tx: Tx, question_id: UUID | str) -> Row:
    row = tx.one(
        "select * from questions where id = %(id)s and user_id = %(uid)s", {"id": question_id}
    )
    if row is None:
        raise not_found("That question")
    return row


def settle(
    tx: Tx,
    question_id: UUID | str,
    status: str,
    now: datetime,
    answer: str | None = None,
    message_id: UUID | str | None = None,
) -> None:
    tx.run(
        """update questions set status = %(status)s, answer = %(answer)s, settled_at = %(now)s,
             answer_message_id = coalesce(%(message)s, answer_message_id)
           where id = %(id)s and user_id = %(uid)s and status = 'open'""",
        {
            "id": question_id,
            "status": status,
            "answer": answer[:1000] if answer else None,
            "message": message_id,
            "now": now,
        },
    )


def skip(tx: Tx, question_id: UUID, now: datetime) -> None:
    if one(tx, question_id)["status"] == "answered":
        raise ApiError("conflict", "You've already answered that one.")
    settle(tx, question_id, "skipped", now)


def close_known(tx: Tx, now: datetime) -> None:
    """What has become clear some other way doesn't need asking any more."""
    waiting = open_rows(tx)
    if not waiting:
        return
    still = {g.topic for g in curiosity.gaps(known(tx, world.load(tx, now)), now)}
    kinds = {t.split(":")[0] for t in still} | CLOSES_ITSELF
    for r in waiting:
        if r["topic"].split(":")[0] in kinds and r["topic"] not in still:
            settle(tx, r["id"], "answered", now)


CLOSES_ITSELF = {
    *("roles", "hours", "more_roles", "open_time", "free_time", "energy", "goals", "habits"),
    *("people", "sleep", "missed", "task_role", "task_time", "task_due"),
}


def model(row: Row) -> m.Question:
    return m.Question(**row)


def listing(tx: Tx, now: datetime, limit: int = 3) -> list[m.Question]:
    rows = [r for r in open_rows(tx) if now - r["asked_at"] < timedelta(days=14)]
    return [model(r) for r in rows[:limit]]
