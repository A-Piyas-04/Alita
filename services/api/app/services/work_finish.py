"""Handing over what came out of a piece of work, or saying that it has to wait."""

from __future__ import annotations

from datetime import datetime, timedelta
from uuid import UUID

from psycopg.types.json import Jsonb

from .. import models as m
from ..ai import gateway, ledger
from ..ai.redact import redact
from ..ai.work_schemas import Verdict
from ..db import Row, Tx, user_tx
from ..engine import steps as order
from ..engine.dates import clock_text, to_local
from ..engine.reminders import Reminder
from ..errors import ApiError
from ..toolbox.base import clip
from ..tools.documents import Format
from . import apply_turn, audit, clock, doing, files, insights, runs, work, world
from .entities import By
from .work_state import Go, Next, Now, as_steps, lock, look, save_run

STALLS = tuple(timedelta(minutes=x) for x in (5, 15, 60, 120, 240))
IN_MESSAGE = 3_500


def stall(go: Go, gone: gateway.AiUnavailable) -> Next:
    """Later is fine: nobody is standing beside her. But not for ever."""
    now = clock.now()
    with go.tx() as tx:
        at = look(tx, go.run_id)
        n = at.run["stalls"]
        if n < len(STALLS):
            until, note = now + STALLS[n], "I can't think clearly right now. I'll go on shortly."
            if gone.out_of_quota:
                until = ledger.resets_at(now) + timedelta(minutes=2)
                note = (
                    "My free thinking for today is used up. "
                    f"I'll go on {_day_and_time(until, now, at.tz)}."
                )
            save_run(tx, go.run_id, stalls=n + 1, status=_resting(at), note=note, resumes_at=until)
            return "wait"
    return finish(go, at, None, "My thinking was out of reach for too long.")


def _resting(at: Now) -> str:
    """A run without a plan still has to be planned when it goes on."""
    return "waiting" if at.steps else "planning"


def _day_and_time(until: datetime, now: datetime, tz: str) -> str:
    same = to_local(until, tz).date() == to_local(now, tz).date()
    return f"{'at' if same else 'tomorrow at'} {clock_text(until, tz)}"


def finish(go: Go, at: Now, said: Verdict | None, why: str) -> Next:
    """Brings it to them. Without the model's words it is a plain account, and a true one."""
    now = clock.now()
    plain = as_steps(at.steps)
    ended = order.outcome(plain, said.complete if said else not why) if plain else "failed"
    counted = f"{sum(s['status'] == 'done' for s in at.steps)} of {len(at.steps)} steps"
    if said is None:
        written = [s for s in at.steps if s["status"] == "done" and s["kind"] == "think"]
        said = Verdict(
            complete=ended == "done",
            headline={"done": "Done", "partly": "Done in part"}.get(ended, "It didn't work out"),
            summary=" ".join([why, f"I finished {counted}." if at.steps else ""]).strip(),
            document=written[-1]["result"] if written else "",
        )
    text = said.summary.strip()
    if not _acted(at):
        text = apply_turn.corrected(text)
    if ended != "done" and said.missing.strip() and said.missing.strip() not in text:
        text = f"{text} {said.missing.strip()}"
    headline = redact(clip(" ".join(said.headline.split()), 160))[0] or at.work["title"]
    text, document = redact(text)[0], redact(said.document.strip())[0]
    with go.tx() as tx:
        run = lock(tx, go.run_id)
        row = work.one(tx, at.work["id"], lock=True)
        if run is None or run["status"] not in work.ALIVE:
            return "over"
        file_id = next((s["file_id"] for s in reversed(at.steps) if s["file_id"]), None)
        if file_id is None and document and _to_keep(row, document):
            file_id = _put_down(tx, row, document)
        if file_id is None and document:
            text = f"{text}\n\n{document}"
        save_run(
            tx,
            go.run_id,
            status=ended,
            headline=headline,
            result=text,
            note=why or None,
            changed=said.changed,
            file_id=file_id,
            finished_at=now,
        )
        over = row["repeats"] == "once" or (
            row["repeats"] == "schedule" and row["next_run_at"] is None
        )
        tx.run(
            """update workflows set runs = runs + 1,
                 status = case when status = 'active' and %(over)s then 'finished' else status end
               where id = %(id)s and user_id = %(uid)s""",
            {"id": row["id"], "over": over},
        )
        run_id = runs.record(
            tx,
            "automation",
            "schedule",
            f"{row['title']}: {headline}",
            status="failed" if ended == "failed" else "done",
            llm_calls=int(run["calls"]) + go.used.calls,
        )
        audit.record(
            tx,
            actor="automation",
            action="work.finish",
            summary=f"“{row['title']}”: {headline}",
            entity_type="work",
            entity_id=row["id"],
            reason=run["because"],
            run_id=run_id,
        )
        news = said.changed or ended != "done" or row["runs"] == 0
        if row["notify"] == "always" or (row["notify"] == "changes" and news):
            _tell(tx, row, go.run_id, headline, text, file_id, now)
    return "over"


