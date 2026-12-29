"""Loads the user's life from the database into the engine's plain data types."""

from __future__ import annotations

import re
from dataclasses import replace
from datetime import datetime, timedelta
from typing import Any

from ..db import Row, Tx
from ..engine import patterns, signals, wishes
from ..engine.dates import at, user_day
from ..engine.patterns import Sitting
from ..engine.types import (
    Block,
    Commitment,
    Event,
    Frame,
    Habit,
    PartOfDay,
    PlanRules,
    Prefs,
    Task,
    World,
)
from ..errors import ApiError
from . import clock

PERSONAL_AREAS = ("social", "family", "recreation")
PARTS: tuple[tuple[re.Pattern[str], PartOfDay], ...] = (
    (re.compile(r"\b(night|nights|evening|evenings|late)\b", re.I), "evening"),
    (re.compile(r"\b(morning|mornings|early)\b", re.I), "morning"),
    (re.compile(r"\b(afternoon|afternoons)\b", re.I), "afternoon"),
)


# Said for the task, or for its project, or there is only one role it could be for.
ROLE_OF_TASK = """coalesce(t.responsibility_id,
    (select p.responsibility_id from projects p where p.id = t.project_id),
    (select (array_agg(r.id))[1] from responsibilities r
     where r.user_id = t.user_id and r.status = 'active'
       and (r.area_id = t.area_id or r.area_id is null or t.area_id is null)
     having count(*) = 1))"""


def profile(tx: Tx) -> Row:
    row = tx.one("select * from profiles where user_id = %(uid)s")
    if row is None:  # the account was deleted, and this device still holds its key
        raise ApiError("unauthenticated", "Please sign in again.")
    return row


def _preferred_part(tx: Tx) -> PartOfDay | None:
    """'Prefers development work at night' is a preference the planner can use."""
    rows = tx.all(
        r"""select content from memories
            where user_id = %(uid)s and status = 'active' and kind = 'preference'
              and content ~* '\m(work\w*|study\w*|develop\w*|focus\w*|cod(e|ing)|writ(e|ing))\M'
            order by pinned desc, importance desc, last_confirmed_at desc limit 5"""
    )
    for row in rows:
        for pattern, part in PARTS:
            if pattern.search(row["content"]):
                return part
    return None


FRAMES_SQL = """
select r.* from rhythms r left join responsibilities s on s.id = r.responsibility_id
where r.user_id = %(uid)s and r.active and (s.id is null or s.status = 'active')
order by r.starts, r.title, r.id"""


def frames(tx: Tx) -> tuple[Frame, ...]:
    """The user's ordinary week. A job they have left or paused no longer takes its hours."""
    return tuple(
        Frame(
            id=str(r["id"]),
            title=r["title"],
            days=frozenset(r["days"]),
            start=r["starts"],
            end=r["ends"],
            takes=r["takes"],
            role=str(r["responsibility_id"]) if r["responsibility_id"] else None,
        )
        for r in tx.all(FRAMES_SQL)
    )


def prefs_of(
    p: Row,
    preferred: PartOfDay | None = None,
    week: tuple[Frame, ...] = (),
    learned: tuple[tuple[str | None, PartOfDay], ...] = (),
) -> Prefs:
    return Prefs(
        tz=p["timezone"],
        work_start=p["work_start"],
        work_end=p["work_end"],
        sleep_start=p["sleep_start"],
        sleep_end=p["sleep_end"],
        weekend_days=frozenset(p["weekend_days"]),
        work_on_weekends=p["work_on_weekends"],
        estimate_multiplier=float(p["estimate_multiplier"]),
        preferred_part=preferred,
        frames=week,
        best_parts=learned,
    )


def history(tx: Tx, days: int = 60) -> list[Sitting]:
    """Planned work the user told her about. What was only silence doesn't count."""
    rows = tx.all(
        f"""select b.starts_at, b.status, extract(epoch from b.ends_at - b.starts_at) / 60 as m,
              {ROLE_OF_TASK} as role_id
            from time_blocks b join tasks t on t.id = b.task_id
            where b.user_id = %(uid)s and b.told and b.status in ('done','missed')
              and b.starts_at > %(since)s order by b.starts_at, b.id""",
        {"since": clock.now() - timedelta(days=days)},
    )
    return [
        Sitting(
            r["starts_at"],
            int(r["m"]),
            r["status"] == "done",
            str(r["role_id"]) if r["role_id"] else None,
        )
        for r in rows
    ]


