"""What to put on the screen beside her words. The model may ask for it, code says what's in it."""

from __future__ import annotations

from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import Any

from .. import models as m
from ..db import Tx
from ..engine.availability import day_capacity
from ..engine.dates import END_OF_DAY, at, minutes_text, user_day, when_text
from ..engine.priority import rank
from ..engine.types import Prefs, Task, World
from . import commitments, reminding

MOST = 12
DAYS = 14  # further away, only the calendar itself is worth looking at


def day_name(day: date, today: date) -> str:
    words = {0: "Today", 1: "Tomorrow", -1: "Yesterday"}
    return words.get((day - today).days) or f"{day:%A} {day.day} {day:%B}"


def day_rows(tx: Tx, w: World, day: date, now: datetime) -> list[m.PanelRow]:
    """Everything with a time that day, in order. What is over today is left out."""
    start, end = at(day, w.prefs.sleep_end, w.prefs.tz), at(day, END_OF_DAY, w.prefs.tz)
    first = max(start - timedelta(hours=3), now if day == user_day(now, w.prefs) else start)
    rows = []
    for e in w.events:
        if e.ends_at <= first or e.starts_at > end:
            continue
        rows.append(
            m.PanelRow(
                title=e.title,
                detail="All day" if e.all_day else None,
                at=e.starts_at,
                ends_at=e.ends_at,
                entity_type="event",
                entity_id=e.id,
                tone="free" if e.protected else "plain",
            )
        )
    for b in w.blocks:
        if b.ends_at <= first or b.starts_at > end:
            continue
        rows.append(
            m.PanelRow(
                title=b.title,
                detail="Planned work" if b.task_id else "Habit",
                at=b.starts_at,
                ends_at=b.ends_at,
                entity_type="task" if b.task_id else "block",
                entity_id=b.task_id or b.id,
            )
        )
    for r in reminding.listing(tx):
        if first < r["at"] <= end:
            rows.append(
                m.PanelRow(
                    title=r["title"],
                    detail="Reminder",
                    at=r["at"],
                    entity_type="reminder",
                    entity_id=r["id"],
                )
            )
    return sorted(rows, key=lambda r: (r.at or now, r.title))


def day(tx: Tx, w: World, which: date, now: datetime) -> m.Panel:
    today = user_day(now, w.prefs)
    room = day_capacity(which, w, now)["open"]
    rows = day_rows(tx, w, which, now)
    note = f"{minutes_text(room)} free for work" if room else None
    if not rows:
        note = "Nothing planned" + (f", {note}" if note else "")
    return m.Panel(
        kind="timeline",
        title=day_name(which, today),
        rows=rows[:MOST],
        note=note,
        screen="planner",
    )


def week(tx: Tx, w: World, now: datetime) -> m.Panel:
    today = user_day(now, w.prefs)
    rows = []
    for i in range(7):
        which = today + timedelta(days=i)
        cap = day_capacity(which, w, now)
        names = [r.title for r in day_rows(tx, w, which, now)]
        listed = ", ".join(names[:3]) + (f" and {len(names) - 3} more" if len(names) > 3 else "")
        rows.append(
            m.PanelRow(
                title=day_name(which, today),
                detail=listed or "Nothing planned",
                at=at(which, w.prefs.sleep_end, w.prefs.tz),
                share=min(1.0, cap["planned"] / cap["usable"]) if cap["usable"] else 0,
            )
        )
    return m.Panel(
        kind="progress",
        title="Your next seven days",
        rows=rows,
        note="The bar is how full the working time is",
        screen="planner",
    )


def _task_row(t: Task, now: datetime, prefs: Prefs) -> m.PanelRow:
    late = t.due_at is not None and t.due_at <= now
    detail = f"Due {when_text(t.due_at, now, prefs)}" if t.due_at else None
    return m.PanelRow(
        title=t.title,
        detail=f"{detail}, overdue" if late else detail,
        entity_type="task",
        entity_id=t.id,
        tone="late" if late else "plain",
    )


def task_list(
    tx: Tx, w: World, now: datetime, project: str | None = None, goal: str | None = None
) -> m.Panel:
    ranks = rank(w, now)
    mine = [t for t in w.tasks if t.is_open]
    title = "Open tasks"
    if project or goal:
        table = "projects" if project else "goals"
        title = tx.value(
            f"select title from {table} where id = %(id)s and user_id = %(uid)s",
            {"id": project or goal},
        )
        ids = {
            str(r["id"])
            for r in tx.all(
                """select t.id from tasks t left join projects p on p.id = t.project_id
                   where t.user_id = %(uid)s and (t.project_id = %(project)s::uuid
                     or t.goal_id = %(goal)s::uuid or p.goal_id = %(goal)s::uuid)""",
                {"project": project, "goal": goal},
            )
        }
        mine = [t for t in mine if t.id in ids]
    mine.sort(key=lambda t: -ranks[t.id].score)
    more = len(mine) - MOST
    return m.Panel(
        kind="list",
        title=title,
        rows=[_task_row(t, now, w.prefs) for t in mine[:MOST]],
        note=f"and {more} more" if more > 0 else None if mine else "Nothing open",
        screen="tasks",
    )


