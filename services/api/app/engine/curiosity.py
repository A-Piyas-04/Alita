"""What ALITA doesn't know about a life yet, and which of it is worth asking about now.

A plan built on assumptions looks finished and is wrong. So the unknowns are a list like any
other: worked out by code, most useful first, and never asked twice in a row.
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Literal

from .dates import days_text
from .types import Prefs, Task, World

Familiarity = Literal["new", "learning", "known"]
# What decides how a whole week looks. Everything else can wait until these are clear.
CORE = ("roles", "hours", "open_time", "free_time", "energy", "goals")
RESTS = {"answered": timedelta(days=90), "skipped": timedelta(days=30)}
PACE = {"new": timedelta(hours=3), "learning": timedelta(hours=6), "known": timedelta(hours=20)}
SETTLING_IN = timedelta(days=3)
WAITS_FOR_ANSWER = timedelta(hours=20)
HOME = ("social", "family", "recreation")


@dataclass(frozen=True, slots=True)
class Role:
    id: str
    title: str
    area: str | None = None  # the kind of life area it is in

    @property
    def is_work(self) -> bool:
        return self.area not in HOME


@dataclass(frozen=True, slots=True)
class Slipped:
    task_id: str
    title: str
    times: int


@dataclass(frozen=True, slots=True)
class Known:
    """Everything the unknowns are worked out from."""

    world: World
    since: datetime
    roles: tuple[Role, ...] = ()
    goals: int = 0
    people: int = 0
    habits: int = 0
    slipped: tuple[Slipped, ...] = ()


@dataclass(frozen=True, slots=True)
class Gap:
    topic: str  # stable, so the same thing is never asked twice by accident
    question: str
    why: str
    options: tuple[str, ...]
    weight: int
    agent: str = "memory"
    entity_type: str | None = None
    entity_id: str | None = None


def _order(gap: Gap) -> tuple[int, str]:
    """By kind, not by id: two jobs stay in the order they were told."""
    return (-gap.weight, gap.topic.split(":")[0])


def gaps(k: Known, now: datetime) -> list[Gap]:
    """Broad questions first: who someone is decides which details matter."""
    if not k.roles:
        return [
            Gap(
                "roles",
                "What fills your days? Tell me about every job, study or side work you have.",
                "Each of them gets its own hours, instead of one box for everything.",
                ("One job", "More than one job", "I'm studying", "I study and work"),
                100,
            ),
            *(g for g in _tasks(k, now) if g.topic.startswith("missed:")),
            *_life(k),
        ]
    out = [*_week(k), *_life(k), *_tasks(k, now)]
    if now - k.since >= SETTLING_IN:
        out.append(
            Gap(
                "follow_up",
                "Am I checking in too often, too little, or about right?",
                "I'd rather be useful than noisy.",
                ("Less, please", "About right", "More often"),
                30,
            )
        )
    return sorted(out, key=_order)


def _names(titles: Sequence[str]) -> str:
    if len(titles) < 2:
        return "".join(titles)
    return f"{', '.join(titles[:-1])} and {titles[-1]}"


def _week(k: Known) -> list[Gap]:
    prefs = k.world.prefs
    out: list[Gap] = []
    timed = {f.role for f in prefs.frames if f.takes == "own" or (f.takes == "none" and f.role)}
    working = [r for r in k.roles if r.is_work]
    usual = days_text(d for d in range(1, 8) if d not in prefs.weekend_days)
    untimed = [r for r in working if r.id not in timed]
    for i, r in enumerate(untimed):
        together = i == 0 and len(untimed) > 1  # asked in one go, and what's left is asked later
        out.append(
            Gap(
                f"hours:{r.id}",
                "What are your usual hours for "
                f"{_names([x.title for x in untimed[:4]]) if together else r.title}?",
                "So your other work stays out of those hours, and this stays out of the rest.",
                ()
                if together
                else (
                    f"{usual}, 9 to 5",
                    "In the evenings",
                    "At weekends",
                    "It changes every week",
                ),
                95,
                "planning",
                "responsibility",
                r.id,
            )
        )
    if len(working) == 1:
        out.append(
            Gap(
                "more_roles",
                f"Is {working[0].title} your only work, or is there more? "
                "A second job, study, something of your own?",
                "I'd plan those in their own time.",
                ("Only that", "I have another job", "I study too", "I have my own projects"),
                90,
            )
        )
    early = next(
        (f for f in prefs.frames if f.takes == "own" and _asleep(f.start, prefs)),
        None,
    )
    if early is not None:
        out.append(
            Gap(
                "sleep",
                f"{early.title} starts at {early.start:%H:%M}. When do you go to bed, "
                "and when do you get up?",
                "I never plan into your sleep, so I need to know when it is.",
                (),
                93,
                "personal_life",
            )
        )
    takes = {f.takes for f in prefs.frames if f.takes != "none" or not f.role}  # not classes
    # Two jobs with hours of their own already say when they work on what.
    if len(timed) == 1 and "any" not in takes:
        out.append(
            Gap(
                "open_time",
                f"Outside {_names([r.title for r in working if r.id in timed])}, "
                "when would you like to work on your own things?",
                "Then your own projects get real time, and I leave the other evenings alone.",
                ("Weekday evenings", "Early mornings", "Weekends", "Not at all for now"),
                80,
                "planning",
            )
        )
    if "none" not in takes:
        out.append(
            Gap(
                "free_time",
                "Which time is only yours, where I should never plan anything?",
                "Rest and people you love shouldn't have to compete with a task list.",
                ("One full day a week", "Every evening after 9", "Dinner time", "Keep it flexible"),
                70,
                "personal_life",
            )
        )
    if prefs.preferred_part is None and not prefs.best_parts:
        out.append(
            Gap(
                "energy",
                "When is your head clearest for difficult work?",
                "Hard things go there, and small things fill the rest.",
                ("Early morning", "Late morning", "Afternoon", "Late evening"),
                60,
                "planning",
            )
        )
    return out


def _asleep(clock: time, prefs: Prefs) -> bool:
    if prefs.sleep_start <= prefs.sleep_end:
        return prefs.sleep_start <= clock < prefs.sleep_end
    return clock >= prefs.sleep_start or clock < prefs.sleep_end


def _life(k: Known) -> list[Gap]:
    out: list[Gap] = []
    if not k.goals:
        out.append(
            Gap(
                "goals",
                "What would you love to have done or changed a few months from now?",
                "So there's always a little time for it, even in busy weeks.",
                (),
                55,
                "goal",
            )
        )
    if not k.habits:
        out.append(
            Gap(
                "habits",
                "Is there something you do regularly that I should protect?",
                "I'll keep that time free and plan around it.",
                ("Sport", "Prayer", "Family time", "Nothing fixed"),
                40,
                "personal_life",
            )
        )
    if not k.people:
        out.append(
            Gap(
                "people",
                "Who do you want to stay close to, even when things get busy?",
                "I'll notice when it's been a while.",
                (),
                35,
                "personal_life",
            )
        )
    return out


def _tasks(k: Known, now: datetime) -> list[Gap]:
    """Only what would change where something goes. At most one question per task."""
    out: list[Gap] = []
    slipped = {s.task_id: s for s in k.slipped if s.times >= 2}
    for t in k.world.tasks:
        if not t.is_open:
            continue
        gap = _about(t, k, slipped.get(t.id), now)
        if gap is not None:
            out.append(gap)
    return sorted(out, key=_order)[:4]


def _about(t: Task, k: Known, slipped: Slipped | None, now: datetime) -> Gap | None:
    about = {"agent": "planning", "entity_type": "task", "entity_id": t.id}
    if slipped is not None:
        return Gap(
            f"missed:{t.id}",
            f"“{t.title}” keeps slipping. What gets in the way?",
            "Then I can change the plan instead of moving it once more.",
            (
                "It's bigger than I thought",
                "It's planned at the wrong time",
                "I'm waiting for someone",
                "I don't really want to do it",
            ),
            85,
            **about,
        )
    if t.role is None and not t.personal and len(k.roles) > 1:
        return Gap(
            f"task_role:{t.id}",
            f"What is “{t.title}” for?",
            "It decides which hours it may use.",
            (*(r.title for r in k.roles if r.is_work), "Just for me")[:5],
            75,
            **about,
        )
    soon = t.due_at is not None and now < t.due_at <= now + timedelta(days=5)
    if t.estimate_minutes is None and (soon or t.importance >= 4):
        return Gap(
            f"task_time:{t.id}",
            f"How long will “{t.title}” take you, roughly?",
            "I'll set aside enough time, not a guess.",
            ("Half an hour", "About an hour", "2 to 3 hours", "Most of a day"),
            65,
            **about,
        )
    if t.due_at is None and t.importance >= 4 and k.world.promise_for(t.id) is None:
        return Gap(
            f"task_due:{t.id}",
            f"Is someone waiting for “{t.title}”, or is there a date you'd like it done by?",
            "It tells me what may wait and what may not.",
            ("This week", "This month", "No date, whenever it fits"),
            45,
            **about,
        )
    return None


def fresh(
    found: Sequence[Gap], settled: Mapping[str, tuple[str, datetime]], now: datetime
) -> list[Gap]:
    """Without what was answered or waved away lately."""
    out = []
    for g in found:
        status, when = settled.get(g.topic, ("", now))
        if status not in RESTS or now - when >= RESTS[status]:
            out.append(g)
    return out


def familiarity(open_gaps: Sequence[Gap]) -> Familiarity:
    """How well ALITA knows someone. It decides how much she asks."""
    core = {g.topic.split(":")[0] for g in open_gaps} & set(CORE)
    if "roles" in core or len(core) >= 3:
        return "new"
    return "learning" if core else "known"


def may_ask(
    world: World,
    how_well: Familiarity,
    now: datetime,
    last_asked: datetime | None,
    waiting: int,
) -> bool:
    """Is now a good moment to ask something nobody asked for?"""
    if any(not e.all_day and e.starts_at <= now < e.ends_at for e in world.events):
        return False
    if last_asked is None:
        return True
    # One open question at a time. After a day the next one may still matter more.
    wait = max(PACE[how_well], WAITS_FOR_ANSWER) if waiting else PACE[how_well]
    return waiting < 3 and now - last_asked >= wait