def _acted(at: Now) -> bool:
    """Something really went out, so she may say so."""
    known = {t.name: t for t in doing.BUILT_IN} | at.tools
    return any(
        s["status"] == "done"
        and s["tool"]
        and (s["tool"] not in known or known[s["tool"]].risk in ("act", "send"))
        for s in at.steps
    )


def _to_keep(row: Row, document: str) -> bool:
    return row["output"] != "message" or len(document) > IN_MESSAGE


def _put_down(tx: Tx, row: Row, document: str) -> UUID | None:
    by = By("automation", f"What came out of “{row['title']}”")
    links = {"conversation_id": row["conversation_id"]} if row["conversation_id"] else {}
    wanted: Format = "docx" if row["output"] == "message" else row["output"]
    day = f"{to_local(clock.now(), world.profile(tx)['timezone']):%Y-%m-%d}"
    title = row["title"] if row["repeats"] == "once" else f"{row['title']} {day}"
    forms: list[Format] = [wanted, "md"]
    for form in dict.fromkeys(forms):
        try:
            with tx.conn.transaction():
                made = files.make(tx, title, form, document, by, links)
        except ApiError:
            continue  # a spreadsheet without a table in it, for one
        return UUID(str(made["id"]))
    return None


def _tell(
    tx: Tx, row: Row, run_id: str, headline: str, text: str, file_id: UUID | None, now: datetime
) -> None:
    """In the conversation it was asked in, and on their phone."""
    conversation = row["conversation_id"]
    if conversation is None:
        made = tx.one(
            """insert into conversations (user_id, title) values (%(uid)s, %(title)s)
               returning id""",
            {"title": clip(row["title"], 60)},
        )
        assert made is not None
        conversation = made["id"]
        tx.run(
            """update workflows set conversation_id = %(conv)s
               where id = %(id)s and user_id = %(uid)s""",
            {"conv": conversation, "id": row["id"]},
        )
    actions = [m.CardAction(kind="open_work", label="How it went", target=str(row["id"]))]
    if file_id:
        actions.insert(0, m.CardAction(kind="open_file", label="Open", target=str(file_id)))
    card = m.Card(
        type="work", title=row["title"], detail=headline, entity_id=row["id"], actions=actions
    )
    tx.run(
        """insert into messages (user_id, conversation_id, role, content, cards, input_mode,
             created_at)
           values (%(uid)s, %(conv)s, 'alita', %(text)s, %(cards)s, 'proactive',
             clock_timestamp())""",
        {"conv": conversation, "text": text, "cards": Jsonb([card.model_dump(mode="json")])},
    )
    tx.run(
        "update conversations set updated_at = now() where id = %(id)s and user_id = %(uid)s",
        {"id": conversation},
    )
    insights.remind(
        tx,
        now,
        Reminder(
            f"work:{run_id}",
            "work_done",
            row["title"],
            headline,
            now,
            f"/chat?conversation={conversation}",
        ),
    )


def give_up(user_id: UUID, run_id: str) -> None:
    """The queue has tried this slice often enough."""
    with user_tx(user_id) as tx:
        run = lock(tx, run_id)
        if run is None or run["status"] not in work.ALIVE:
            return
        at = look(tx, run_id)
    with gateway.metered() as used:
        finish(Go(user_id, run_id, used), at, None, "Something broke while I was working on it.")
