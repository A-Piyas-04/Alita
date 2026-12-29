"""The part of a turn that is about the person: who they are, their week, and what to ask next."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import replace
from datetime import datetime, time, timedelta
from typing import TYPE_CHECKING, Any

from .. import models as m
from ..ai.schemas import Answered, Ask, CheckIn, ProfileChange, SettingsChange, WeekChange
from ..db import Row
from ..engine.curiosity import Gap
from ..engine.dates import BadDate, days_text, minutes_text, parse_local
from ..engine.effort import goes_on, remaining
from ..engine.policy import Facts, Op, decide
from ..errors import ApiError
from . import account, approvals, entities, followup, profile_changes, questions, rhythms, world
from .approvals import line

if TYPE_CHECKING:
    from .apply_turn import Turn

LONGEST_FOCUS = timedelta(hours=24)
MOST = {"new": 3, "learning": 2, "known": 1}
ECHO = 0.4  # two questions in one breath that share this much are the same question
DECIDES = 90  # who they are and when they work: without it every plan is a guess
TAKES = {"own": "only this work", "any": "open for anything", "none": "kept free"}
BUSY = "busy there, so nothing is planned"
LABELS = {
    "follow_up": "Checking in",
    "sleep_start": "Asleep from",
    "sleep_end": "Up at",
    "quiet_start": "Quiet from",
    "quiet_end": "Quiet until",
    "briefing_time": "Morning brief",
    "answers": "Answers",
    "tone": "Tone",
    "pushback": "When I disagree",
    "focus_until": "Focus until",
}
STYLE = ("answers", "tone", "pushback")
SENTENCE = re.compile(r"[^.!?\n]+[.!?]*\s*")


# ---------------------------------------------------------------- who they are
def profile(t: Turn, items: Sequence[ProfileChange]) -> None:
    for item in items:
        agent = profile_changes.OWNER[item.kind]
        if not t.is_on(agent):
            continue
        handle = t.ctx.handles.find(item.id, approvals.PROFILE_KINDS[item.kind])
        said = item.evidence.strip().strip('“”"')
        try:
            q = profile_changes.question(t.tx, item, handle, f"You said: “{said}”")
        except profile_changes.Missing as exc:
            t.missing(exc.label)
            continue
        if q is None:
            continue
        payload = {**q.payload, "area_id": t.area_id(item.area)}
        facts = Facts(user_stated=item.user_said, adds=payload["change"] == "add")
        if decide(Op.PROFILE_CHANGE, t.autonomy, facts) == "auto":
            done = approvals.change_profile(t.tx, payload, {}, t.by(agent, f"You said: “{said}”"))
            t.did_it(agent, f"added “{payload['title']}” to your life")
            t.card(
                "profile",
                payload["title"],
                f"Added to your {WHERE[item.kind]}",
                undo_activity_id=done.activity_id,
            )
            continue
        t.by(agent)
        t.ask(
            agent=agent,
            action_type="profile.change",
            title=q.title,
            why=q.why,
            payload=payload,
        )


WHERE = {
    "responsibility": "roles",
    "goal": "goals",
    "project": "projects",
    "person": "people",
    "habit": "habits",
    "life_area": "life areas",
}


def role_id(t: Turn, name: str | None) -> str | None:
    """A handle or a title, including a role that was added a moment ago in this same turn."""
    if not name or not name.strip():
        return None
    known = t.ctx.handles.find(name, "responsibility")
    if known:
        return known
    row = t.tx.one(
        """select id from responsibilities where user_id = %(uid)s and status = 'active'
             and (lower(title) = lower(%(name)s) or lower(title) like lower(%(name)s) || ' %%'
               or lower(%(name)s) like lower(title) || ' %%')
           order by (lower(title) = lower(%(name)s)) desc, created_at limit 1""",
        {"name": name.strip()},
    )
    return str(row["id"]) if row else None


# ---------------------------------------------------------------- their week
def week(t: Turn, items: Sequence[WeekChange]) -> None:
    for item in items:
        _week_item(t, item)


def _used(values: dict[str, Any]) -> str:
    busy = values["takes"] == "none" and values["responsibility_id"]
    return BUSY if busy else TAKES[values["takes"]]


def _times(values: dict[str, Any]) -> str:
    return f"{days_text(values['days'])} {values['starts']:%H:%M}–{values['ends']:%H:%M}"


def _week_item(t: Turn, item: WeekChange) -> None:
    rhythm_id = t.ctx.handles.find(item.id, "rhythm")
    current = entities.get(t.tx, "rhythm", rhythm_id) if rhythm_id else None
    if item.remove:
        if current is not None:
            _remove(t, item, current)
        return
    values = _values(t, item, current)
    if values is None:
        return
    if current and all(str(current[k]) == str(v) for k, v in values.items()):
        return
    title = str(values["title"])
    before = _times(current) if current else None
    lines = [line(title, before, f"{_times(values)}, {_used(values)}")]

    def run() -> None:
        by = t.by("planning", "You told me about your week")
        if current is None:
            _, activity = entities.create(
                t.tx, "rhythm", {**values, "source": "chat"}, by, f'Added "{title}" to your week'
            )
        else:
            _, changed = entities.update(
                t.tx, "rhythm", current["id"], values, by, f'Changed "{title}" in your week'
            )
            if changed is None:
                return
            activity = changed
        t.did_it("planning", f"put “{title}” in your week")
        t.plan_week = True
        t.card(
            "week",
            title,
            f"{_times(values)}, {_used(values)}",
            actions=[m.CardAction(kind="open_week", label="See my week")],
            undo_activity_id=activity,
        )

    _settle(t, item, title, "Change your week", lines, values, current, run)


def _values(t: Turn, item: WeekChange, current: Row | None) -> dict[str, Any] | None:
    base: Row = current or {}
    starts = time.fromisoformat(item.start) if item.start else base.get("starts")
    ends = time.fromisoformat(item.end) if item.end else base.get("ends")
    if ends == time(23, 59):
        ends = time(0)  # "until midnight", the way a model writes it
    days = sorted(set(item.days)) or base.get("days")
    title = item.title.strip()[:120] or base.get("title")
    if not (starts and ends and days and title):
        return None  # half a time is a question, and the model is told to ask it
    theirs = item.takes in ("own", "busy")
    role = role_id(t, item.role) or (base.get("responsibility_id") if theirs else None)
    if theirs and role is None:
        role = role_id(t, title) or _new_role(t, item.role or title, item.user_said)
    values = {
        "title": title,
        "days": days,
        "starts": starts,
        "ends": ends,
        "takes": "none" if item.takes == "busy" else "any" if theirs and not role else item.takes,
        "responsibility_id": role if theirs else None,
    }
    if current is None and _is_there(t, values):
        return None
    try:
        return rhythms.check(t.tx, values, current)
    except ApiError as exc:
        t.note(exc.message)
        return None


def _is_there(t: Turn, values: dict[str, Any]) -> bool:
    return bool(
        t.tx.one(
            """select 1 from rhythms where user_id = %(uid)s and active and days = %(days)s
                 and starts = %(starts)s and ends = %(ends)s and takes = %(takes)s
                 and responsibility_id is not distinct from %(responsibility_id)s::uuid""",
            values,
        )
    )


def _new_role(t: Turn, title: str, said: bool) -> str | None:
    """Hours for a job nobody mentioned yet: then the job exists."""
    if not said:
        return None
    by = t.by("memory", "You told me about your week")
    row, activity = entities.create(t.tx, "responsibility", {"title": title.strip()[:300]}, by)
    t.did_it("memory", f"added “{row['title']}” to your life")
    t.card("profile", row["title"], "Added to your roles", undo_activity_id=activity)
    return str(row["id"])


def _remove(t: Turn, item: WeekChange, current: Row) -> None:
    title = current["title"]

    def run() -> None:
        activity = entities.delete(
            t.tx, "rhythm", current["id"], t.by("planning", "You told me about your week")
        )
        t.did_it("planning", f"took “{title}” out of your week")
        t.plan_week = True
        t.card("week", title, "No longer in your week", undo_activity_id=activity)

    lines = [line(title, _times(current), "removed")]
    _settle(t, item, title, "Take it out of your week", lines, None, current, run)


def _settle(
    t: Turn,
    item: WeekChange,
    title: str,
    verb: str,
    lines: list[dict[str, Any]],
    values: dict[str, Any] | None,
    current: Row | None,
    run: Any,
) -> None:
    if decide(Op.WEEK_CHANGE, t.autonomy, Facts(user_stated=item.user_said)) == "auto":
        run()
        return
    plain = {k: v.isoformat() if isinstance(v, time) else v for k, v in (values or {}).items()}
    t.by("planning")
    t.ask(
        agent="planning",
        action_type="week.change",
        title=f"{verb}: “{title}”",
        why="It looks like this from what you told me. Is that right?",
        payload={
            "id": str(current["id"]) if current else None,
            "values": {k: str(v) if k == "responsibility_id" and v else v for k, v in plain.items()}
            if values
            else None,
            "lines": lines,
        },
    )


# ---------------------------------------------------------------- how ALITA behaves
def settings(t: Turn, change: SettingsChange | None) -> None:
    if change is None:
        return
    values: dict[str, Any] = change.model_dump(exclude_none=True)
    if not values:
        return
    if "focus_until" in values:
        values["focus_until"] = _focus(t, values["focus_until"])
    style = {k: values.pop(k) for k in STYLE if k in values}
    patch = m.ProfilePatch(**values, **({"style": m.Style(**style)} if style else {}))
    before = account.current(t.tx, [*values, "style"])
    after = account.update(t.tx, patch, t.now)
    before, after = {**before, **before["style"]}, {**after, **after["style"]}
    lines = [
        m.CardLine(label=LABELS[k], before=_said(t, before.get(k)), after=_said(t, after.get(k)))
        for k in (*values, *style)
        if before.get(k) != after.get(k)
    ]
    if not lines:
        return
    t.by("automation", "You asked in chat")
    t.did_it("automation", "changed your settings")
    t.card(
        "settings",
        "Settings changed",
        None,
        lines=lines,
        actions=[m.CardAction(kind="open_settings", label="Open settings")],
    )


def _focus(t: Turn, text: str) -> datetime | None:
    """Until when to leave them alone. A moment that is over ends it."""
    try:
        until = parse_local(text, t.prefs.tz)
    except BadDate:
        return None
    return until if t.now < until <= t.now + LONGEST_FOCUS else None


def _said(t: Turn, value: Any) -> str | None:
    if isinstance(value, datetime):
        return t.when(value) if value > t.now else None
    return f"{value:%H:%M}" if isinstance(value, time) else value and str(value)


# ---------------------------------------------------------------- asking and hearing
def answers(t: Turn, items: Sequence[Answered]) -> None:
    for item in items:
        question_id = t.ctx.handles.find(item.id, "question")
        if question_id:
            questions.settle(t.tx, question_id, "answered", t.now, item.answer, t.message_id)
        topic = t.ctx.handles.find(item.id, "gap")
        if topic and topic in t.ctx.gaps:
            # Answered before it was asked. Writing it down keeps it from being asked.
            row = questions.ask(t.tx, t.ctx.gaps[topic], t.now, t.reply_id)
            questions.settle(t.tx, row["id"], "answered", t.now, item.answer, t.message_id)


def check_ins(t: Turn, items: Sequence[CheckIn]) -> None:
    """They said how planned work went, in their own words. Each part settles its own block."""
    for item in items:
        block_id = t.ctx.handles.find(item.id, "block")
        if block_id is None:
            continue
        if item.how == "progress" and item.minutes:
            row = entities.get(t.tx, "block", block_id)
            if row["status"] == "planned" and row["task_id"]:
                worked(t, str(row["task_id"]), item.minutes)
                continue
        try:
            task = followup.settle(
                t.tx, block_id, item.how, t.now, t.by("planning", "You told me how it went")
            )
        except ApiError:
            continue  # it moved, or this was said before
        words = {"finished": "finished", "progress": "worked on", "missed": "didn't get to"}
        t.did_it("planning", f"noted that you {words[item.how]} “{task['title']}”")
        block = entities.get(t.tx, "block", block_id)
        t.card("check_in", str(task["title"]), None, entity_id=block["id"])
        t.plan_week = t.plan_week or item.how != "finished"


def worked(t: Turn, task_id: str, minutes: int) -> None:
    """An hour here, half an hour there. Said once, so it counts once."""
    if task_id in t.worked_on:
        return
    t.worked_on.add(task_id)
    by = t.by("planning", "You told me how it went")
    activity = followup.worked(t.tx, task_id, minutes, t.now, by)
    task = world.load(t.tx, t.now).task(task_id)
    if task is None:
        return
    left = "" if goes_on(task) else f", about {minutes_text(remaining(task, t.prefs))} to go"
    t.did_it("planning", f"noted {minutes_text(minutes)} on “{task.title}”")
    t.card(
        "task_updated",
        task.title,
        f"{minutes_text(minutes)} done{left}",
        entity_id=task_id,
        undo_activity_id=activity,
    )
    t.plan_week = True


def wonder(t: Turn, items: Sequence[Ask], weighing: bool) -> list[str]:
    """Writes her questions down and shows them as cards. Returns what she asks."""
    most = max(MOST[t.ctx.familiarity], 2 if weighing else 1)
    asked: list[str] = []
    for gap in _next(t, items):
        if len(asked) >= most or any(questions.alike(gap.question, a) for a in asked):
            continue
        if questions.just_asked(t.tx, gap.topic, gap.question, t.now):
            continue
        row = questions.ask(t.tx, gap, t.now, t.reply_id)
        t.cards.append(questions.card(row).model_dump(mode="json"))
        asked.append(gap.question)
    return asked


def _next(t: Turn, items: Sequence[Ask]) -> list[Gap]:
    """Her own questions, judged by what is known now that the message has been acted on.

    She wrote them before that. What it answered is no longer asked, and what it opened up, like a
    new job without hours, comes before anything that mattered less.
    """
    left, _ = questions.worth_asking(t.tx, world.load(t.tx, t.now), t.now)
    unknown = {g.topic for g in left}
    mine = []
    for item in items:
        text = " ".join(item.question.split())
        gap = _gap(t, item, text) if len(text) > 2 else None
        if gap and (gap.topic in unknown or gap.topic not in t.ctx.gaps):
            mine.append(gap)
    new = next((g for g in left if g.topic not in t.ctx.gaps and g.weight >= DECIDES), None)
    if new is None:
        return mine
    for i, g in enumerate(mine):
        if g.weight == 0 and g.entity_id is None:
            # In her own words, about this conversation: then it is this question, better put.
            mine[i] = replace(new, question=g.question, why=g.why or new.why, options=g.options)
            return mine
    return [new, *(g for g in mine if g.weight >= new.weight)]


def _gap(t: Turn, item: Ask, text: str) -> Gap | None:
    """What a question of the model's is about, so it is remembered under the right name."""
    options = tuple(o.strip() for o in item.options if o.strip())[:5]
    options = options if len(options) > 1 else ()
    why = " ".join((item.why or "").split())[:200]
    topic = t.ctx.handles.find(item.about, "gap")
    if topic and topic in t.ctx.gaps:
        known = t.ctx.gaps[topic]
        return Gap(
            topic,
            text,
            why or known.why,
            options or (known.options if questions.alike(text, known.question) else ()),
            known.weight,
            known.agent,
            known.entity_type,
            known.entity_id,
        )
    open_id = t.ctx.handles.find(item.about, "question")
    if open_id:
        row = questions.one(t.tx, open_id)
        if row["status"] != "open":
            return None
        return Gap(row["topic"], text, why, options, 0, row["agent"])
    if questions.asked_before(t.tx, text, t.now):
        return None
    task = t.task_id(item.about)
    words = "-".join(re.findall(r"\w+", text.lower())[:12])
    return Gap(
        f"asked:{words}"[:200],
        text,
        why,
        options,
        0,
        "planning" if task else "memory",
        "task" if task else None,
        task,
    )


def without(reply: str, asked: Sequence[str]) -> str:
    """The questions have their own place under the reply, so the reply doesn't repeat them."""
    kept = [
        s
        for s in SENTENCE.findall(reply) or [reply]
        if not (s.strip().endswith("?") and any(questions.alike(s, a, ECHO) for a in asked))
    ]
    return "".join(kept).strip() or reply
