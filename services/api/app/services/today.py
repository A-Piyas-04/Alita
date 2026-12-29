"""Everything the Today screen needs, in one read."""

from __future__ import annotations

from datetime import datetime, timedelta

from .. import models as m
from ..db import Tx
from ..engine.availability import day_capacity
from ..engine.dates import clock_text, day_text, minutes_text, to_local, user_day, when_text
from ..engine.priority import explain, rank
from ..engine.types import World
from . import approvals, briefs, followup, insights, questions, reminding, status, world

NEXT = 5
PENDING = "status in ('sent','failed') and read_at is null"


def greeting(now: datetime, tz: str) -> str:
    hour = to_local(now, tz).hour
    if 4 <= hour < 12:
        return "Good morning"
    if 12 <= hour < 17:
        return "Good afternoon"
    return "Good evening"


def next_items(tx: Tx, w: World, now: datetime) -> list[m.NextItem]:
    tz = w.prefs.tz
    until = now + timedelta(hours=36)
    ranks = rank(w, now)
    out: list[m.NextItem] = []
    for e in w.events:
        if e.all_day or e.ends_at <= now or e.starts_at > until:
            continue
        started = e.starts_at <= now
        note = f"Now, until {clock_text(e.ends_at, tz)}" if started else _when(e.starts_at, now, w)
        out.append(
            m.NextItem(
                kind="event",
                id=e.id,
                title=e.title,
                starts_at=e.starts_at,
                ends_at=e.ends_at,
                note=note,
            )
        )
    for b in w.blocks:
        if b.status != "planned" or b.ends_at <= now or b.starts_at > until:
            continue
        task = w.task(b.task_id) if b.task_id else None
        why = explain(task, ranks[task.id], w, now) if task else None
        out.append(
            m.NextItem(
                kind="habit" if b.habit_id else "block",
                id=b.id,
                task_id=b.task_id,
                title=b.title,
                starts_at=b.starts_at,
                ends_at=b.ends_at,
                note=why or _when(b.starts_at, now, w),
            )
        )
    planned = {b.task_id for b in w.blocks if b.status == "planned" and b.ends_at > now}
    for t in w.tasks:
        if t.is_open and t.due_at and now < t.due_at <= until and t.id not in planned:
            out.append(
                m.NextItem(
                    kind="due",
                    id=t.id,
                    task_id=t.id,
                    title=t.title,
                    starts_at=t.due_at,
                    note=f"Due {when_text(t.due_at, now, w.prefs)}",
                )
            )
    for r in reminding.listing(tx, NEXT):
        if now < r["at"] <= until:
            out.append(
                m.NextItem(
                    kind="reminder",
                    id=r["id"],
                    task_id=r["task_id"],
                    title=r["title"],
                    starts_at=r["at"],
                    note=f"Reminder, {when_text(r['at'], now, w.prefs)}",
                )
            )
    return sorted(out, key=lambda i: (i.starts_at, str(i.id)))[:NEXT]


def _when(moment: datetime, now: datetime, w: World) -> str:
    gap = int((moment - now).total_seconds() // 60)
    if gap <= 90:
        return f"In {minutes_text(max(1, gap))}"
    word = day_text(moment, now, w.prefs)
    return f"{word.capitalize()} at {clock_text(moment, w.prefs.tz)}"


def load(tx: Tx, now: datetime) -> m.Today:
    profile = world.profile(tx)
    w = world.load(tx, now)
    day = user_day(now, w.prefs)
    open_insights = insights.listing(tx)
    waiting = approvals.listing(tx, "pending")
    # Once the message about a late promise is ready, pointing at the promise again is noise.
    handled = {a["payload"].get("commitment_id") for a in waiting}
    attention = [
        i for i in open_insights if i["severity"] != "low" and str(i["entity_id"]) not in handled
    ]
    quiet = [i for i in open_insights if i["severity"] == "low"]
    capacity = day_capacity(day, w, now)
    brief = briefs.latest(tx, now, w.prefs)
    weekly = briefs.latest_week(tx, now)
    unread = tx.value(
        f"select count(*)::int from notifications where user_id = %(uid)s and {PENDING}"
    )
    return m.Today(
        day=day,
        greeting=greeting(now, w.prefs.tz),
        name=profile["display_name"],
        brief=briefs.model(brief) if brief else None,
        weekly=briefs.model(weekly) if weekly else None,
        next=next_items(tx, w, now),
        attention=[m.Insight(**i) for i in attention[:6]],
        approvals=[approvals.model(tx, a) for a in waiting[:3]],
        suggestion=m.Insight(**quiet[0]) if quiet else None,
        questions=questions.listing(tx, now),
        check_ins=followup.waiting(w, now)[:3],
        pending_approvals=len(waiting),
        unread_notifications=unread,
        free_minutes=capacity["open"],
        usable_minutes=capacity["usable"],
        ai=status.of(w.prefs.tz),
    )
