"""After planned work: ask how it went, and change the plan to match the answer."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta
from uuid import UUID

from .. import models as m
from ..db import Row, Tx
from ..engine import curiosity, reminders
from ..engine.dates import at, clock_text, minutes_text, user_day, when_text
from ..engine.effort import goes_on, remaining
from ..engine.reminders import Reminder, sittings
from ..engine.types import Block, Prefs, World
from ..errors import ApiError
from . import entities, insights, planner, questions, queue, recovery, replan, tasks, voice, world
from .entities import USER, By

# Unanswered questions: this many in a day, or in three days, and she waits to be told instead.
IGNORED = 3
IGNORED_LATELY = 6
OFF_COURSE = 2
ANSWERS: tuple[tuple[m.HowItWent, str], ...] = (
    ("finished", "Finished it"),
    ("progress", "Made progress"),
    ("missed", "Didn't get to it"),
)


# ---------------------------------------------------------------- when to speak
def asking(tx: Tx, now: datetime) -> bool:
    ignored = tx.one(
        """select count(*) as lately,
             count(*) filter (where n.sent_at > %(day)s) as today
           from notifications n
           join time_blocks b on b.id::text = n.data->>'block_id' and b.user_id = n.user_id
           where n.user_id = %(uid)s and n.data->>'kind' = 'check_in' and n.status = 'sent'
             and n.sent_at > %(since)s and b.ends_at <= %(now)s
             and b.status in ('planned','missed') and not b.told""",
        {"since": now - timedelta(days=3), "day": now - timedelta(days=1), "now": now},
    )
    return bool(ignored and ignored["today"] < IGNORED and ignored["lately"] < IGNORED_LATELY)


def upcoming(tx: Tx, w: World, now: datetime, horizon: timedelta) -> list[Reminder]:
    """What she will say on her own in this stretch, the way this user wants it."""
    style = world.profile(tx)["follow_up"]
    return reminders.of_plan(w, now, horizon, style, asking(tx, now))


def over(w: World, now: datetime) -> list[Block]:
    """Work whose time has passed without a word. The last block stands for its whole sitting."""
    work = [
        b
        for b in w.blocks
        if b.status == "planned"
        and b.task_id
        and (task := w.task(b.task_id)) is not None
        and task.is_open
    ]
    return [s[-1] for s in sittings(work) if s[-1].ends_at <= now]


# ---------------------------------------------------------------- asking
def card(b: Block, prefs: Prefs) -> m.Card:
    return m.Card(
        type="check_in",
        title=b.title,
        detail=f"{clock_text(b.starts_at, prefs.tz)} to {clock_text(b.ends_at, prefs.tz)}",
        entity_id=UUID(b.id),
        actions=[m.CardAction(kind=how, label=label, target=b.id) for how, label in ANSWERS],
    )


def ask(tx: Tx, now: datetime, r: Reminder) -> Row | None:
    """The question goes out as a notification and stays in the conversation."""
    if r.entity_id is None:
        return None
    sent = insights.remind(tx, now, r)
    if sent is None:
        return None
    block = world.block_of(entities.get(tx, "block", r.entity_id))
    text = f"{r.title} {r.body}" if r.body.startswith("Next") else r.title
    message = voice.say(tx, text, [card(block, world.load_prefs(tx))])
    return insights.reroute(tx, sent["id"], f"/chat?conversation={message['conversation_id']}")


def waiting(w: World, now: datetime) -> list[m.CheckIn]:
    return [
        m.CheckIn(
            block_id=UUID(b.id),
            task_id=UUID(str(b.task_id)),
            title=b.title,
            starts_at=b.starts_at,
            ends_at=b.ends_at,
        )
        for b in reversed(over(w, now))
    ]


# ---------------------------------------------------------------- the answer
def settle(tx: Tx, block_id: UUID | str, how: m.HowItWent, now: datetime, by: By = USER) -> Row:
    """Writes down what happened. Returns the task it was about."""
    row = entities.get(tx, "block", block_id)
    if row["task_id"] is None:
        raise ApiError("invalid", "That wasn't planned work.")
    if row["status"] != "planned" and row["told"]:
        raise ApiError("conflict", "You've already told me how that one went.")
    if row["starts_at"] > now:
        raise ApiError("conflict", "That hasn't started yet.")
    if how == "finished":
        if row["status"] == "missed":  # the silence was wrong about it
            planner.settle_blocks(tx, [row], "done", by)
        return tasks.complete(tx, row["task_id"], now, by=by)[0]
    sitting = _sitting(tx, row)
    if how == "progress" and row["ends_at"] > now:
        # Stopped early: only the time that was really spent counts.
        entities.write(tx, "block", row["id"], {"ends_at": max(now, _shortest(row))})
    planner.settle_blocks(tx, sitting, "done" if how == "progress" else "missed", by)
    if how == "missed":
        _off_course(tx, now)
    return entities.get(tx, "task", row["task_id"])


def worked(tx: Tx, task_id: UUID | str, minutes: int, now: datetime, by: By = USER) -> UUID | None:
    """They worked on it, whenever that was planned. It uses up the time that was meant for it."""
    task = entities.get(tx, "task", task_id)
    span = {"starts_at": now - timedelta(minutes=minutes), "ends_at": now}
    told = {**span, "status": "done", "told": True}
    begun = tx.all(
        """select * from time_blocks where user_id = %(uid)s and task_id = %(task)s
             and status = 'planned' and starts_at <= %(now)s and starts_at > %(since)s
           order by starts_at desc, id""",
        {"task": task["id"], "now": now, "since": now - timedelta(hours=12)},
    )
    summary = f"{minutes_text(minutes)} of “{task['title']}” done"
    if task["status"] == "todo":
        entities.write(tx, "task", task["id"], {"status": "in_progress"})
    if not begun:
        values = {**told, "task_id": task["id"], "title": task["title"], "created_by": "planning"}
        return entities.create(tx, "block", values, by, summary)[1]
    for extra in begun[1:]:
        entities.delete(tx, "block", extra["id"], by)
    return entities.update(tx, "block", begun[0]["id"], told, by, summary)[1]


def _off_course(tx: Tx, now: datetime) -> None:
    """One thing that didn't happen is normal. Several on one day mean the plan was wrong."""
    prefs = world.load_prefs(tx)
    start = at(user_day(now, prefs), prefs.sleep_end, prefs.tz)
    missed = tx.value(
        """select count(distinct task_id) from time_blocks where user_id = %(uid)s
           and status = 'missed' and told and starts_at >= %(start)s""",
        {"start": start},
    )
    if missed >= OFF_COURSE:
        queue.think_again(tx, f"Today isn't going to plan: {missed} things didn't happen.")


