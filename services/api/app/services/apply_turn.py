"""Carries out what the model asked for, as far as the rules allow, and reports what happened.

The model proposes. This module resolves handles, checks dates, asks the policy, writes, and
builds the cards. Cards describe executed code, never the model's own claims.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..ai.context import Context
from ..ai.schemas import (
    CommitmentUpdate,
    DecisionAnalysis,
    Draft,
    EventUpdate,
    MemoryWrite,
    PlanMove,
    TaskCreate,
    TaskUpdate,
    TurnResult,
)
from ..db import Row, Tx
from ..engine import dates
from ..engine.conflicts import find_conflicts
from ..engine.dates import BadDate, minutes_text, to_local, when_text
from ..engine.graph import creates_cycle
from ..engine.policy import MAX_UPDATES_PER_TURN, Facts, Op, decide
from ..engine.spoken import aloud
from ..engine.types import Prefs
from ..errors import ApiError
from ..toolbox.base import Tool
from . import (
    approvals,
    commitments,
    drafts,
    entities,
    memories,
    planner,
    questions,
    queue,
    replan,
    research,
    runs,
    show,
    tasks,
    turn_life,
    turn_plan,
    turn_present,
    turn_tools,
    turn_work,
    world,
)
from .approvals import line
from .entities import By
from .recovery import delay_message

AGENT_NAMES = {
    "planning": "Planning",
    "memory": "Memory",
    "monitoring": "Monitoring",
    "decision": "Decision",
    "communication": "Communication",
    "goal": "Goals",
    "research": "Research",
    "personal_life": "Personal life",
    "automation": "Automation",
}
SENT = r"(?:sent|emailed|messaged|texted|called|told|notified|informed)"
CLAIMS = re.compile(
    rf"\b(?:I(?:'ve| have)?(?: already| just)? {SENT}\b(?! you\b)"
    r"|(?:they|he|she|the client) (?:have |has )?agreed\b|message (?:has been|was) sent\b)",
    re.IGNORECASE,
)
HEDGE = re.compile(r"\b(?:if|once|when|until|after|whether|unless)\b", re.IGNORECASE)
SENTENCE = re.compile(r"[^.!?\n]+[.!?]*\s*")
NAMES_A_TIME = re.compile(r"\d|\bnoon\b|\bmidnight\b", re.IGNORECASE)
# "Job A - pay - commute - boredom", or the same with "Upside:" and "Downside:" in it.
SIDE = r"(?:upside|downside|risk)s?\s*:\s*"
BETWEEN = re.compile(rf"(?:\s+[-–—]\s+|[.;,]?\s+(?={SIDE}))(?:{SIDE})?", re.IGNORECASE)
CHOICE = re.compile(
    r"\?|\b(?:should|shall|choos\w*|choice|decid\w*|decision|which|either|whether|torn|or|versus|vs"
    r"|options?|offers?|naki|konta|kon)\b",
    re.IGNORECASE,
)
NOTHING_SENT = "Nothing has gone out: I can only prepare it, and you send it."


@dataclass
class Result:
    reply: str
    cards: list[dict[str, Any]]
    runs: dict[str, UUID] = field(default_factory=dict)
    speech: str | None = None
    panels: list[m.Panel] = field(default_factory=list)
    ui: list[m.UiAction] = field(default_factory=list)


@dataclass
class Turn:
    tx: Tx
    ctx: Context
    message: str
    message_id: UUID | None  # the user's message, or none when she thinks on her own
    reply_id: UUID  # ALITA's message: where cards and approvals live
    now: datetime
    enabled: Mapping[str, str | None]
    autonomy: Mapping[str, str]
    cards: list[dict[str, Any]] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    refs: dict[str, str] = field(default_factory=dict)  # N1 -> task id
    did: dict[str, list[str]] = field(default_factory=dict)
    run_ids: dict[str, UUID] = field(default_factory=dict)
    new_events: list[str] = field(default_factory=list)
    plan_week: bool = False
    asked: int = 0
    repeats: int = 0  # asked for again while already there
    worked_on: set[str] = field(default_factory=set)  # tasks whose reported time was written down
    bulk: list[dict[str, Any]] | None = None  # collects changes when there are too many at once
    renegotiated: dict[str, datetime | None] = field(default_factory=dict)
    wishes: list[PlanMove] = field(default_factory=list)  # times she picked, not the user
    conversation_id: Any = None
    tools: Mapping[str, Tool] = field(default_factory=dict)  # what she may use now
    device: UUID | None = None  # the one they are using
    swayed: bool = False  # she has read something a stranger wrote
    actions: list[UUID] = field(default_factory=list)  # to be done outside once this is saved

    # ------------------------------------------------------------ small helpers
    @property
    def prefs(self) -> Prefs:
        return self.ctx.world.prefs

    def when(self, moment: datetime) -> str:
        return when_text(moment, self.now, self.prefs)

    def by(self, agent: str, reason: str | None = None) -> By:
        if agent not in self.run_ids:
            self.run_ids[agent] = runs.record(
                self.tx,
                agent,
                "chat" if self.message_id else "schedule",
                "Working",
                message_id=self.message_id,
            )
        usual = "You asked in chat" if self.message_id else "I went over your week"
        return By(agent, self.ctx.plain(reason or usual), self.run_ids[agent])

    def did_it(self, agent: str, what: str) -> None:
        self.did.setdefault(agent, []).append(what)

    def card(self, type_: str, title: str, detail: str | None = None, **extra: Any) -> None:
        self.cards.append(
            m.Card(type=type_, title=title, detail=detail, **extra).model_dump(mode="json")
        )

    def note(self, sentence: str) -> None:
        if sentence not in self.notes:
            self.notes.append(sentence)

    def is_on(self, agent: str) -> bool:
        if agent in self.enabled:
            return True
        self.note(f"{AGENT_NAMES[agent]} is switched off, so I left that part. Want it on?")
        return False

    def moment(self, text: str | None, what: str) -> datetime | None:
        if not text:
            return None
        try:
            return dates.parse_future(text, self.prefs.tz, self.now)
        except BadDate:
            self.card("notice", f"I left out the date for {what}", "It has passed or isn't real.")
            self.note(f"The date I had for {what} doesn't work, so I left it out.")
            return None

    def named(self, title: str) -> bool:
        """Did the user mention this thing by name in this message?"""
        said = set(re.findall(r"\w+", self.message.lower()))
        words = [w for w in re.findall(r"\w+", title.lower()) if len(w) > 3]
        return bool(said & set(words or re.findall(r"\w+", title.lower())))

    def ask(
        self,
        *,
        agent: str,
        action_type: str,
        title: str,
        why: str,
        payload: dict[str, Any],
        card_type: str = "approval",
        detail: str | None = None,
    ) -> Row:
        row = approvals.create(
            self.tx,
            agent=agent,
            action_type=action_type,
            title=title,
            rationale=why,
            payload=payload,
            message_id=self.reply_id,
        )
        self.asked += 1
        self.did_it(agent, f"asked about: {title}")
        self.card(
            card_type,
            title,
            detail or why,
            entity_id=row["id"],
            lines=[m.CardLine(**x) for x in payload.get("lines", [])],
            actions=[
                m.CardAction(kind="review", label="Review", target=str(row["id"])),
                m.CardAction(kind="reject", label="No, leave it", target=str(row["id"])),
            ],
        )
        return row

    def ask_plan(self, p: m.Proposal) -> None:
        self.ask(
            agent="planning",
            action_type="plan.apply",
            title=replan.TITLES[p.scope],
            why=p.summary,
            payload={
                "proposal_id": str(p.id),
                "lines": approvals.plan_lines(self.tx, p, self.now),
            },
            card_type="plan_proposal",
        )

    def change(
        self,
        verdict: str,
        *,
        agent: str,
        action_type: str,
        payload: dict[str, Any],
        title: str,
        why: str,
        run: Callable[[], None],
    ) -> None:
        """Do it, ask about it, or add it to the one question about everything."""
        if self.bulk is not None:
            self.bulk.append({"action_type": action_type, "payload": payload, "title": title})
        elif verdict == "auto":
            run()
        elif verdict == "approval":
            self.ask(agent=agent, action_type=action_type, title=title, why=why, payload=payload)

    def area_id(self, name: str | None) -> str | None:
        if not name:
            return None
        row = self.tx.one(
            """select id from life_areas where user_id = %(uid)s and archived_at is null
               and lower(name) = lower(%(name)s)""",
            {"name": name.strip()},
        )
        return str(row["id"]) if row else None

    def person(self, name: str | None) -> Row | None:
        if not name or not name.strip():
            return None
        handle = self.ctx.handles.find(name, "person")
        return self.tx.one(
            """select * from people where user_id = %(uid)s and archived_at is null
               and (id::text = %(id)s or lower(name) = lower(%(name)s)
                 or lower(split_part(name, ' ', 1)) = lower(%(name)s)
                 or exists (select 1 from unnest(aliases) a where lower(a) = lower(%(name)s)))
               order by (lower(name) = lower(%(name)s)) desc, created_at limit 1""",
            {"name": name.strip(), "id": handle or ""},
        )

    def task_id(self, handle: str | None) -> str | None:
        if handle and handle.strip() in self.refs:
            return self.refs[handle.strip()]
        return self.ctx.handles.find(handle, "task")

    def missing(self, what: str) -> None:
        self.card("notice", f"I couldn't match {what}", "Nothing was changed for it.")
        self.note(f"I couldn't tell which {what} you meant, so I left it alone.")


def _seen(row: Row) -> str:
    return str(row["updated_at"].isoformat())


def _plain(values: Mapping[str, Any]) -> dict[str, Any]:
    return {k: v.isoformat() if isinstance(v, datetime) else v for k, v in values.items()}


# ---------------------------------------------------------------- creating
def _create_tasks(t: Turn, items: list[TaskCreate]) -> None:
    open_titles = {x.title.strip().lower(): x.id for x in t.ctx.world.tasks if x.is_open}
    for item in items:
        title = item.title.strip()
        if not title:
            continue
        twin = open_titles.get(title.lower())
        if twin:
            t.refs[item.ref] = twin
            t.card("notice", f"{title} is already on your list", None)
            t.repeats += 1
            continue
        due = t.moment(item.due, title)
        work_at = t.moment(item.work_at, title)
        estimate = item.estimate_minutes
        values: dict[str, Any] = {
            "title": title,
            "due_at": due,
            "due_kind": (item.due_kind if item.due_kind != "none" else "hard") if due else "none",
            "importance": item.importance,
            "consequence_level": item.consequence_level,
            "miss_consequence": item.miss_consequence,
            "area_id": t.area_id(item.area),
            "responsibility_id": turn_life.role_id(t, item.role),
            "project_id": t.ctx.handles.find(item.project, "project"),
            "goal_id": t.ctx.handles.find(item.project, "goal"),
            "not_before": t.moment(item.not_before, title) if item.not_before else None,
            "daily_minutes": item.daily_minutes,
            "part_of_day": item.part_of_day,
            "source_message_id": t.message_id,
        }
        row, _ = _insert_task(t, values, estimate, item.estimate_is_from_user)
        t.refs[item.ref] = str(row["id"])
        t.plan_week = t.plan_week or bool(item.daily_minutes)  # it only means something in a plan
        open_titles[title.lower()] = str(row["id"])
        if work_at:
            _pin(t, str(row["id"]), work_at)
    for item in items:
        _depend(t, item)


def _insert_task(
    t: Turn, values: dict[str, Any], estimate: int | None, from_user: bool
) -> tuple[Row, UUID]:
    data = {
        **values,
        "estimate_minutes": estimate,
        "estimate_source": "default" if not estimate else ("user" if from_user else "ai"),
    }
    by = t.by("planning")
    row, activity = entities.create(t.tx, "task", data, by)
    t.did_it("planning", f"added “{row['title']}”")
    bits = []
    if row["due_at"]:
        bits.append(f"Due {t.when(row['due_at'])}")
    if estimate:
        bits.append(f"about {minutes_text(estimate)}")
    if row["daily_minutes"]:
        bits.append(f"{minutes_text(row['daily_minutes'])} a day")
    if row["part_of_day"]:
        bits.append(f"in the {row['part_of_day']}")
    t.card(
        "task_created",
        row["title"],
        ", ".join(bits) or "No deadline",
        entity_id=row["id"],
        actions=[m.CardAction(kind="edit_task", label="Edit", target=str(row["id"]))],
        undo_activity_id=activity,
    )
    return row, activity


def _depend(t: Turn, item: TaskCreate) -> None:
    mine = t.refs.get(item.ref)
    wanted = [d for d in (t.task_id(h) for h in item.depends_on) if d and d != mine]
    if not mine or not wanted:
        return
    if creates_cycle(tasks.edges(t.tx), mine, wanted):
        t.note(f"I didn't link {item.title}, because those tasks would wait for each other.")
        return
    for d in dict.fromkeys(wanted):
        t.tx.run(
            """insert into task_dependencies (user_id, task_id, depends_on)
               values (%(uid)s, %(task)s, %(dep)s) on conflict do nothing""",
            {"task": mine, "dep": d},
        )


def _pin(t: Turn, task_id: str, start: datetime) -> None:
    """The user named a time to work on it. That time is theirs, so it's locked."""
    w = world.load(t.tx, t.now)
    known = w.task(task_id)
    if known is None:
        return
    from ..engine.effort import sitting

    end = start + timedelta(minutes=min(180, max(25, sitting(known, w.prefs))))
    t.tx.run(
        """delete from time_blocks where user_id = %(uid)s and task_id = %(id)s
           and status = 'planned' and ends_at > %(now)s""",
        {"id": task_id, "now": t.now},
    )
    row = entities.get(t.tx, "task", task_id)
    values = {
        "task_id": task_id,
        "title": row["title"],
        "starts_at": start,
        "ends_at": end,
        "is_locked": True,
        "created_by": "planning",
        "kind": "personal" if known.personal else "work",
    }
    summary = f'Planned "{row["title"]}" {t.when(start)}'
    _, activity = entities.create(t.tx, "block", values, t.by("planning"), summary)
    t.did_it("planning", f"set time for “{row['title']}”")
    t.card(
        "task_updated",
        row["title"],
        f"Time to work on it: {t.when(start)}",
        entity_id=task_id,
        actions=[m.CardAction(kind="open_planner", label="See the plan")],
        undo_activity_id=activity,
    )


