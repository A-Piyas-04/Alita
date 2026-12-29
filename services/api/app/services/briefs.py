"""Morning brief, evening and weekly review. Code gathers facts; the model only phrases them."""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from datetime import date, datetime, timedelta
from typing import Any, Literal
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from .. import models as m
from ..ai import gateway, prompt
from ..ai.schemas import ProfileChange
from ..db import Row, Tx, user_tx
from ..engine import signals, templates
from ..engine.availability import day_capacity
from ..engine.dates import at, clock_text, user_day, when_text
from ..engine.effort import learn_multiplier
from ..engine.priority import rank
from ..engine.types import Prefs, World
from . import (
    apply_turn,
    approvals,
    followup,
    insights,
    planner,
    profile_changes,
    reflect,
    runs,
    voice,
    world,
)
from .entities import By

Kind = Literal["morning", "evening", "weekly"]
TIMES = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b", re.IGNORECASE)
PATTERN_EVIDENCE = 3


class Morning(BaseModel):
    headline: str
    body: str
    suggestion: str | None = None


class Evening(BaseModel):
    headline: str
    body: str
    questions: list[str] = Field(default_factory=list)


class Weekly(BaseModel):
    headline: str
    body: str
    patterns: list[str] = Field(default_factory=list)
    profile_changes: list[ProfileChange] = Field(default_factory=list)
    next_week_focus: list[str] = Field(default_factory=list)


SCHEMAS: dict[Kind, type[BaseModel]] = {"morning": Morning, "evening": Evening, "weekly": Weekly}
PROMPTS: dict[Kind, str] = {
    "morning": "morning_brief",
    "evening": "evening_review",
    "weekly": "weekly_review",
}


# ---------------------------------------------------------------- facts
def _bounds(day: date, prefs: Prefs) -> tuple[datetime, datetime]:
    start = at(day, prefs.sleep_end, prefs.tz)
    return start - timedelta(hours=4), start + timedelta(hours=20)


def _events(w: World, day: date, now: datetime) -> list[dict[str, Any]]:
    start, end = _bounds(day, w.prefs)
    return [
        {
            "title": e.title,
            "time": "all day" if e.all_day else clock_text(e.starts_at, w.prefs.tz),
            "fixed": not e.flexible,
        }
        for e in w.events
        if start <= e.starts_at < end and e.ends_at > now
    ]


def _blocks(w: World, day: date, now: datetime) -> list[dict[str, Any]]:
    start, end = _bounds(day, w.prefs)
    seen: dict[str, dict[str, Any]] = {}
    for b in sorted(w.blocks, key=lambda b: b.starts_at):
        if b.status == "planned" and start <= b.starts_at < end and b.ends_at > now:
            seen.setdefault(
                b.task_id or b.id,
                {"title": b.title, "time": clock_text(b.starts_at, w.prefs.tz)},
            )
    return list(seen.values())


def morning_facts(tx: Tx, now: datetime) -> dict[str, Any]:
    w = world.load(tx, now)
    day = user_day(now, w.prefs)
    ranks = rank(w, now)
    risks = [
        {"title": i["title"], "body": i["body"]}
        for i in insights.listing(tx)
        if i["severity"] != "low"
    ]
    overdue = [
        {"title": t.title, "was_due": when_text(t.due_at, now, w.prefs)}
        for t in sorted(w.tasks, key=lambda t: -ranks[t.id].score)
        if t.is_open and t.due_at and t.due_at < now
    ]
    capacity = day_capacity(day, w, now)
    return {
        "today": f"{day:%A}, {day.day} {day:%B}",
        "events": _events(w, day, now),
        "focus": _blocks(w, day, now),
        "risks": risks[:4],
        "overdue": overdue[:3],
        "free_minutes": capacity["open"],
        "waiting_for_you": len(approvals.listing(tx, "pending")),
    }