def load_prefs(tx: Tx) -> Prefs:
    p = profile(tx)
    learned = patterns.best_parts(history(tx), p["timezone"])
    return replace(prefs_of(p, _preferred_part(tx), frames(tx), learned), rules=plan_rules(tx))


def plan_rules(tx: Tx) -> PlanRules:
    """What the user told the planning agent, as far as it is a limit code can keep to."""
    said = tx.value(
        """select extra_instructions from agent_settings
           where user_id = %(uid)s and agent = 'planning' and enabled"""
    )
    return wishes.read(said).rules


def task_of(r: Row) -> Task:
    return Task(
        id=str(r["id"]),
        title=r["title"],
        status=r["status"],
        importance=r["importance"],
        consequence_level=r["consequence_level"],
        miss_consequence=r["miss_consequence"],
        estimate_minutes=r["estimate_minutes"],
        estimate_is_real=r["estimate_source"] == "user",
        done_minutes=int(r.get("done_minutes") or 0),
        done_today=int(r.get("done_today") or 0),
        daily_minutes=r["daily_minutes"],
        part=r["part_of_day"],
        due_at=r["due_at"],
        due_kind=r["due_kind"],
        not_before=r["not_before"],
        postponed_count=r["postponed_count"],
        personal=r.get("area_kind") in PERSONAL_AREAS,
        role=str(r["role_id"]) if r.get("role_id") else None,
        depends_on=tuple(str(d) for d in r.get("depends_on") or ()),
    )


def event_of(r: Row) -> Event:
    return Event(
        id=str(r["id"]),
        title=r["title"],
        starts_at=r["starts_at"],
        ends_at=r["ends_at"],
        all_day=r["all_day"],
        flexible=r["flexibility"] == "flexible",
        has_company=bool(r["location"] or r["person_ids"]),
        protected=bool(r.get("is_protected")),
    )


def block_of(r: Row) -> Block:
    return Block(
        id=str(r["id"]),
        title=r["title"],
        starts_at=r["starts_at"],
        ends_at=r["ends_at"],
        task_id=str(r["task_id"]) if r["task_id"] else None,
        habit_id=str(r["habit_id"]) if r["habit_id"] else None,
        kind=r["kind"],
        status=r["status"],
        locked=r["is_locked"],
    )


def commitment_of(r: Row) -> Commitment:
    return Commitment(
        id=str(r["id"]),
        title=r["title"],
        direction=r["direction"],
        promised_due_at=r["promised_due_at"],
        proposed_due_at=r["proposed_due_at"],
        status=r["status"],
        task_id=str(r["task_id"]) if r["task_id"] else None,
        who=r.get("who"),
    )


TASKS_SQL = f"""
select t.*, a.kind as area_kind, a.name as area_name, {ROLE_OF_TASK} as role_id,
  coalesce((select array_agg(d.depends_on order by d.depends_on) from task_dependencies d
            where d.task_id = t.id), '{{}}') as depends_on,
  coalesce((select sum(extract(epoch from b.ends_at - b.starts_at) / 60)::int
            from time_blocks b where b.task_id = t.id and b.status = 'done'), 0) as done_minutes,
  coalesce((select sum(extract(epoch from b.ends_at - b.starts_at) / 60)::int
            from time_blocks b where b.task_id = t.id and b.status = 'done'
              and b.starts_at >= %(day)s), 0) as done_today
from tasks t left join life_areas a on a.id = t.area_id
where t.user_id = %(uid)s and t.status in ('todo','in_progress')
order by t.id"""

COMMITMENTS_SQL = """
select c.*, coalesce(p.name, c.counterparty) as who from commitments c
left join people p on p.id = c.person_id
where c.user_id = %(uid)s and c.status in ('open','renegotiating')
order by c.promised_due_at nulls last, c.id"""


