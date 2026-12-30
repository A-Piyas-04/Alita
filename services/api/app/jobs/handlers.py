"""What each background job does. Every one can run twice without doing anything twice."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from pydantic import BaseModel

from ..ai import gateway, prompt
from ..ai.redact import redact
from ..config import get_settings
from ..db import Tx, user_tx
from ..delivery import push
from ..engine.reminders import Reminder
from ..services import (
    briefs,
    chat,
    connections,
    doing,
    files,
    followup,
    happenings,
    insights,
    learn,
    memories,
    questions,
    queue,
    reflect,
    reminding,
    replan,
    research,
    runs,
    work,
    work_finish,
    work_run,
    world,
)

LATE = timedelta(hours=3)
LOOK_AHEAD = timedelta(hours=12)
BEHIND = timedelta(minutes=30)  # a reminder that ran late is still looked up


@dataclass(frozen=True, slots=True)
class Job:
    id: UUID
    user_id: UUID
    type: str
    payload: dict[str, Any]
    run_at: datetime
    attempts: int
    max_attempts: int

    @property
    def last_try(self) -> bool:
        return self.attempts >= self.max_attempts


class Retry(Exception):
    """Try again later, and say why in `last_error`."""


KINDS: dict[str, briefs.Kind] = {
    "brief.morning": "morning",
    "review.evening": "evening",
    "review.weekly": "weekly",
}


def brief(job: Job, now: datetime) -> None:
    kind = KINDS[job.type]
    due = datetime.fromisoformat(job.payload.get("due", now.isoformat()))
    with user_tx(job.user_id) as tx:
        prefs = world.load_prefs(tx)
    if briefs.period(kind, due, prefs) != briefs.period(kind, now, prefs):
        return  # last night's look back makes no sense this morning
    row = briefs.produce(job.user_id, kind, now)
    if row is None or now - due > LATE:
        return
    with user_tx(job.user_id) as tx:
        insights.announce_brief(
            tx, now, job.type, f"{job.type}:{row['period_start']}", row["headline"], row["body"]
        )
    push.flush(job.user_id, now)


def scan(job: Job, now: datetime) -> None:
    with user_tx(job.user_id) as tx:
        work.mend(tx, now)
        told = insights.tell(tx, now, insights.refresh(tx, now))
        w = world.load(tx, now)
        if replan.disturbed(w, now):
            replan.adapt(tx, now, "Something new took time I had planned.")
            w = world.load(tx, now)
        if told is None:
            questions.ask_unprompted(tx, w, now)
        for r in followup.upcoming(tx, w, now, LOOK_AHEAD):
            if r.at > now:
                queue.enqueue(tx, "reminder.fire", r.at, {"key": r.key}, f"reminder:{r.key}")
        if told is not None:
            runs.record(tx, "monitoring", "schedule", f"Told you: {told['title']}")
    push.flush(job.user_id, now)


def remind(job: Job, now: datetime) -> None:
    """The plan may have changed since, so the reminder is looked up again, not trusted."""
    with user_tx(job.user_id) as tx:
        found = _find(tx, job, now)
        if found is not None and found.kind == "check_in":
            followup.ask(tx, now, found)
        elif found is not None:
            insights.remind(tx, now, found)
    push.flush(job.user_id, now)


def _find(tx: Tx, job: Job, now: datetime) -> Reminder | None:
    p = job.payload
    if "reminder_id" in p:
        at = datetime.fromisoformat(p["at"])
        return reminding.ring(tx, p["reminder_id"], at, now, world.load_prefs(tx))
    if "title" in p:
        if "decision_id" in p and not tx.one(
            """select 1 from decisions where id = %(id)s and user_id = %(uid)s
               and status = 'open'""",
            {"id": p["decision_id"]},
        ):
            return None
        return Reminder(
            f"job:{job.id}",
            p.get("kind", "decision_reminder"),
            p["title"],
            p.get("body", ""),
            now,
            p.get("route", "/today"),
            bool(p.get("urgent")),
        )
    w = world.load(tx, now)
    ahead = followup.upcoming(tx, w, now - BEHIND, BEHIND + timedelta(hours=1))
    return next((r for r in ahead if r.key == p.get("key")), None)


def adapt(job: Job, now: datetime) -> None:
    """The user changed their week by hand, so what was planned in it moves along."""
    with user_tx(job.user_id) as tx:
        replan.adapt(tx, now, "Your week changed, so I went over the plan again.", notify=False)


def think(job: Job, now: datetime) -> None:
    reflect.out_loud(job.user_id, now, job.payload.get("why", ""))
    push.flush(job.user_id, now)


def embed(job: Job, now: datetime) -> None:
    with user_tx(job.user_id) as tx:
        rows = memories.pending_embeddings(tx)
    if not rows:
        return
    vectors = gateway.embed_documents([(r["kind"], r["content"]) for r in rows])
    if vectors is None:
        raise Retry("embedding unavailable")
    model = get_settings().gemini_model_embed
    with user_tx(job.user_id) as tx:
        for row, vector in zip(rows, vectors, strict=True):
            memories.store_embedding(tx, row["id"], vector, model)


def read_file(job: Job, now: datetime) -> None:
    if not files.look(job.user_id, job.payload["id"]):
        raise Retry("nobody to read it now")


def act(job: Job, now: datetime) -> None:
    """Somebody wrote it down and was gone before doing it, or while doing it."""
    row = doing.run(job.user_id, job.payload["id"])
    if row["status"] == "running":
        raise Retry("still under way")


def retry_chat(job: Job, now: datetime) -> None:
    with user_tx(job.user_id) as tx:
        row = tx.one(
            "select * from messages where id = %(id)s and user_id = %(uid)s",
            {"id": job.payload["message_id"]},
        )
    if row is None or row["status"] not in ("queued", "processing"):
        return
    try:
        reply = chat.answer(job.user_id, row)
    except gateway.AiUnavailable as exc:
        if exc.out_of_quota:
            with user_tx(job.user_id) as tx:
                later = chat.next_try(now)
                queue.enqueue(
                    tx, "chat.retry", later, job.payload, f"chat:{row['id']}:{later:%Y%m%dT%H%M}"
                )
            return
        raise Retry("model unavailable") from exc
    with user_tx(job.user_id) as tx:
        r = Reminder(
            f"chat:{row['id']}",
            "chat_reply",
            "ALITA answered your message",
            reply["content"][:140],
            now,
            f"/chat?conversation={row['conversation_id']}",
        )
        insights.remind(tx, now, r)
    push.flush(job.user_id, now)


class Summary(BaseModel):
    summary: str


def summarize(job: Job, now: datetime) -> None:
    conversation = job.payload["conversation_id"]
    with user_tx(job.user_id) as tx:
        old = tx.one(
            "select summary from conversations where id = %(id)s and user_id = %(uid)s",
            {"id": conversation},
        )
        rows = tx.all(
            """select m.role, m.content, m.created_at from messages m
               join conversations c on c.id = m.conversation_id
               where c.id = %(id)s and m.user_id = %(uid)s and m.status = 'complete'
                 and (c.summarized_until is null or m.created_at > c.summarized_until)
               order by m.created_at""",
            {"id": conversation},
        )
    # The newest messages go into every prompt as they are, so they stay out of the summary.
    rows = rows[: -chat.KEEP_VERBATIM]
    if old is None or not rows:
        return
    said = "\n".join(
        f"{'User' if r['role'] == 'user' else 'ALITA'}: {r['content'][:600]}" for r in rows
    )
    text = prompt.fill(
        "conversation_summary", {"summary": old["summary"] or "(none yet)", "messages": said}
    )
    try:
        out = gateway.generate("summary", text, Summary)
    except (gateway.AiUnavailable, gateway.BadJson) as exc:
        raise Retry("summary unavailable") from exc
    with user_tx(job.user_id) as tx:
        tx.run(
            """update conversations set summary = %(text)s, summarized_until = %(until)s
               where id = %(id)s and user_id = %(uid)s""",
            {
                "text": redact(out.summary)[0][:2000],
                "until": rows[-1]["created_at"],
                "id": conversation,
            },
        )


def look_up(job: Job, now: datetime) -> None:
    item = job.payload["id"]
    question = research.run(job.user_id, item)
    if question is None:
        return
    with user_tx(job.user_id) as tx:
        r = Reminder(
            f"research:{item}",
            "research_done",
            "I looked that up",
            question[:140],
            now,
            f"/agents/research?item={item}",
        )
        insights.remind(tx, now, r)
    push.flush(job.user_id, now)


def start_work(job: Job, now: datetime) -> None:
    due = datetime.fromisoformat(job.payload["due"])
    with user_tx(job.user_id) as tx:
        work.begin(tx, job.payload["id"], due, now)


def advance_work(job: Job, now: datetime) -> None:
    work_run.advance(job.user_id, job.payload["id"])
    push.flush(job.user_id, now)


def deliver_events(job: Job, now: datetime) -> None:
    with user_tx(job.user_id) as tx:
        happenings.deliver(tx, now)


def give_up(job: Job) -> None:
    """The last attempt failed: leave things in a state the user can understand."""
    if job.type == "research.run":
        research.fail(job.user_id, job.payload["id"])
    if job.type == "work.advance":
        work_finish.give_up(job.user_id, job.payload["id"])
    if job.type == "file.read":
        with user_tx(job.user_id) as tx:
            tx.run(
                """update files set state = 'unreadable', note = 'I couldn''t read it.'
                   where id = %(id)s and user_id = %(uid)s and state = 'waiting'""",
                {"id": job.payload["id"]},
            )
    if job.type == "chat.retry":
        with user_tx(job.user_id) as tx:
            tx.run(
                "update messages set status = 'failed' where id = %(id)s and user_id = %(uid)s",
                {"id": job.payload["message_id"]},
            )


def sync(job: Job, now: datetime) -> None:
    connections.sync(job.user_id, now)


def push_event(job: Job, now: datetime) -> None:
    connections.push(job.user_id, job.payload["event_id"], now)


def learn_estimates(job: Job, now: datetime) -> None:
    with user_tx(job.user_id) as tx:
        learn.run(tx)


def check_receipts(job: Job, now: datetime) -> None:
    push.receipts(job.user_id, job.payload["tickets"])


HANDLERS: dict[str, Callable[[Job, datetime], None]] = {
    "brief.morning": brief,
    "review.evening": brief,
    "review.weekly": brief,
    "signals.scan": scan,
    "reminder.fire": remind,
    "plan.adapt": adapt,
    "team.think": think,
    "memory.embed": embed,
    "file.read": read_file,
    "action.run": act,
    "chat.retry": retry_chat,
    "conversation.summarize": summarize,
    "research.run": look_up,
    "work.start": start_work,
    "work.advance": advance_work,
    "events.deliver": deliver_events,
    "calendar.sync": sync,
    "calendar.push": push_event,
    "learn.estimates": learn_estimates,
    "push.receipts": check_receipts,
}