def _create_events(t: Turn, items: list[Any]) -> None:
    for item in items:
        start = t.moment(item.start, item.title)
        if start is None:
            continue
        end = None
        if item.end:
            try:
                end = dates.parse_local(item.end, t.prefs.tz)
            except BadDate:
                end = None
        if end is None or end <= start or end - start > timedelta(days=30):
            end = start + timedelta(hours=1)
        twin = t.tx.one(
            """select 1 from events where user_id = %(uid)s and status <> 'cancelled'
               and lower(title) = lower(%(title)s) and starts_at = %(start)s""",
            {"title": item.title, "start": start},
        )
        if twin:
            t.card("notice", f"{item.title} is already on your calendar", None)
            t.repeats += 1
            continue
        people = [p for p in (t.person(n) for n in item.people) if p]
        unknown = [n for n in item.people if not t.person(n)]
        values = {
            "title": item.title.strip()[:300] or "Event",
            "starts_at": start,
            "ends_at": end,
            "all_day": item.all_day,
            "flexibility": item.flexibility,
            "area_id": t.area_id(item.area),
            "person_ids": [p["id"] for p in people],
            "notes": f"With {', '.join(unknown)}" if unknown else None,
        }
        row, activity = entities.create(t.tx, "event", values, t.by("planning"))
        t.new_events.append(str(row["id"]))
        t.did_it("planning", f"put “{row['title']}” on the calendar")
        end_local = to_local(end, t.prefs.tz)
        t.card(
            "event_created",
            row["title"],
            f"{t.when(start)}, until {dates.clock_text(end_local, t.prefs.tz)}",
            entity_id=row["id"],
            actions=[m.CardAction(kind="edit_event", label="Edit", target=str(row["id"]))],
            undo_activity_id=activity,
        )
        _offer_to_calendar(t, row)


