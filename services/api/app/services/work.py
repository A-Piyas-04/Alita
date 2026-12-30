"""Work she does by herself: what it is, when it happens, and changing one's mind about it.

How one run of it goes is in `work_run.py`.
"""

from __future__ import annotations

import hashlib
import secrets
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..ai.redact import redact
from ..db import Row, Tx
from ..engine import cadence
from ..engine.dates import when_text
from ..engine.types import Prefs
from ..errors import ApiError, not_found
from . import audit, clock, queue, skills, world
from .entities import USER, By

MOST_ACTIVE = 10
AT_ONCE = 3  # runs under way at the same time
EVENTS_A_DAY = 6  # runs of one piece of work because something happened
ALIVE = ("planning", "running", "waiting", "checking")
LEASE = timedelta(minutes=4)
BUSY = timedelta(minutes=5)
EVENT_WORDS = {
    "calendar": "whenever your calendar changes",
    "file": "whenever you add a file",
    "task_done": "whenever you finish a task",
    "task_missed": "whenever planned work didn't happen",
    "hook": "whenever another app calls",
}


# ---------------------------------------------------------------- finding
def one(tx: Tx, work_id: UUID | str, lock: bool = False) -> Row:
    row = tx.one(
        "select * from workflows where id = %(id)s and user_id = %(uid)s"
        + (" for update" if lock else ""),
        {"id": work_id},
    )
    if row is None:
        raise not_found("That work")
    return row


def listing(tx: Tx, limit: int = 60) -> list[Row]:
    """What goes on or comes back first, then what is over."""
    return tx.all(
        """select * from workflows where user_id = %(uid)s
           order by status in ('active', 'paused') desc, updated_at desc limit %(limit)s""",
        {"limit": limit},
    )


def runs_of(tx: Tx, ids: Sequence[UUID], each: int = 1) -> dict[UUID, list[Row]]:
    rows = tx.all(
        """select * from (select r.*, row_number() over (
               partition by workflow_id order by started_at desc) as place
             from workflow_runs r where user_id = %(uid)s and workflow_id = any(%(ids)s)) x
           where place <= %(each)s order by started_at desc""",
        {"ids": list(ids), "each": each},
    )
    out: dict[UUID, list[Row]] = {}
    for r in rows:
        out.setdefault(r["workflow_id"], []).append(r)
    return out


def steps_of(tx: Tx, runs: Sequence[UUID]) -> dict[UUID, list[Row]]:
    rows = tx.all(
        """select * from workflow_steps where user_id = %(uid)s and run_id = any(%(ids)s)
           order by run_id, n""",
        {"ids": list(runs)},
    )
    out: dict[UUID, list[Row]] = {}
    for r in rows:
        out.setdefault(r["run_id"], []).append(r)
    return out


def when(row: Row, prefs: Prefs) -> str:
    """'every Monday at 8 AM', 'whenever you add a file', 'once'."""
    if row["repeats"] == "schedule":
        return cadence.words(cadence.read(row["cadence"]), prefs.tz)
    if row["repeats"] == "event":
        return EVENT_WORDS[row["event"]]
    if row["next_run_at"] and row["status"] == "active":
        return f"once, {when_text(row['next_run_at'], clock.now(), prefs)}"
    return "once"


def model(row: Row, prefs: Prefs, runs: Sequence[Row], steps: Mapping[UUID, list[Row]]) -> m.Work:
    return m.Work(
        **{k: row[k] for k in m.Work.model_fields if k in row},
        when=when(row, prefs),
        has_hook=row["hook_hash"] is not None,
        recent=[
            m.WorkRun(
                **{k: r[k] for k in m.WorkRun.model_fields if k in r},
                steps=[
                    m.WorkStep(**{k: s[k] for k in m.WorkStep.model_fields if k in s})
                    for s in steps.get(r["id"], [])
                ],
            )
            for r in runs
        ],
    )


def models(tx: Tx, rows: Sequence[Row], each: int = 1) -> list[m.Work]:
    prefs = world.load_prefs(tx)
    runs = runs_of(tx, [r["id"] for r in rows], each)
    steps = steps_of(tx, [r["id"] for some in runs.values() for r in some])
    return [model(r, prefs, runs.get(r["id"], []), steps) for r in rows]


# ---------------------------------------------------------------- making and changing
def _cadence(values: Mapping[str, Any]) -> cadence.Cadence:
    hour, minute = map(int, str(values.get("at") or "08:00").split(":")[:2])
    return cadence.read(
        {
            "every": values["every"],
            "at": f"{hour:02d}:{minute:02d}",
            "days": values.get("days") or [],
            "month_day": values.get("month_day") or 1,
        }
    )