def evening_facts(tx: Tx, now: datetime) -> dict[str, Any]:
    w = world.load(tx, now)
    day = user_day(now, w.prefs)
    start, _ = _bounds(day, w.prefs)
    done = tx.all(
        """select title from tasks where user_id = %(uid)s and status = 'done'
           and completed_at > %(from)s and completed_at <= %(now)s order by completed_at""",
        {"from": start, "now": now},
    )
    unknown = [{"title": b.title} for b in followup.over(w, now) if start <= b.starts_at]
    moved = tx.all(
        """select distinct on (t.id) t.title, b.starts_at from tasks t
           join activity_log a on a.entity_id = t.id and a.action = 'task.postpone'
           left join time_blocks b on b.task_id = t.id and b.status = 'planned'
             and b.starts_at > %(now)s
           where t.user_id = %(uid)s and t.status in ('todo','in_progress')
             and a.created_at > %(from)s order by t.id, b.starts_at""",
        {"from": start, "now": now},
    )
    tomorrow = day + timedelta(days=1)
    first = sorted([*_timed_events(w, tomorrow), *_timed_blocks(w, tomorrow)], key=lambda x: x[0])
    return {
        "today": f"{day:%A}",
        "done": [{"title": d["title"]} for d in done[:6]],
        "unknown": unknown[:4],
        "moved": [
            {
                "title": r["title"],
                "to": when_text(r["starts_at"], now, w.prefs) if r["starts_at"] else "later",
            }
            for r in moved[:4]
        ],
        "tomorrow": [
            {"title": title, "time": clock_text(when, w.prefs.tz)} for when, title in first[:3]
        ],
    }


def _timed_events(w: World, day: date) -> list[tuple[datetime, str]]:
    start, end = _bounds(day, w.prefs)
    return [
        (e.starts_at, e.title) for e in w.events if not e.all_day and start <= e.starts_at < end
    ]


def _timed_blocks(w: World, day: date) -> list[tuple[datetime, str]]:
    start, end = _bounds(day, w.prefs)
    return [
        (b.starts_at, b.title)
        for b in w.blocks
        if b.status == "planned" and start <= b.starts_at < end
    ]


def weekly_facts(tx: Tx, now: datetime) -> dict[str, Any]:
    w = world.load(tx, now)
    since = now - timedelta(days=7)
    counts = tx.one(
        """select
             (select count(*) from tasks where user_id = %(uid)s and status = 'done'
                and completed_at > %(from)s)::int as done,
             (select count(*) from commitments where user_id = %(uid)s and status = 'fulfilled'
                and direction = 'i_owe' and fulfilled_at > %(from)s)::int as kept,
             (select count(*) from time_blocks where user_id = %(uid)s and status = 'missed'
                and starts_at > %(from)s)::int as missed,
             (select count(*) from time_blocks where user_id = %(uid)s and status = 'done'
                and starts_at > %(from)s)::int as worked""",
        {"from": since},
    )
    assert counts is not None
    snapshot = world.load_snapshot(tx, now)
    found = signals.detect(snapshot, now)
    ranks = rank(w, now)
    top = sorted((t for t in w.tasks if t.is_open), key=lambda t: -ranks[t.id].score)
    samples = estimate_samples(tx)
    multiplier, size = learn_multiplier(samples)
    return {
        "week_ending": f"{user_day(now, w.prefs)}",
        "done_count": counts["done"],
        "commitments_kept": counts["kept"],
        "planned_sessions": {"done": counts["worked"], "missed": counts["missed"]},
        "postponed": [
            {"title": t.title, "times": t.postponed_count}
            for t in w.tasks
            if t.postponed_count >= 2
        ][:5],
        "stale_goals": [
            {"title": s.title.removesuffix(" has been quiet")}
            for s in found
            if s.kind == "stale_goal"
        ][:3],
        "people_not_contacted": [
            s.title.removeprefix("It's been a while since ")
            for s in found
            if s.kind == "contact_due"
        ][:3],
        "areas": [
            {"name": a.name, "minutes": a.minutes_this_week, "wanted": a.weekly_target_minutes}
            for a in snapshot.areas
            if a.weekly_target_minutes or a.minutes_this_week
        ],
        "estimate": {"samples": size, "multiplier": multiplier},
        "lowered_kinds": insights.lowered_kinds(tx),
        "next_focus": [
            {"title": t.title, "due": when_text(t.due_at, now, w.prefs) if t.due_at else None}
            for t in top[:3]
        ],
    }