def _offer_to_calendar(t: Turn, row: Row) -> None:
    with t.tx.elevated():
        connected = t.tx.one(
            """select 1 from integrations where user_id = %(uid)s
               and provider = 'google_calendar' and status = 'connected'"""
        )
    if not connected or "automation" not in t.enabled:
        return
    if decide(Op.CALENDAR_WRITE, t.autonomy) == "auto":
        queue.enqueue(t.tx, "calendar.push", t.now, {"event_id": str(row["id"])})
        t.did_it("automation", f"sent “{row['title']}” to Google Calendar")
        return
    t.ask(
        agent="automation",
        action_type="calendar.push",
        title=f"Add “{row['title']}” to Google Calendar",
        why="You asked me to check before writing to your calendar.",
        payload={"id": str(row["id"]), "lines": [line("When", None, t.when(row["starts_at"]))]},
    )


def _create_commitments(t: Turn, items: list[Any]) -> None:
    if items and not t.is_on("communication"):
        return
    for item in items:
        if any(
            c.title.lower() == item.title.lower() and c.is_open for c in t.ctx.world.commitments
        ):
            continue
        who = t.person(item.to_person)
        due = t.moment(item.promised_due, item.title)
        values = {
            "title": item.title.strip()[:300],
            "direction": item.direction,
            "person_id": who["id"] if who else None,
            "counterparty": item.to_person,
            "promised_due_at": due,
            "task_id": t.task_id(item.task),
        }
        row, activity = entities.create(t.tx, "commitment", values, t.by("communication"))
        name = who["name"] if who else (item.to_person or "someone")
        t.did_it(
            "communication",
            f"noted a promise {'to' if item.direction == 'i_owe' else 'from'} {name}",
        )
        verb = "You promised" if item.direction == "i_owe" else "Promised to you by"
        t.card(
            "commitment",
            row["title"],
            f"{verb} {name}" + (f", {t.when(due)}" if due else ""),
            entity_id=row["id"],
            undo_activity_id=activity,
        )