def create(
    tx: Tx,
    values: Mapping[str, Any],
    by: By = USER,
    *,
    conversation_id: UUID | None = None,
    message_id: UUID | None = None,
) -> Row:
    """`every` makes it come back, `event` makes it wait for something. Otherwise it is once."""
    now = clock.now()
    active = tx.value(
        """select count(*) from workflows where user_id = %(uid)s
             and status in ('active', 'paused')"""
    )
    if active >= MOST_ACTIVE:
        raise ApiError(
            "conflict", f"I'm already on {MOST_ACTIVE} things. Which one can I let go of?"
        )
    skill = skills.ready(tx).get(values.get("skill") or "")
    repeats = "schedule" if values.get("every") else "event" if values.get("event") else "once"
    rhythm = _cadence(values) if repeats == "schedule" else None
    first = values.get("first_at")
    tz = world.profile(tx)["timezone"]
    if rhythm:
        start = max(first or now, now)
        first = cadence.next_run(rhythm, start - timedelta(seconds=1), tz)
    elif repeats == "once":
        first = max(first or now, now)
    ends = values.get("expires_at")
    if ends and ends <= (first or now):
        raise ApiError("invalid", "It would be over before it starts.")
    row = tx.one(
        """insert into workflows (user_id, title, goal, skill, repeats, cadence, event, output,
             notify, next_run_at, expires_at, conversation_id, source_message_id)
           values (%(uid)s, %(title)s, %(goal)s, %(skill)s, %(repeats)s, %(cadence)s, %(event)s,
             %(output)s, %(notify)s, %(next)s, %(expires)s, %(conversation)s, %(message)s)
           returning *""",
        {
            "title": redact(" ".join(values["title"].split()))[0][:200],
            "goal": redact(values["goal"].strip())[0][:8000],
            "skill": skill.slug if skill else None,
            "repeats": repeats,
            "cadence": Jsonb(rhythm.stored()) if rhythm else None,
            "event": values.get("event") if repeats == "event" else None,
            "output": values.get("output") or (skill.output if skill else "message"),
            "notify": values.get("notify") or "always",
            "next": None if repeats == "event" else first,
            "expires": ends,
            "conversation": conversation_id,
            "message": message_id,
        },
    )
    assert row is not None
    _plan_next(tx, row)
    audit.record(
        tx,
        actor=by.actor,
        action="work.create",
        summary=f"Took on “{row['title']}”",
        entity_type="work",
        entity_id=row["id"],
        reason=by.reason,
        run_id=by.run_id,
    )
    return row


def _plan_next(tx: Tx, row: Row) -> None:
    queue.cancel(tx, f"work.start:{row['id']}")
    if row["status"] == "active" and row["next_run_at"]:
        due = row["next_run_at"]
        queue.enqueue(
            tx,
            "work.start",
            due,
            {"id": str(row["id"]), "due": due.isoformat()},
            f"work.start:{row['id']}:{due.timestamp():.0f}",
        )


def _set(tx: Tx, work_id: Any, **values: Any) -> Row:
    sets = ", ".join(f"{k} = %({k})s" for k in values)
    row = tx.one(
        f"update workflows set {sets} where id = %(id)s and user_id = %(uid)s returning *",
        {**{k: Jsonb(v) if isinstance(v, dict) else v for k, v in values.items()}, "id": work_id},
    )
    assert row is not None
    return row


def change(tx: Tx, work_id: UUID | str, values: Mapping[str, Any], by: By = USER) -> Row:
    """What it is about, when it comes back, how it's told. A run under way isn't changed."""
    row = one(tx, work_id, lock=True)
    simple = {k: v for k, v in values.items() if k in ("title", "goal", "output", "notify") and v}
    for k in ("title", "goal"):
        if k in simple:
            simple[k] = redact(simple[k].strip())[0]
    if "expires_at" in values:
        simple["expires_at"] = values["expires_at"]
    if any(values.get(k) for k in ("every", "at", "days", "month_day")):
        if row["repeats"] != "schedule":
            raise ApiError("invalid", "This one doesn't come back at a set time.")
        rhythm = _cadence({**row["cadence"], **{k: v for k, v in values.items() if v}})
        simple["cadence"] = rhythm.stored()
        simple["next_run_at"] = cadence.next_run(rhythm, clock.now(), _tz(tx))
    if not simple:
        return row
    row = _set(tx, work_id, **simple)
    _plan_next(tx, row)
    _log(tx, row, "work.update", f"Changed “{row['title']}”", by)
    return row