def estimate_samples(tx: Tx) -> list[tuple[int, int]]:
    """(guess, reality) for finished tasks the user or the calendar gave a real duration."""
    rows = tx.all(
        """select t.estimate_minutes as guess, coalesce(t.actual_minutes,
             (select sum(extract(epoch from b.ends_at - b.starts_at) / 60)::int from time_blocks b
              where b.task_id = t.id and b.status = 'done')) as actual
           from tasks t where t.user_id = %(uid)s and t.status = 'done'
             and t.estimate_minutes is not null
           order by t.completed_at desc limit 40"""
    )
    return [(r["guess"], r["actual"]) for r in rows if r["actual"]]


FACTS = {"morning": morning_facts, "evening": evening_facts, "weekly": weekly_facts}
TEMPLATES = {
    "morning": templates.morning,
    "evening": templates.evening,
    "weekly": templates.weekly,
}


# ---------------------------------------------------------------- writing
def invented_times(text: str, facts: Mapping[str, Any]) -> bool:
    """A clock time that isn't in the facts means the model made something up."""
    known = {_time(x) for x in TIMES.finditer(json.dumps(facts))}
    return any(_time(x) not in known for x in TIMES.finditer(text))


def _time(match: re.Match[str]) -> tuple[int, int, str]:
    return int(match[1]), int(match[2] or 0), match[3].lower()