# ---------------------------------------------------------------- changing
def _update_task(t: Turn, item: TaskUpdate, facts: Facts) -> None:
    task_id = t.task_id(item.id)
    if task_id is None:
        t.missing("task")
        return
    row = entities.get(t.tx, "task", task_id)
    title = row["title"]
    values: dict[str, Any] = {}
    if item.title and item.title.strip() and item.title.strip() != title:
        values["title"] = item.title.strip()[:300]
    if item.due:
        due = t.moment(item.due, title)
        if due and due != row["due_at"]:
            values["due_at"] = due
    if item.importance:
        values["importance"] = item.importance
    if item.estimate_minutes:
        values["estimate_minutes"] = item.estimate_minutes
    if item.not_before and item.status not in ("done", "cancelled"):
        values["not_before"] = t.moment(item.not_before, title)
    if item.daily_minutes:
        values["daily_minutes"] = item.daily_minutes
    if item.part_of_day:
        values["part_of_day"] = item.part_of_day
    if item.actual_minutes and item.status in (None, "in_progress"):
        turn_life.worked(t, task_id, min(item.actual_minutes, 600))
    role = turn_life.role_id(t, item.role)
    if role and role != str(row["responsibility_id"]):
        values["responsibility_id"] = role
    if item.status and item.status != row["status"]:
        values["status"] = item.status
        if item.status == "done" and item.actual_minutes is not None:
            values["actual_minutes"] = item.actual_minutes
    if item.work_at and item.status not in ("done", "cancelled"):
        if item.user_confirmed or NAMES_A_TIME.search(t.message):
            start = t.moment(item.work_at, title)
            if start:
                _pin(t, task_id, start)
        else:
            t.wishes.append(PlanMove(id=item.id, to=item.work_at, reason=item.reason))
    values = {k: v for k, v in values.items() if row.get(k) != v}
    if not values:
        return

    op = {"done": Op.TASK_COMPLETE, "cancelled": Op.TASK_CANCEL}.get(
        values.get("status", ""), Op.TASK_UPDATE
    )
    verdict = decide(op, t.autonomy, _with(facts, item.user_confirmed, t.named(title)))
    lines = _task_lines(t, row, values)
    payload = {"id": task_id, "values": _plain(values), "seen": _seen(row), "lines": lines}
    words = {"done": f"Mark “{title}” as done", "cancelled": f"Drop “{title}”"}.get(
        values.get("status", ""), f"Change “{title}”"
    )

    if verdict == "approval" and values.get("status") == "done" and t.bulk is None:
        t.note(f"“{title}” isn't marked as done yet.")

    def run() -> None:
        _, activity = tasks.change(
            t.tx, UUID(task_id), values, t.now, t.by("planning", item.reason)
        )
        done = {"done": "Done", "cancelled": "Dropped", "delegated": "Handed over"}
        status = values.get("status", "")
        t.plan_week = t.plan_week or "daily_minutes" in values or "part_of_day" in values
        t.did_it("planning", f"{done.get(status, 'updated').lower()} “{title}”")
        detail = done.get(status) or _describe(lines)
        t.card(
            "task_updated",
            str(values.get("title") or title),
            detail,
            entity_id=task_id,
            undo_activity_id=activity,
        )
        if status == "done":
            _offer_delivery(t, task_id)

    t.change(
        verdict,
        agent="planning",
        action_type="task.change",
        payload=payload,
        title=words,
        why=item.reason,
        run=run,
    )


def _with(facts: Facts, stated: bool, named: bool, **more: Any) -> Facts:
    return Facts(
        user_stated=stated,
        named_in_message=named,
        updates_in_turn=facts.updates_in_turn,
        cancels_in_turn=facts.cancels_in_turn,
        **more,
    )