def _tz(tx: Tx) -> str:
    return str(world.profile(tx)["timezone"])


def _log(tx: Tx, row: Row, action: str, summary: str, by: By) -> None:
    audit.record(
        tx,
        actor=by.actor,
        action=action,
        summary=summary,
        entity_type="work",
        entity_id=row["id"],
        reason=by.reason,
        run_id=by.run_id,
    )


def pause(tx: Tx, work_id: UUID | str, by: By = USER) -> Row:
    row = one(tx, work_id, lock=True)
    if row["status"] != "active":
        raise ApiError("conflict", "That isn't going on right now.")
    row = _set(tx, work_id, status="paused")
    queue.cancel(tx, f"work.start:{row['id']}")
    _log(tx, row, "work.pause", f"Paused “{row['title']}”", by)
    return row


def resume(tx: Tx, work_id: UUID | str, by: By = USER) -> Row:
    row = one(tx, work_id, lock=True)
    if row["status"] != "paused":
        raise ApiError("conflict", "That isn't paused.")
    later = row["next_run_at"]
    if row["repeats"] == "schedule":  # what was missed meanwhile isn't made up for
        later = cadence.next_run(cadence.read(row["cadence"]), clock.now(), _tz(tx))
    row = _set(tx, work_id, status="active", next_run_at=later)
    _plan_next(tx, row)
    for run in alive(tx, row["id"]):
        go_on(tx, run)
    _log(tx, row, "work.resume", f"Went on with “{row['title']}”", by)
    return row


def cancel(tx: Tx, work_id: UUID | str, by: By = USER) -> Row:
    """Stops it for good. What is already done stays, what was asked is taken back."""
    row = one(tx, work_id, lock=True)
    if row["status"] not in ("active", "paused"):
        raise ApiError("conflict", "That is already over.")
    row = _set(tx, work_id, status="cancelled", next_run_at=None)
    queue.cancel(tx, f"work.start:{row['id']}")
    for run in alive(tx, row["id"]):
        stop(tx, run["id"])
    _log(tx, row, "work.cancel", f"Stopped “{row['title']}”", by)
    return row


def stop(tx: Tx, run_id: UUID) -> None:
    now = clock.now()
    tx.run(
        """update approvals set status = 'expired', decided_at = %(now)s,
             result = '{"message": "The work it belonged to was stopped."}'
           where user_id = %(uid)s and status = 'pending' and id in (
             select approval_id from workflow_steps where run_id = %(run)s)""",
        {"now": now, "run": run_id},
    )
    tx.run(
        """update workflow_steps set status = 'skipped', said = 'Stopped before it happened.',
             finished_at = %(now)s
           where user_id = %(uid)s and run_id = %(run)s
             and status in ('waiting', 'running', 'asking')""",
        {"now": now, "run": run_id},
    )
    tx.run(
        """update workflow_runs set status = 'cancelled', finished_at = %(now)s, lease_until = null
           where user_id = %(uid)s and id = %(run)s""",
        {"now": now, "run": run_id},
    )


# ---------------------------------------------------------------- starting a run
def alive(tx: Tx, work_id: UUID | None = None) -> list[Row]:
    return tx.all(
        """select * from workflow_runs where user_id = %(uid)s and status = any(%(alive)s)
             and (%(id)s::uuid is null or workflow_id = %(id)s) order by started_at""",
        {"alive": list(ALIVE), "id": work_id},
    )


def go_on(tx: Tx, run: Row, at: datetime | None = None) -> None:
    """The next slice. Its number makes sure there is only one of each."""
    queue.enqueue(
        tx, "work.advance", at or clock.now(), {"id": str(run["id"])}, _slice(run["id"], run)
    )


def _slice(run_id: Any, run: Row) -> str:
    return f"work:{run_id}:{run['slices']}"


def start(tx: Tx, row: Row, key: str, because: str, data: str | None = None) -> Row | None:
    """One run. None when this very reason has already started one."""
    run = tx.one(
        """insert into workflow_runs (user_id, workflow_id, key, because, data, started_at)
           values (%(uid)s, %(id)s, %(key)s, %(because)s, %(data)s, %(now)s)
           on conflict (workflow_id, key) do nothing returning *""",
        {
            "id": row["id"],
            "key": key,
            "because": because[:300],
            "data": data,
            "now": clock.now(),
        },
    )
    if run is not None:
        go_on(tx, run)
    return run