def load(tx: Tx, now: datetime, days_ahead: int = 15) -> World:
    span: dict[str, Any] = {"from": now - timedelta(days=1), "to": now + timedelta(days=days_ahead)}
    events = tx.all(
        """select e.*, a.is_protected from events e left join life_areas a on a.id = e.area_id
           where e.user_id = %(uid)s and e.status <> 'cancelled'
             and e.ends_at > %(from)s and e.starts_at < %(to)s order by e.starts_at, e.id""",
        span,
    )
    blocks = tx.all(
        """select * from time_blocks where user_id = %(uid)s and status = 'planned'
             and ends_at > %(from)s and starts_at < %(to)s order by starts_at, id""",
        span,
    )
    habits = tx.all("select * from habits where user_id = %(uid)s and active order by id")
    prefs = load_prefs(tx)
    # A few hours before they usually get up, for the odd early start.
    day = at(user_day(now, prefs), prefs.sleep_end, prefs.tz) - timedelta(hours=3)
    return World(
        prefs=prefs,
        tasks=tuple(task_of(r) for r in tx.all(TASKS_SQL, {"day": day})),
        events=tuple(event_of(r) for r in events),
        blocks=tuple(block_of(r) for r in blocks),
        habits=tuple(
            Habit(
                str(h["id"]),
                h["title"],
                frozenset(h["days"]),
                h["preferred_time"],
                h["duration_minutes"],
            )
            for h in habits
        ),
        commitments=tuple(commitment_of(r) for r in tx.all(COMMITMENTS_SQL)),
    )


def area_minutes(tx: Tx, prefs: Prefs, now: datetime) -> list[Row]:
    """Time each area got since the user's week began: events, finished blocks and habits."""
    start_day = signals.week_start(user_day(now, prefs), prefs.weekend_days)
    return tx.all(
        """
        select a.id, a.name, a.weekly_target_minutes,
          coalesce((select sum(extract(epoch from least(e.ends_at, %(now)s) - e.starts_at) / 60)
                    from events e where e.area_id = a.id and not e.all_day
                      and e.status <> 'cancelled' and e.starts_at between %(from)s and %(now)s), 0)
        + coalesce((select sum(extract(epoch from b.ends_at - b.starts_at) / 60)
                    from time_blocks b join tasks t on t.id = b.task_id
                    where t.area_id = a.id and b.status = 'done'
                      and b.starts_at between %(from)s and %(now)s), 0)
        + coalesce((select sum(h.duration_minutes) from habit_logs l
                    join habits h on h.id = l.habit_id
                    where h.area_id = a.id and l.done_on >= %(day)s), 0) as minutes
        from life_areas a where a.user_id = %(uid)s and a.archived_at is null
        order by a.sort_order""",
        {"from": at(start_day, prefs.sleep_end, prefs.tz), "now": now, "day": start_day},
    )


GOALS_SQL = """
select g.id, g.title, greatest(g.updated_at, g.last_reviewed_at,
  (select max(t.updated_at) from tasks t left join projects p on p.id = t.project_id
   where t.goal_id = g.id or p.goal_id = g.id),
  (select max(p.updated_at) from projects p where p.goal_id = g.id)) as last_activity_at
from goals g where g.user_id = %(uid)s and g.status = 'active' order by g.id"""


def load_snapshot(tx: Tx, now: datetime) -> signals.Snapshot:
    world = load(tx, now)
    people = tx.all(
        """select id, name, desired_contact_days, last_contact_at, created_at from people
           where user_id = %(uid)s and archived_at is null and desired_contact_days is not null"""
    )
    # A draft counts as unanswered until the promise behind it settles or the user says so.
    drafts = tx.all(
        """select d.id, coalesce(d.recipient, 'them') as recipient, d.sent_at from drafts d
           left join commitments c on c.id = d.commitment_id
           where d.user_id = %(uid)s and d.status = 'sent' and d.sent_at > %(since)s
             and (c.id is null or c.status = 'renegotiating')
             and not exists (select 1 from insights i where i.user_id = %(uid)s
               and i.dedupe_key = 'follow_up_due:draft:' || d.id
               and i.status in ('acted','dismissed'))""",
        {"since": now - timedelta(days=21)},
    )
    return signals.Snapshot(
        world=world,
        goals=tuple(
            signals.GoalFact(str(g["id"]), g["title"], g["last_activity_at"])
            for g in tx.all(GOALS_SQL)
        ),
        people=tuple(
            signals.PersonFact(
                str(p["id"]),
                p["name"],
                p["desired_contact_days"],
                p["last_contact_at"],
                p["created_at"],
            )
            for p in people
        ),
        areas=tuple(
            signals.AreaFact(str(a["id"]), a["name"], a["weekly_target_minutes"], int(a["minutes"]))
            for a in area_minutes(tx, world.prefs, now)
        ),
        drafts=tuple(signals.DraftFact(str(d["id"]), d["recipient"], d["sent_at"]) for d in drafts),
    )