def write(kind: Kind, name: str, facts: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """(text, who wrote it). One request at most, and never without an answer."""
    text = prompt.with_facts(PROMPTS[kind], facts, display_name=name or "the user")
    purpose: gateway.Purpose = "weekly" if kind == "weekly" else "brief"
    try:
        out = gateway.generate(purpose, text, SCHEMAS[kind]).model_dump(mode="json")
        said = f"{out['headline']} {out['body']} {out.get('suggestion') or ''}"
        if out["headline"].strip() and out["body"].strip() and not invented_times(said, facts):
            out["headline"] = templates.trim(out["headline"].strip(), 80)
            return out, "llm"
    except (gateway.AiUnavailable, gateway.BadJson):
        pass
    return TEMPLATES[kind](facts), "template"


def period(kind: Kind, now: datetime, prefs: Prefs) -> date:
    day = user_day(now, prefs)
    return signals.week_start(day, prefs.weekend_days) if kind == "weekly" else day


def find(tx: Tx, kind: Kind, start: date) -> Row | None:
    return tx.one(
        """select * from reviews where user_id = %(uid)s and kind = %(kind)s
           and period_start = %(start)s""",
        {"kind": kind, "start": start},
    )


def model(row: Row) -> m.Review:
    extra = {
        k: row["stats"].get(k) or ([] if k != "suggestion" else None)
        for k in ("suggestion", "questions", "patterns", "next_week_focus")
    }
    return m.Review(**{**row, **extra})


def produce(user_id: UUID, kind: Kind, now: datetime) -> Row | None:
    """Gather, write, store. Running it twice for the same day changes nothing."""
    with user_tx(user_id) as tx:
        profile = world.profile(tx)
        prefs = world.prefs_of(profile)
        start = period(kind, now, prefs)
        if find(tx, kind, start) is not None:
            return None
        if kind == "morning":
            _prepare_day(tx, now, prefs, profile["autonomy"])
    # Her own thinking comes first, so the brief describes the day as she left it.
    thought = reflect.think(user_id, now) if kind == "morning" else None
    with user_tx(user_id) as tx:
        insights.refresh(tx, now)
        facts = FACTS[kind](tx, now)
        if thought:
            facts["said_right_after"] = thought.text
    text, author = write(kind, profile["display_name"], facts)
    with user_tx(user_id) as tx:
        stats = {**facts, **{k: v for k, v in text.items() if k not in ("headline", "body")}}
        stats.pop("profile_changes", None)
        stats.pop("said_right_after", None)
        row = tx.one(
            """insert into reviews (user_id, kind, period_start, headline, body, stats,
                 generated_by, created_at)
               values (%(uid)s, %(kind)s, %(start)s, %(headline)s, %(body)s, %(stats)s, %(by)s,
                 %(now)s)
               on conflict (user_id, kind, period_start) do nothing returning *""",
            {
                "kind": kind,
                "start": start,
                "headline": text["headline"],
                "body": text["body"],
                "stats": Jsonb(stats),
                "by": author,
                "now": now,
            },
        )
        if row is None:
            return None
        runs.record(
            tx,
            "planning" if kind == "morning" else "monitoring",
            "schedule",
            f"Wrote your {kind} {'brief' if kind == 'morning' else 'review'}",
            llm_calls=1 if author == "llm" else 0,
        )
        for change in text.get("profile_changes") or []:
            profile_changes.propose_from_review(tx, ProfileChange(**change))
        _tell(tx, kind, profile["display_name"], row, thought, now)
        return row


HELLO = {"morning": "Good morning", "evening": "Good evening", "weekly": "Your week"}


def _tell(
    tx: Tx, kind: Kind, name: str, row: Row, thought: reflect.Thought | None, now: datetime
) -> None:
    """She says it in the conversation too, where it can be answered."""
    hello = f"{HELLO[kind]}{f', {name}' if name else ''}{':' if kind == 'weekly' else '.'}"
    headline = row["headline"].rstrip(".:")
    text = f"{hello} {headline}. {row['body']}"
    if thought is not None:
        apply_turn.save_cards(tx, thought.message_id, f"{text}\n\n{thought.text}", thought.cards)
        return
    w = world.load(tx, now)
    cards = [followup.card(b, w.prefs) for b in followup.over(w, now)] if kind == "evening" else []
    voice.say(tx, text, cards[-4:])


def _prepare_day(tx: Tx, now: datetime, prefs: Prefs, autonomy: Mapping[str, str]) -> None:
    """Yesterday's silent blocks are settled, and today is planned around what's really there."""
    by = By("planning", "Getting today ready")
    start, _ = _bounds(user_day(now, prefs), prefs)
    for row in tx.all(
        """select * from time_blocks where user_id = %(uid)s and status = 'planned'
           and task_id is not null and ends_at < %(start)s order by starts_at""",
        {"start": start},
    ):
        silent = By("planning", "Its time passed without word")
        planner.settle_blocks(tx, [row], "missed", silent, told=False)
    if autonomy.get("move_flexible_blocks", "auto") == "auto":
        planner.refresh(tx, "week", now, by)


def latest(tx: Tx, now: datetime, prefs: Prefs) -> Row | None:
    """The brief that fits this moment: tonight's review once it exists, else this morning's."""
    day = user_day(now, prefs)
    return find(tx, "evening", day) or find(tx, "morning", day)


def latest_week(tx: Tx, now: datetime) -> Row | None:
    """The review of the week stays in sight for two days. After that it is in the archive."""
    return tx.one(
        """select * from reviews where user_id = %(uid)s and kind = 'weekly'
             and created_at > %(since)s order by created_at desc limit 1""",
        {"since": now - timedelta(days=2)},
    )


def listing(tx: Tx, kind: str | None, limit: int = 30) -> list[Row]:
    return tx.all(
        """select * from reviews where user_id = %(uid)s
             and (%(kind)s::text is null or kind = %(kind)s)
           order by period_start desc, created_at desc limit %(limit)s""",
        {"kind": kind, "limit": limit},
    )