def _shortest(row: Row) -> datetime:
    start: datetime = row["starts_at"]
    return start + timedelta(minutes=5)


def _sitting(tx: Tx, row: Row) -> list[Row]:
    """This block and the ones just before it: one question, so one answer for all of them."""
    rows = tx.all(
        """select * from time_blocks where user_id = %(uid)s and task_id = %(task)s
             and (id = %(id)s or status = 'planned') and starts_at <= %(until)s
             and starts_at > %(since)s order by starts_at, id""",
        {
            "task": row["task_id"],
            "id": row["id"],
            "until": row["starts_at"],
            "since": row["starts_at"] - timedelta(days=1),
        },
    )
    mine = next(s for s in sittings(map(world.block_of, rows)) if str(row["id"]) in _ids(s))
    return [r for r in rows if str(r["id"]) in _ids(mine)]


def _ids(sitting: list[Block]) -> set[str]:
    return {b.id for b in sitting}


@dataclass
class Next:
    text: str
    cards: list[m.Card] = field(default_factory=list)


def answer(tx: Tx, block_id: UUID, how: m.HowItWent, now: datetime) -> Row:
    """One tap. The plan changes to fit, and she says what that means."""
    task = settle(tx, block_id, how, now)
    if how == "finished":
        out = _finished(tx, task, now)
    elif how == "progress":
        out = _more_to_do(tx, task, now)
    else:
        out = _another_time(tx, task, now)
    return voice.say(tx, out.text, out.cards)