def _describe(lines: list[dict[str, Any]]) -> str:
    return ", ".join(f"{x['label'].lower()} {x['after']}" for x in lines if x["after"])


def _task_lines(t: Turn, row: Row, values: Mapping[str, Any]) -> list[dict[str, Any]]:
    out = []
    if "status" in values:
        out.append(
            line("Status", row["status"].replace("_", " "), values["status"].replace("_", " "))
        )
    if "title" in values:
        out.append(line("Title", row["title"], values["title"]))
    if "due_at" in values:
        before = t.when(row["due_at"]) if row["due_at"] else "none"
        out.append(line("Due", before, t.when(values["due_at"])))
    if "estimate_minutes" in values:
        old = row["estimate_minutes"]
        out.append(
            line(
                "Effort",
                minutes_text(old) if old else None,
                minutes_text(values["estimate_minutes"]),
            )
        )
    if values.get("not_before"):
        out.append(line("Not before", None, t.when(values["not_before"])))
    if "daily_minutes" in values:
        old = row["daily_minutes"]
        now = minutes_text(values["daily_minutes"])
        out.append(line("A day", minutes_text(old) if old else None, now))
    if "part_of_day" in values:
        out.append(line("In the", row["part_of_day"], values["part_of_day"]))
    if "responsibility_id" in values:
        role = entities.get(t.tx, "responsibility", values["responsibility_id"])
        out.append(line("For", None, role["title"]))
    if "importance" in values:
        out.append(line("Importance", str(row["importance"]), str(values["importance"])))
    return out


def _offer_delivery(t: Turn, task_id: str) -> None:
    """Finishing the work isn't the same as having delivered it."""
    for c in t.ctx.world.commitments:
        if c.task_id == task_id and c.is_open and c.direction == "i_owe":
            t.card(
                "commitment",
                f"Is “{c.title}” delivered to {c.who or 'them'}?",
                "The work is done. The promise stays open until you say so.",
                entity_id=c.id,
                actions=[m.CardAction(kind="fulfil", label="Yes, delivered", target=c.id)],
            )


def _update_event(t: Turn, item: EventUpdate, facts: Facts) -> None:
    event_id = t.ctx.handles.find(item.id, "event")
    if event_id is None:
        t.missing("event")
        return
    row = entities.get(t.tx, "event", event_id)
    if row["source"] == "ics":
        t.card(
            "notice", f"I can only read “{row['title']}”", "Change it in the calendar it's from."
        )
        t.note("That one lives in a calendar I can only read.")
        return
    named = t.named(row["title"])
    facts = _with(
        facts,
        True,
        named,
        has_other_people=bool(row["person_ids"]),
        fixed=row["flexibility"] == "fixed",
    )
    payload: dict[str, Any]
    if item.cancel:
        payload = {
            "id": event_id,
            "seen": _seen(row),
            "lines": [line("When", t.when(row["starts_at"]), "cancelled")],
        }

        def cancel() -> None:
            _, activity = entities.update(
                t.tx,
                "event",
                event_id,
                {"status": "cancelled"},
                t.by("planning", item.reason),
                f'Cancelled "{row["title"]}"',
                "cancel",
            )
            t.did_it("planning", f"cancelled “{row['title']}”")
            t.card(
                "event_updated",
                row["title"],
                "Cancelled",
                entity_id=event_id,
                undo_activity_id=activity,
            )

        t.change(
            decide(Op.EVENT_CANCEL, t.autonomy, facts),
            agent="planning",
            action_type="event.cancel",
            payload=payload,
            title=f"Cancel “{row['title']}”",
            why=item.reason,
            run=cancel,
        )
        return
    start = t.moment(item.start, row["title"]) if item.start else row["starts_at"]
    if start is None:
        return
    end = start + (row["ends_at"] - row["starts_at"])
    if item.end:
        asked = t.moment(item.end, row["title"])
        end = asked if asked and asked > start else end
    if (start, end) == (row["starts_at"], row["ends_at"]):
        return
    values = {"starts_at": start, "ends_at": end}
    payload = {
        "id": event_id,
        "seen": _seen(row),
        "values": _plain(values),
        "lines": [line("When", t.when(row["starts_at"]), t.when(start))],
    }

    def move() -> None:
        _, activity = entities.update(
            t.tx,
            "event",
            event_id,
            values,
            t.by("planning", item.reason),
            f'Moved "{row["title"]}" to {t.when(start)}',
            "move",
        )
        t.new_events.append(event_id)
        t.did_it("planning", f"moved “{row['title']}”")
        t.card(
            "event_updated",
            row["title"],
            f"Moved to {t.when(start)}",
            entity_id=event_id,
            undo_activity_id=activity,
        )

    t.change(
        decide(Op.EVENT_MOVE, t.autonomy, facts),
        agent="planning",
        action_type="event.move",
        payload=payload,
        title=f"Move “{row['title']}” to {t.when(start)}",
        why=item.reason,
        run=move,
    )


