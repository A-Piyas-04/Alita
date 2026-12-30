"""The devices someone is signed in to: which there are, and handing them something to do.

She never reaches into a device. What she wants is a row in `actions`; the device takes it while
its app is open, checks it against what was allowed there, does it once and reports back.
"""

from __future__ import annotations

import time
from datetime import timedelta
from uuid import UUID, uuid4

from psycopg.types.json import Jsonb

from .. import models as m
from ..db import Row, Tx, user_tx
from ..errors import not_found
from ..toolbox import device
from ..toolbox.base import Args, Call, Out, Tool, ToolTrouble
from . import audit, clock, doing

AROUND = timedelta(minutes=15)  # an app in front says so every few minutes
FRESH = timedelta(seconds=90)  # an alarm asked for an hour ago isn't wanted any more
ANSWER_WITHIN = 12.0
LOOK_EVERY = 0.4
KINDS = {"phone": "android", "computer": "desktop", "pc": "desktop", "browser": "web"}


def show_up(tx: Tx, device_id: UUID, body: m.DeviceHands) -> m.Device:
    """Its app is in front, and this is what she may do there."""
    with tx.elevated():
        # The same device with a different account belongs to whoever is signed in now.
        tx.run(
            "delete from devices where id = %(id)s and user_id <> %(uid)s",
            {"id": device_id},
        )
    before = tx.one(
        "select can from devices where id = %(id)s and user_id = %(uid)s", {"id": device_id}
    )
    can = sorted(device.NAMES & set(body.can))
    row = tx.one(
        """insert into devices (id, user_id, platform, name, can, offers, here_at, last_seen_at)
           values (%(id)s, %(uid)s, %(platform)s, %(name)s, %(can)s, %(offers)s, %(now)s, %(now)s)
           on conflict (id) do update set platform = excluded.platform, name = excluded.name,
             can = excluded.can, offers = excluded.offers, here_at = excluded.here_at,
             last_seen_at = excluded.last_seen_at
           returning *""",
        {
            "id": device_id,
            "platform": body.platform,
            "name": body.name,
            "can": can,
            "offers": Jsonb(body.offers.model_dump()),
            "now": clock.now(),
        },
    )
    assert row is not None
    if can != (before["can"] if before else []):
        what = f"I may do {len(can)} things on {body.name}" if can else f"Hands off {body.name}"
        audit.record(tx, actor="user", action="permission.update", summary=what)
    return m.Device(**row)


def listing(tx: Tx) -> list[m.Device]:
    rows = tx.all("select * from devices where user_id = %(uid)s order by last_seen_at desc")
    return [m.Device(**r) for r in rows]


# ---------------------------------------------------------------- what is there right now
def around(tx: Tx, here: UUID | None) -> list[Row]:
    """The one they are using first, then the others that are open."""
    return tx.all(
        """select * from devices where user_id = %(uid)s
             and (id = %(here)s or here_at > %(since)s)
           order by id is not distinct from %(here)s desc, here_at desc nulls last""",
        {"here": here, "since": clock.now() - AROUND},
    )


def able(rows: list[Row], here: UUID | None) -> set[str]:
    names = {n for r in rows for n in r["can"]}
    if not [r for r in rows if r["id"] != here]:
        names.discard("device.continue")
    return names


def words(rows: list[Row], here: UUID | None) -> str:
    """For the model: which there are, and what each has to offer."""
    lines = []
    for r in rows:
        if not r["can"]:
            continue
        parts = [
            f"- {r['name']} ({r['platform']}{', the one they use now' if r['id'] == here else ''})"
        ]
        parts += [f"{k}: {', '.join(v)}" for k, v in r["offers"].items() if v]
        lines.append(". ".join(parts))
    return "\n".join(["# THEIR DEVICES", *lines]) if lines else ""


def pick(tx: Tx, tool: Tool, args: Args, here: UUID | None) -> UUID:
    """The one they named, or the one in their hand, or any other that can."""
    wanted = str(getattr(args, "on", None) or "").strip().lower()
    rows = [r for r in around(tx, here) if tool.name in r["can"]]
    if tool.name == "device.continue":
        rows = [r for r in rows if r["id"] != here]
    if wanted and wanted != "this":
        rows = [
            r
            for r in rows
            if KINDS.get(wanted) == r["platform"] or wanted in str(r["name"]).lower()
        ]
    if not rows:
        raise ToolTrouble("None of your devices that can do that has ALITA open right now.")
    found: UUID = rows[0]["id"]
    return found


# ---------------------------------------------------------------- the device's side
def take(tx: Tx, device_id: UUID) -> list[m.DeviceJob]:
    """What waits for it. Taken once: asking again gives only what is new."""
    now = clock.now()
    tx.run(
        "update devices set here_at = %(now)s where id = %(id)s and user_id = %(uid)s",
        {"now": now, "id": device_id},
    )
    rows = tx.all(
        """select a.*, m.conversation_id from actions a
             left join messages m on m.id = a.message_id and m.user_id = a.user_id
           where a.user_id = %(uid)s and a.device_id = %(id)s and a.status = 'waiting'
           order by a.created_at for update of a skip locked""",
        {"id": device_id},
    )
    chosen, out = doing.grants(tx), []
    known = {t.name: t for t in device.TOOLS}
    for row in rows:
        tool = known.get(row["tool"])
        level = doing.verdict(tool, chosen) if tool else "never"
        if level == "never" or (level == "approval" and row["approval_id"] is None):
            doing.finish(tx, row, "failed", "That isn't allowed any more, so I left it.")
        elif now - row["created_at"] > FRESH:
            doing.finish(tx, row, "failed", doing.DEVICE)
        else:
            tx.run(
                """update actions set status = 'running', started_at = %(now)s
                   where id = %(id)s and user_id = %(uid)s""",
                {"now": now, "id": row["id"]},
            )
            args = {**row["args"]}
            if row["tool"] == "device.continue":
                args["conversation"] = str(row["conversation_id"] or "")
            out.append(m.DeviceJob(id=row["id"], tool=row["tool"], args=args))
    return out


def report(tx: Tx, device_id: UUID, body: m.DeviceReport) -> None:
    row = tx.one(
        """select * from actions where id = %(id)s and user_id = %(uid)s
             and device_id = %(device)s and status = 'running' for update""",
        {"id": body.id, "device": device_id},
    )
    if row is None:
        raise not_found("That action")
    doing.finish(tx, row, "done" if body.ok else "failed", body.words)


# ---------------------------------------------------------------- asking one and waiting for it
def ask(call: Call, tool: Tool, args: Args, here: UUID | None) -> Out:
    """For looking something up there while she thinks. No transaction stays open meanwhile."""
    key = doing.key_of("look", uuid4())
    with user_tx(call.user_id) as tx:
        target = pick(tx, tool, args, here)
        action: UUID = doing.plan(tx, tool, args, key, device_id=target)["id"]
    until = time.monotonic() + ANSWER_WITHIN
    while time.monotonic() < until:
        time.sleep(LOOK_EVERY)
        with user_tx(call.user_id) as tx:
            row = doing.one(tx, action)
        if row["status"] == "done":
            return Out(
                row["result"] or "Nothing.", tool.label, foreign=tool.name == "computer.repo"
            )
        if row["status"] not in ("waiting", "running"):
            raise ToolTrouble(row["result"] or doing.DEVICE)
    with user_tx(call.user_id) as tx:
        row = doing.one(tx, action)
        if row["status"] == "waiting":
            doing.finish(tx, row, "failed", doing.DEVICE)
    raise ToolTrouble(doing.DEVICE)