def _finished(tx: Tx, task: Row, now: datetime) -> Next:
    w = world.load(tx, now)
    text = f"“{task['title']}” is done, nice."
    promise = tx.one(
        """select c.*, coalesce(p.name, c.counterparty) as who from commitments c
           left join people p on p.id = c.person_id
           where c.user_id = %(uid)s and c.task_id = %(id)s and c.direction = 'i_owe'
             and c.status in ('open','renegotiating') limit 1""",
        {"id": task["id"]},
    )
    cards = []
    if promise is not None:
        who = promise["who"] or "someone"
        text += f" You promised it to {who}. Do they have it yet?"
        cards.append(
            m.Card(
                type="commitment",
                title=promise["title"],
                detail=f"Promised to {who}",
                entity_id=promise["id"],
                actions=[
                    m.CardAction(kind="fulfil", label="They have it", target=str(promise["id"]))
                ],
            )
        )
        return Next(text, cards)
    today = user_day(now, w.prefs)
    ahead = [
        b
        for b in w.blocks
        if b.status == "planned" and b.starts_at >= now and user_day(b.starts_at, w.prefs) == today
    ]
    if ahead:
        nxt = min(ahead, key=lambda b: b.starts_at)
        text += f" Next is {nxt.title} at {clock_text(nxt.starts_at, w.prefs.tz)}."
    elif not any(e.starts_at >= now and user_day(e.starts_at, w.prefs) == today for e in w.events):
        text += " That was the last thing planned for today, so the rest of it is yours."
    return Next(text)


def _more_to_do(tx: Tx, task: Row, now: datetime) -> Next:
    w = world.load(tx, now)
    t = w.task(str(task["id"]))
    if t is None:
        return Next("Good, that counts.")
    left = remaining(t, w.prefs)
    ahead = sorted(
        (b for b in w.blocks if b.task_id == t.id and b.status == "planned" and b.starts_at >= now),
        key=lambda b: b.starts_at,
    )
    if goes_on(t) and ahead:
        return Next(f"Good, that counts. Next is {when_text(ahead[0].starts_at, now, w.prefs)}.")
    text = "Good, that counts" + ("" if goes_on(t) else f". About {minutes_text(left)} to go")
    if sum(b.interval.minutes for b in ahead) >= left:
        return Next(f"{text}, and it's planned {when_text(ahead[0].starts_at, now, w.prefs)}.")
    again = _find_time(tx, task, now, "There was more to do than fitted in")
    return Next(f"{text}. {again.text}", again.cards)


def _another_time(tx: Tx, task: Row, now: datetime) -> Next:
    """Missing it once needs a new time. Missing it again needs a reason."""
    again = _find_time(tx, task, now, "You didn't get to it")
    w = world.load(tx, now)
    why = next(
        (
            g
            for g in curiosity.gaps(questions.known(tx, w), now)
            if g.topic == f"missed:{task['id']}"
        ),
        None,
    )
    if why is None:
        return Next(f"No problem, that happens. {again.text}", again.cards)
    row = questions.ask(tx, why, now)
    return Next(f"All right. {again.text}", [*again.cards, questions.card(row)])


def _find_time(tx: Tx, task: Row, now: datetime, reason: str) -> Next:
    found = recovery.for_task(tx, task["id"], now)
    text, cards = found.message, []
    if found.proposal is not None and found.action == "slot":
        text, planned = replan.carry_out(tx, found.proposal, By("planning", reason), now)
        cards = [planned] if planned else []
        text = found.message if planned is None or planned.undo_activity_id is None else text
    if found.approval_id is not None:
        cards.append(replan.review_card(tx, found.approval_id))
    return Next(text, cards)