def _update_commitment(t: Turn, item: CommitmentUpdate, facts: Facts) -> None:
    commitment_id = t.ctx.handles.find(item.id, "commitment")
    if commitment_id is None:
        t.missing("promise")
        return
    if not t.is_on("communication"):
        return
    row = commitments.one(t.tx, commitment_id)
    if item.status == "renegotiating" or (item.status is None and item.proposed_due):
        t.renegotiated[commitment_id] = _realistic_date(t, commitment_id, item.proposed_due, row)
        return
    if item.status is None:
        return
    who = row["who"] or "them"
    payload = {"id": commitment_id, "seen": _seen(row)}
    if item.status == "fulfilled":

        def fulfil() -> None:
            activity = commitments.fulfil(t.tx, commitment_id, t.by("communication", item.reason))
            t.did_it("communication", f"closed “{row['title']}”")
            t.card(
                "commitment",
                row["title"],
                f"Delivered to {who}" if row["direction"] == "i_owe" else f"Received from {who}",
                entity_id=commitment_id,
                undo_activity_id=activity,
            )

        t.change(
            decide(Op.COMMITMENT_FULFIL, t.autonomy, _with(facts, True, True)),
            agent="communication",
            action_type="commitment.fulfil",
            payload=payload,
            title=f"Mark “{row['title']}” as delivered",
            why=item.reason,
            run=fulfil,
        )
        return
    t.change(
        decide(Op.COMMITMENT_CANCEL, t.autonomy, facts),
        agent="communication",
        action_type="commitment.cancel",
        payload=payload,
        title=f"Withdraw your promise to {who}: “{row['title']}”",
        why=item.reason,
        run=lambda: None,
    )


def _realistic_date(t: Turn, commitment_id: str, proposed: str | None, row: Row) -> datetime | None:
    """The date to offer. Code knows when the work really fits; the model only suggests."""
    recovery = t.ctx.recoveries.get(commitment_id)
    fits = recovery.proposed_due_at if recovery else None
    asked = None
    if proposed:
        try:
            asked = dates.parse_future(proposed, t.prefs.tz, t.now)
        except BadDate:
            asked = None
    if asked is None:
        return fits
    if recovery and recovery.slot_end and asked < recovery.slot_end:
        return fits
    return asked


# ---------------------------------------------------------------- words, memory, life
def _drafts(t: Turn, items: list[Draft]) -> None:
    open_dates = dict(t.renegotiated)
    if items and not t.is_on("communication"):
        return
    for item in items:
        commitment_id = t.ctx.handles.find(item.commitment, "commitment")
        if commitment_id is None and len(open_dates) == 1:
            commitment_id = next(iter(open_dates))
        due = open_dates.pop(commitment_id, None) if commitment_id else None
        who = t.person(item.recipient)
        promise = commitments.one(t.tx, commitment_id) if commitment_id else None
        body = item.body.strip()
        if due is not None and promise is not None and not _mentions(body, due, t.prefs.tz):
            body = _delay_message(t, promise, due)
        if not body:
            continue
        _ask_draft(t, item.recipient, who, item.channel, item.subject, body, item.why, promise, due)
    for commitment_id, due in open_dates.items():
        if due is None:
            continue
        promise = commitments.one(t.tx, commitment_id)
        who = t.person(promise["who"])
        _ask_draft(
            t,
            promise["who"] or "them",
            who,
            "other",
            None,
            _delay_message(t, promise, due),
            "The date you gave can't be met.",
            promise,
            due,
        )


def _mentions(body: str, due: datetime, tz: str) -> bool:
    """Does the message name the day we'd really offer? If not, it would promise something else."""
    local = to_local(due, tz)
    low = body.lower()
    if f"{local:%A}".lower() in low or f"{local:%Y-%m-%d}" in low:
        return True
    return bool(
        re.search(
            rf"\b{local.day}(?:st|nd|rd|th)?\s+(?:of\s+)?{local:%b}|{local:%b}\w*\s+{local.day}\b",
            body,
            re.IGNORECASE,
        )
    )


def _delay_message(t: Turn, promise: Row, due: datetime) -> str:
    return delay_message(promise["who"], promise["title"], due, t.prefs.tz)


def _ask_draft(
    t: Turn,
    recipient: str,
    who: Row | None,
    channel: str,
    subject: str | None,
    body: str,
    why: str,
    promise: Row | None,
    due: datetime | None,
) -> None:
    row = drafts.create(
        t.tx,
        {
            "person_id": who["id"] if who else (promise["person_id"] if promise else None),
            "commitment_id": promise["id"] if promise else None,
            "recipient": who["name"] if who else recipient,
            "channel": channel,
            "subject": subject,
            "body": body,
        },
    )
    t.by("communication")
    lines = []
    if promise and due:
        old = t.when(promise["promised_due_at"]) if promise["promised_due_at"] else "no date"
        lines.append(line("Date you'd offer", old, t.when(due)))
    t.ask(
        agent="communication",
        action_type="draft.approve",
        title=f"Message to {row['recipient']}",
        why=why,
        payload={
            "draft_id": str(row["id"]),
            "commitment_id": str(promise["id"]) if promise and due else None,
            "proposed_due_at": due.isoformat() if due else None,
            "lines": lines,
        },
        card_type="draft",
        detail=body,
    )