def run_now(tx: Tx, work_id: UUID | str, by: By = USER) -> Row:
    row = one(tx, work_id, lock=True)
    if alive(tx, row["id"]):
        raise ApiError("conflict", "I'm already on it.")
    if row["status"] == "cancelled":
        raise ApiError("conflict", "That was stopped. Give it to me again if you want it back.")
    if row["status"] == "finished":
        row = _set(tx, work_id, status="active", next_run_at=None)
    start(tx, row, f"asked:{clock.now().isoformat()}", "You asked for it now")
    _log(tx, row, "work.run", f"Started “{row['title']}”", by)
    return row


def begin(tx: Tx, work_id: str, due: datetime, now: datetime) -> Row | None:
    """Its moment has come. The next one is planned first, so nothing below can end the chain."""
    row = tx.one(
        "select * from workflows where id = %(id)s and user_id = %(uid)s for update",
        {"id": work_id},
    )
    if row is None or row["status"] != "active" or row["next_run_at"] != due:
        return None
    if row["repeats"] == "schedule":
        later = cadence.next_run(cadence.read(row["cadence"]), now, _tz(tx))
        over = row["expires_at"] and later > row["expires_at"]
        row = _set(tx, row["id"], next_run_at=None if over else later)
        _plan_next(tx, row)
    busy = alive(tx)
    if len(busy) >= AT_ONCE and row["repeats"] == "once":
        row = _set(tx, row["id"], next_run_at=now + BUSY)
        _plan_next(tx, row)
        return None
    if any(r["workflow_id"] == row["id"] for r in busy) or len(busy) >= AT_ONCE:
        return None  # the last one is still at it, and two at once would only repeat each other
    if row["repeats"] == "once":
        row = _set(tx, row["id"], next_run_at=None)
        return start(tx, row, f"due:{due.isoformat()}", "You asked for it")
    return start(tx, row, f"due:{due.isoformat()}", f"It's time: {when(row, world.load_prefs(tx))}")


def mend(tx: Tx, now: datetime) -> None:
    """Whatever lost its place in the queue gets it back."""
    for run in alive(tx):
        if run["lease_until"] and run["lease_until"] > now:
            continue
        with tx.elevated():
            queued = tx.one(
                """select 1 from jobs where user_id = %(uid)s and status in ('queued', 'running')
                     and starts_with(dedupe_key, %(key)s)""",
                {"key": f"work:{run['id']}"},
            )
        if queued is None and one(tx, run["workflow_id"])["status"] != "paused":
            go_on(tx, run)
    for row in tx.all(
        """select * from workflows where user_id = %(uid)s and status = 'active'
             and next_run_at <= %(soon)s""",
        {"soon": now + timedelta(days=2)},
    ):
        with tx.elevated():
            queued = tx.one(
                """select 1 from jobs where user_id = %(uid)s and status in ('queued', 'running')
                     and starts_with(dedupe_key, %(key)s)""",
                {"key": f"work.start:{row['id']}"},
            )
        if queued is None:
            _plan_next(tx, row)


def new_clock(tx: Tx) -> None:
    """The user lives in another time zone now: eight o'clock is another moment."""
    tz, now = _tz(tx), clock.now()
    for row in tx.all(
        """select * from workflows where user_id = %(uid)s and repeats = 'schedule'
             and status = 'active'"""
    ):
        later = cadence.next_run(cadence.read(row["cadence"]), now, tz)
        _plan_next(tx, _set(tx, row["id"], next_run_at=later))


# ---------------------------------------------------------------- when something happens
def address(tx: Tx, work_id: UUID) -> str:
    """The secret end of an address other apps can call. Shown once, kept only as its hash."""
    row = one(tx, work_id, lock=True)
    if row["event"] != "hook":
        raise ApiError("invalid", "Only work that waits for another app has an address.")
    token = secrets.token_urlsafe(32)
    _set(tx, work_id, hook_hash=hash_of(token))
    _log(tx, row, "work.hook", f"Made an address for “{row['title']}”", USER)
    return token


def hash_of(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------------------------------------------------------------- for the model
def lines(tx: Tx, give: Any, prefs: Prefs) -> list[str]:
    """What she is on, for the conversation."""
    rows = [r for r in listing(tx, 20) if r["status"] in ("active", "paused")][:MOST_ACTIVE]
    last = runs_of(tx, [r["id"] for r in rows])
    out = []
    for r in rows:
        bits = [give(r["id"]), r["title"][:100], when(r, prefs)]
        if r["status"] == "paused":
            bits.append("paused")
        for run in last.get(r["id"], []):
            if run["status"] in ALIVE:
                bits.append("under way now" if run["status"] != "waiting" else "waiting")
            elif run["headline"]:
                bits.append(f"last time: {run['headline'][:160]}")
        out.append(" | ".join(bits))
    return out