def promises(tx: Tx, w: World, now: datetime) -> m.Panel:
    rows = []
    for c in commitments.listing(tx)[:MOST]:
        late = c["promised_due_at"] is not None and c["promised_due_at"] <= now
        who = c["who"] or "someone"
        words = f"To {who}" if c["direction"] == "i_owe" else f"From {who}"
        if c["promised_due_at"]:
            words += f", {when_text(c['promised_due_at'], now, w.prefs)}"
        rows.append(
            m.PanelRow(
                title=c["title"],
                detail=words,
                entity_type="commitment",
                entity_id=c["id"],
                tone="late" if late else "plain",
            )
        )
    return m.Panel(
        kind="list",
        title="Promises",
        rows=rows,
        note=None if rows else "No open promises",
        screen="life",
    )


def goals(tx: Tx, w: World, now: datetime) -> m.Panel:
    found = tx.all(
        """select id, title, progress, target_date from goals
           where user_id = %(uid)s and status = 'active' order by created_at limit %(n)s""",
        {"n": MOST},
    )
    return m.Panel(
        kind="progress",
        title="Goals",
        rows=[
            m.PanelRow(
                title=g["title"],
                detail=f"By {g['target_date'].day} {g['target_date']:%B}"
                if g["target_date"]
                else None,
                entity_type="goal",
                entity_id=g["id"],
                share=g["progress"] / 100,
            )
            for g in found
        ],
        note=None if found else "No goals yet",
        screen="life",
    )


def projects(tx: Tx, w: World, now: datetime) -> m.Panel:
    """How far each one is, counted from its tasks."""
    found = tx.all(
        """select p.id, p.title, count(t.id) as total,
             count(t.id) filter (where t.status = 'done') as done
           from projects p left join tasks t on t.project_id = p.id and t.status <> 'cancelled'
           where p.user_id = %(uid)s and p.status = 'active'
           group by p.id order by p.created_at limit %(n)s""",
        {"n": MOST},
    )
    return m.Panel(
        kind="progress",
        title="Projects",
        rows=[
            m.PanelRow(
                title=p["title"],
                detail=f"{p['done']} of {p['total']} tasks done" if p["total"] else "No tasks yet",
                entity_type="project",
                entity_id=p["id"],
                share=p["done"] / p["total"] if p["total"] else 0,
            )
            for p in found
        ],
        note=None if found else "No projects yet",
        screen="life",
    )


def people(tx: Tx, w: World, now: datetime) -> m.Panel:
    found = tx.all(
        """select id, name, relation, last_contact_at from people
           where user_id = %(uid)s and archived_at is null
           order by last_contact_at desc nulls last, name limit %(n)s""",
        {"n": MOST},
    )
    return m.Panel(
        kind="list",
        title="People",
        rows=[
            m.PanelRow(
                title=p["name"], detail=p["relation"], entity_type="person", entity_id=p["id"]
            )
            for p in found
        ],
        note=None if found else "Nobody added yet",
        screen="life",
    )


def reminders(tx: Tx, w: World, now: datetime) -> m.Panel:
    found = reminding.listing(tx, MOST)
    return m.Panel(
        kind="list",
        title="Reminders",
        rows=[
            m.PanelRow(
                title=r["title"],
                detail=reminding.words(r, now, w.prefs),
                entity_type="reminder",
                entity_id=r["id"],
            )
            for r in found
        ],
        note=None if found else "None set",
        screen="planner",
    )


def free_time(tx: Tx, w: World, now: datetime) -> m.Panel:
    today = user_day(now, w.prefs)
    rows = []
    for i in range(7):
        cap = day_capacity(today + timedelta(days=i), w, now)
        rows.append(
            m.PanelRow(
                title=day_name(today + timedelta(days=i), today),
                detail=f"{minutes_text(cap['open'])} free" if cap["open"] else "Nothing free",
                share=cap["open"] / cap["usable"] if cap["usable"] else 0,
                tone="free",
            )
        )
    return m.Panel(kind="progress", title="Free working time", rows=rows, screen="planner")


VIEWS: dict[str, Callable[[Tx, World, datetime], m.Panel]] = {
    "week": week,
    "promises": promises,
    "goals": goals,
    "projects": projects,
    "people": people,
    "reminders": reminders,
    "free_time": free_time,
}


def parse_day(text: str | None) -> date | None:
    try:
        return date.fromisoformat((text or "")[:10])
    except ValueError:
        return None


def build(tx: Tx, w: World, now: datetime, items: list[Any], find: Any) -> list[m.Panel]:
    """`items` are the model's `show` entries, `find` turns a handle into an id."""
    out: list[m.Panel] = []
    for item in items[:3]:
        if item.what == "day":
            today = user_day(now, w.prefs)
            which = parse_day(item.day) or today
            if today <= which <= today + timedelta(days=DAYS):
                out.append(day(tx, w, which, now))
        elif item.what == "tasks":
            project, goal = find(item.id, "project"), find(item.id, "goal")
            out.append(task_list(tx, w, now, project, goal))
        else:
            out.append(VIEWS[item.what](tx, w, now))
    seen: dict[str, m.Panel] = {b.title: b for b in out}
    return list(seen.values())