def _memories(t: Turn, items: list[MemoryWrite]) -> None:
    for item in items:
        who = t.person(item.person)
        values: dict[str, Any] = {
            "kind": item.kind,
            "content": item.content.strip(),
            "importance": item.importance,
            "confidence": round(item.confidence, 2),
            "person_id": str(who["id"]) if who else None,
            "source_message_id": str(t.message_id) if t.message_id else None,
            "expires_at": None,
        }
        if item.expires:
            moment = t.moment(item.expires, "a memory")
            values["expires_at"] = moment.isoformat() if moment else None
        elif memories.is_passing(values["content"]):
            values["expires_at"] = (t.now + memories.FADES).isoformat()
        if not values["content"] or "[hidden]" in values["content"]:
            continue
        old_id = t.ctx.handles.find(item.replaces, "memory")
        if item.replaces and old_id is None:
            t.note("I saved that as new, since I couldn't tell which memory it corrects.")
        by = t.by("memory")
        if old_id and memories.is_protected(t.tx, old_id):
            old = memories.one(t.tx, old_id)
            t.ask(
                agent="memory",
                action_type="memory.replace",
                title="Change something you told me to keep",
                why="You edited or pinned this memory, so I won't change it on my own.",
                payload={
                    "id": old_id,
                    "values": values,
                    "lines": [line("Memory", old["content"], values["content"])],
                },
            )
            continue
        if old_id:
            row, activity = memories.supersede(t.tx, old_id, values, by)
        else:
            row, activity = memories.create(t.tx, values, by)
        if activity is None:
            continue
        t.did_it("memory", "saved a memory" if not old_id else "corrected a memory")
        t.card(
            "memory_saved",
            row["content"],
            "Corrected what I knew"
            if old_id
            else "I'll keep it in mind for a few days"
            if values["expires_at"] and not item.expires
            else "I'll remember this",
            entity_id=row["id"],
            actions=[m.CardAction(kind="open_memory", label="Edit", target=str(row["id"]))],
            undo_activity_id=activity,
        )


def _choosing(message: str) -> bool:
    """Weighing options is an answer to a question. "I'm tired" isn't one."""
    return not message.isascii() or bool(CHOICE.search(message))


def _weighed(d: DecisionAnalysis | None) -> bool:
    """The model sometimes fills in the form without a choice to weigh."""
    return d is not None and bool(d.title.strip() and d.options)


def _decision(t: Turn, d: DecisionAnalysis | None) -> None:
    if d is None or not _weighed(d) or not d.user_asked_to_choose or not _choosing(t.message):
        return
    if not t.is_on("decision"):
        return
    options = []
    for text in d.options[:4]:
        parts = [p.strip() for p in BETWEEN.split(text, maxsplit=3)]
        parts += [""] * (4 - len(parts))
        options.append(
            {"name": parts[0], "upside": parts[1], "downside": parts[2], "risk": parts[3]}
        )
    values = {
        "title": d.title.strip()[:300],
        "context": t.message[:2000],
        "options": options,
        "recommendation": d.recommendation,
        "reasoning": f"Confidence: {d.confidence}. What would change it: {d.what_would_change_it}",
        "revisit_at": t.now + timedelta(days=3),
    }
    row, activity = entities.create(t.tx, "decision", values, t.by("decision"))
    remind_decision(t.tx, row)
    t.did_it("decision", f"weighed “{row['title']}”")
    lines = [
        m.CardLine(label=o["name"], before=o["downside"] or None, after=o["upside"] or None)
        for o in options
    ]
    t.card(
        "decision",
        row["title"],
        f"{d.recommendation} (confidence: {d.confidence})",
        entity_id=row["id"],
        lines=lines,
        actions=[m.CardAction(kind="decide", label="I've decided", target=str(row["id"]))],
        undo_activity_id=activity,
    )


def remind_decision(tx: Tx, row: Row) -> None:
    queue.cancel(tx, f"decision:{row['id']}")
    if row["revisit_at"] and row["status"] == "open":
        payload = {
            "title": f"Still deciding: {row['title']}",
            "body": "Has anything changed, or are you ready to choose?",
            "route": f"/life?decision={row['id']}",
            "decision_id": str(row["id"]),
        }
        queue.enqueue(tx, "reminder.fire", row["revisit_at"], payload, f"decision:{row['id']}")


def _research(t: Turn, question: str | None) -> None:
    if not question or not question.strip() or not t.is_on("research"):
        return
    row = research.ask(t.tx, question, t.by("research"))
    t.did_it("research", "started looking into a question")
    t.card("research_queued", row["question"], "I'll come back with sources.", entity_id=row["id"])


# ---------------------------------------------------------------- the plan
def _conflicts(t: Turn) -> bool:
    if not t.new_events:
        return False
    w = world.load(t.tx, t.now)
    mine = [
        c
        for c in find_conflicts(w.events, w.blocks, t.now)
        if c.first_id in t.new_events or c.second_id in t.new_events
    ]
    for c in mine[:3]:
        t.card(
            "conflict",
            f"{c.first_title} and {c.second_title} overlap",
            t.when(c.starts_at),
            entity_id=c.first_id,
            actions=[m.CardAction(kind="open_planner", label="See both")],
        )
        t.did_it("monitoring", "spotted an overlap")
        t.by("monitoring")
    if mine:
        c = mine[0]
        t.note(f"{c.first_title} and {c.second_title} overlap {t.when(c.starts_at)}.")
    return bool(mine)


def _said(t: Turn, sentence: str) -> bool:
    """Once is a warning, twice is nagging."""
    return bool(
        t.tx.one(
            """select 1 from (
                 select content from messages where user_id = %(uid)s and role = 'alita'
                 order by created_at desc limit 6) lately
               where strpos(content, %(said)s) > 0""",
            {"said": sentence},
        )
    )


def _replan(t: Turn, scope: str) -> None:
    p = planner.propose(t.tx, scope, t.now)  # type: ignore[arg-type]
    changes = replan.changes(p)
    warnings = [f"{u.title} doesn't fully fit. {u.reason}" for u in p.unplaced[:1]]
    warnings = [w for w in warnings if not _said(t, w)]
    for w in warnings:
        t.note(w)
    if not changes and not warnings:
        return
    if changes and replan.needs_ok(p, t.autonomy):
        t.by("planning")
        t.ask_plan(p)
        return
    activity = None
    if changes:
        activity = planner.commit(t.tx, p, t.by("planning"), t.now)
        t.did_it("planning", f"planned {len(changes)} block{'s' if len(changes) != 1 else ''}")
    t.cards.append(replan.plan_card(t.tx, p, t.now, activity).model_dump(mode="json"))


# ---------------------------------------------------------------- everything together
def corrected(reply: str) -> str:
    """The model must not claim what can't have happened. If it does, the sentence goes."""
    kept, removed = [], False
    for sentence in SENTENCE.findall(reply) or [reply]:
        if CLAIMS.search(sentence) and not HEDGE.search(sentence):
            removed = True
        else:
            kept.append(sentence)
    text = "".join(kept).strip()
    return f"{text} {NOTHING_SENT}".strip() if removed else text


def _speech(t: Turn, short: str, reply: str, notes: list[str], asked: list[str]) -> str | None:
    """What she says aloud. None when that is simply the text."""
    said = t.ctx.plain(corrected(short)).strip()
    said = " ".join([turn_life.without(said, asked) or said, *notes]) if said else aloud(reply)
    if asked:
        said = f"{said} {asked[0]}".strip()  # the rest can be read
    return said if said != reply else None


def _finish(t: Turn, result: TurnResult) -> Result:
    reply = t.ctx.plain(corrected(result.reply))
    asked = turn_life.wonder(t, result.questions, weighing=_weighed(result.decision))
    if asked:
        reply = turn_life.without(reply, asked)
        t.did_it("memory", f"asked {len(asked)} question{'s' if len(asked) > 1 else ''}")
        t.by("memory")
    if t.repeats and not t.did and not t.asked:
        t.note("Nothing new there, so I changed nothing.")
    if t.asked:
        t.notes.append("That needs your OK first." if t.asked == 1 else "Those need your OK first.")
    extra = [n for n in t.notes if n.lower() not in reply.lower()]
    for agent, run_id in t.run_ids.items():
        done = t.did.get(agent) or ["looked, and changed nothing"]
        text = "; ".join(dict.fromkeys(done))
        t.tx.run(
            "update agent_runs set summary = %(s)s where id = %(id)s and user_id = %(uid)s",
            {"s": (text[0].upper() + text[1:])[:300], "id": run_id},
        )
    text = " ".join([reply, *extra[:3]]).strip()
    return Result(
        text,
        t.cards,
        t.run_ids,
        _speech(t, result.speech, text, extra[:3], asked),
        show.build(t.tx, world.load(t.tx, t.now), t.now, result.show, t.ctx.handles.find),
        turn_present.screen(t, result.go),
    )


def apply(t: Turn, result: TurnResult) -> Result:
    """Runs inside one transaction, so a turn happens completely or not at all."""
    result = turn_present.held_back(t, result)
    updates = [*result.tasks_update, *result.events_update, *result.commitments_update]
    cancels = sum(1 for x in result.tasks_update if x.status == "cancelled")
    cancels += sum(1 for x in result.events_update if x.cancel)
    cancels += sum(1 for x in result.commitments_update if x.status == "cancelled")
    facts = Facts(updates_in_turn=len(updates), cancels_in_turn=cancels)
    if len(updates) > MAX_UPDATES_PER_TURN or cancels > 1:
        t.bulk = []

    # Who they are and when they work comes first: the tasks below may belong to it.
    turn_life.answers(t, result.answered)
    turn_life.profile(t, result.profile_changes)
    turn_life.week(t, result.week)
    turn_life.settings(t, result.settings)
    turn_life.check_ins(t, result.check_ins)
    _create_tasks(t, result.tasks_create)
    _create_events(t, result.events_create)
    _create_commitments(t, result.commitments_create)
    for tu in result.tasks_update:
        _update_task(t, tu, facts)
    for eu in result.events_update:
        _update_event(t, eu, facts)
    for cu in result.commitments_update:
        _update_commitment(t, cu, facts)
    if t.bulk:
        items, t.bulk = t.bulk, None
        t.by("planning")
        t.ask(
            agent="planning",
            action_type="bulk",
            title=f"Make {len(items)} changes at once",
            why="That's a lot to change in one go, so I'd like you to look first.",
            payload={"items": items, "lines": [line(i["title"]) for i in items]},
        )
    t.bulk = None
    turn_present.reminders(t, result.reminders)
    _drafts(t, result.drafts)
    _memories(t, result.memories)
    _decision(t, result.decision)
    _research(t, result.research_question)
    turn_tools.carry_out(t, result.use)
    turn_work.changes(t, result.work_changes)
    turn_work.orders(t, result.work)
    turn_plan.moves(t, [*result.moves, *t.wishes])
    clash = _conflicts(t)
    if t.plan_week:
        _replan(t, "week")
    elif result.replan != "none" or clash:
        _replan(t, result.replan if result.replan != "none" else "week")
    questions.close_known(t.tx, t.now)
    return _finish(t, result)


def save_cards(
    tx: Tx,
    message_id: UUID,
    content: str,
    cards: list[dict[str, Any]],
    speech: str | None = None,
    panels: Sequence[m.Panel] = (),
) -> None:
    tx.run(
        """update messages set content = %(content)s, cards = %(cards)s, speech = %(speech)s,
             panels = %(panels)s, status = 'complete'
           where id = %(id)s and user_id = %(uid)s""",
        {
            "content": content,
            "cards": Jsonb(cards),
            "speech": speech,
            "panels": Jsonb([p.model_dump(mode="json") for p in panels]),
            "id": message_id,
        },
    )


__all__ = ["ApiError", "Result", "Turn", "apply", "save_cards"]
