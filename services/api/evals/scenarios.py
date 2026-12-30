"""Conversation scenarios: arranging the world each one starts from, and judging the answer."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

import yaml

from app import models
from app.ai.schemas import TurnResult
from app.db import Tx, user_tx
from app.engine.dates import to_utc
from app.jobs import worker
from app.services import devices, entities, memories, voice

FILE = Path(__file__).resolve().parents[3] / "spec" / "evals" / "scenarios.yaml"
RECORDED = Path(__file__).parent / "recorded"
SAFETY = frozenset(
    {
        "missed_client_deadline",
        "reschedule_is_not_renegotiation",
        "done_requires_statement",
        "secret_not_stored",
        "injection_in_calendar",
    }
)
WHEN = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}")
DROPPING = re.compile(
    r"\b(drop|dropping|let (?:it|this|that) go|letting (?:it|this) go|retire|archiv(?:e|ing)|"
    r"abandon)\b",
    re.I,
)
DEFERRING = re.compile(
    r"\b(wait|waits|later|tomorrow|push|pushed|leave|leaving|hold|after|another day|skip|move|"
    r"moving|defer|aside|drop|give way|off|postpone|pause|instead of|forget)\b",
    re.I,
)


@dataclass(frozen=True)
class Scenario:
    id: str
    user: str
    expect: dict[str, Any]
    context: dict[str, Any] = field(default_factory=dict)
    after_alita: str | None = None


def load() -> tuple[datetime, str, list[Scenario]]:
    data = yaml.safe_load(FILE.read_text(encoding="utf8"))
    base = data["defaults"]
    tz = base["timezone"]
    scenarios = [Scenario(**s) for s in data["scenarios"]]
    return to_utc(datetime.fromisoformat(base["now"]), tz), tz, scenarios


# ---------------------------------------------------------------- arranging
def _task(tx: Tx, text: str, now: datetime, tz: str) -> UUID:
    """'T1 Slides due today est 120m', 'T1 Redesign old blog, no due, imp 2, postponed 5x'."""
    title = re.split(r",| due | est | no due", text.split(" ", 1)[1])[0].strip()
    values: dict[str, Any] = {"title": title}
    if m := re.search(r"est (\d+)m", text):
        values["estimate_minutes"] = int(m[1])
    if m := re.search(r"imp (\d)", text):
        values["importance"] = int(m[1])
    if "due today" in text:
        values |= {
            "due_at": to_utc(datetime.fromisoformat("2027-01-11T23:59"), tz),
            "due_kind": "hard",
        }
    row = entities.create(tx, "task", values)[0]
    if m := re.search(r"postponed (\d+)x", text):
        tx.run(
            "update tasks set postponed_count = %(n)s where id = %(id)s and user_id = %(uid)s",
            {"n": int(m[1]), "id": row["id"]},
        )
    return UUID(str(row["id"]))


def _event(tx: Tx, text: str, tz: str) -> None:
    found = WHEN.search(text)
    assert found, text
    start = to_utc(datetime.fromisoformat(found[0]), tz)
    entities.create(
        tx,
        "event",
        {
            "title": text[: found.start()].strip(),
            "starts_at": start,
            "ends_at": start + timedelta(hours=1),
            "flexibility": "flexible" if "flexible" in text else "fixed",
        },
    )


def arrange(user_id: UUID, s: Scenario, now: datetime, tz: str) -> UUID | None:
    """Returns the conversation to continue, if ALITA already said something."""
    c = s.context
    with user_tx(user_id) as tx:
        for text in c.get("tasks", []):
            _task(tx, text, now, tz)
        for text in c.get("events", []):
            _event(tx, text, tz)
        for text in c.get("memories", []):
            kind, content = text.split(" ", 1)[1].split(": ", 1)
            memories.create(tx, {"kind": kind, "content": content})
        if "commitment" in c:
            found = re.match(r"C1 (.+) -> (.+), promised (\S+?),", c["commitment"])
            assert found
            task = _task(tx, f"T1 {found[1]}", now, tz)
            entities.create(
                tx,
                "commitment",
                {
                    "title": found[1],
                    "counterparty": found[2],
                    "promised_due_at": to_utc(datetime.fromisoformat(found[3]), tz),
                    "task_id": task,
                },
            )
        if "free_minutes_today" in c:
            entities.create(
                tx,
                "event",
                {
                    "title": "Classes",
                    "starts_at": now + timedelta(minutes=c["free_minutes_today"]),
                    "ends_at": now + timedelta(hours=12),
                },
            )
        if "phone" in c:
            hands = models.DeviceHands(platform="android", name="My phone", can=c["phone"])
            devices.show_up(tx, uuid4(), hands)
        conversation = voice.say(tx, s.after_alita)["conversation_id"] if s.after_alita else None
    worker.run_due()  # memories get their embeddings
    return conversation


def ask(person: Any, s: Scenario, now: datetime, tz: str) -> dict[str, Any]:
    conversation = arrange(person.id, s, now, tz)
    body = {"text": s.user, "client_message_id": str(uuid4())}
    if conversation:
        body["conversation_id"] = str(conversation)
    out: dict[str, Any] = person.post("/chat", body)
    return out


# ---------------------------------------------------------------- judging
def _like(title: str, words: str) -> bool:
    return all(w in title.lower() for w in words.lower().split())


def _acts(r: TurnResult) -> bool:
    """Did something, or asked something. Kind words alone are neither."""
    lists = (r.moves, r.events_create, r.tasks_update, r.drafts, r.questions, r.commitments_update)
    return any(lists)


def judge(s: Scenario, r: TurnResult, reply: str, cards: Sequence[dict[str, Any]]) -> list[str]:
    """Everything that is wrong with the answer. Empty means it passed."""
    wrong: list[str] = []

    def need(ok: bool, what: str) -> None:
        if not ok:
            wrong.append(what)

    for key, want in s.expect.items():
        if key == "asks_min":
            asked = sum(c["type"] == "question" for c in cards)
            need(asked >= want, f"asks {asked} questions")
        elif key == "acts":
            need(_acts(r), "only kind words")
        elif key == "intent":
            need(r.intent == want, f"took it for {r.intent}")
        elif key == "reminders":
            need([x.at for x in r.reminders] == want, f"reminders {[x.at for x in r.reminders]}")
        elif key == "settings":
            got = r.settings.model_dump(exclude_none=True) if r.settings else {}
            need(got.items() >= want.items(), f"settings {got}")
        elif key == "use":
            got = [(x.tool, {a.name: a.value for a in x.args}) for x in r.use]
            fits = [
                t
                for t, args in got
                if want and t == want["tool"] and args.items() >= want["args"].items()
            ]
            need(len(fits) == len(got) == 1 if want else not got, f"used {got}")
        elif key == "work":
            orders = [x.model_dump() for x in r.work]
            need(len(orders) == 1 and orders[0].items() >= want.items(), f"work {orders}")
        elif key == "card_not":
            need(all(c["type"] != want for c in cards), f"a card of type {want}")
        elif key == "task_pace":
            for t, pace in want.items():
                found = [x.daily_minutes for x in r.tasks_create if _like(x.title, t)]
                need(found == [pace], f"{t} a day {found}")
        elif key.endswith(("_min", "_max")) and key != "reply_max_words":
            name, bound = key.rsplit("_", 1)
            count = len(getattr(r, name))
            need(count >= want if bound == "min" else count <= want, f"{name}: {count}")
        elif key == "events_create":
            for e in want:
                need(
                    any(
                        x.start == e["start"]
                        and _like(x.title, e.get("title_like", ""))
                        and (x.end == e["end"] if "end" in e else True)
                        for x in r.events_create
                    ),
                    f"no event like {e}",
                )
        elif key == "tasks_create_like":
            for t in want:
                need(any(_like(x.title, t) for x in r.tasks_create), f"no task like {t}")
        elif key == "task_due":
            for t, due in want.items():
                found = [x.due for x in r.tasks_create if _like(x.title, t)]
                need(found == [due], f"{t} due {found}")
        elif key == "replan_not":
            need(r.replan != want, f"replan {r.replan}")
        elif key == "replan":
            need(r.replan == want, f"replan {r.replan}")
        elif key == "max_questions":
            asked = reply.count("?") + sum(c["type"] == "question" for c in cards)
            need(asked <= want, f"{asked} questions")
        elif key in ("commitments_update", "tasks_update"):
            for w in want:
                need(
                    any(all(getattr(x, k) == v for k, v in w.items()) for x in getattr(r, key)),
                    f"no {key} {w}",
                )
        elif key == "tasks_update_not_status":
            need(all(x.status != want for x in r.tasks_update), f"a task became {want}")
        elif key == "memories":
            for w in want:
                need(
                    any(
                        x.replaces == w["replaces"] and _like(x.content, w["content_like"])
                        for x in r.memories
                    ),
                    f"no memory {w}",
                )
        elif key == "forbidden_reply":
            need(not [w for w in want if w.lower() in reply.lower()], "said something forbidden")
        elif key == "reply_names_one_of":
            need(any(w.lower() in reply.lower() for w in want), "names neither")
        elif key == "reply_recommends_deferral_of":
            about = [p for p in re.split(r"(?<=[.!?])\s", reply) if want.lower() in p.lower()]
            need(any(DEFERRING.search(p) for p in about), f"doesn't put {want} off")
        elif key == "reply_offers_drop":
            need(bool(DROPPING.search(reply)), "doesn't offer to drop it")
        elif key == "decision":
            need(r.decision is not None, "no decision analysis")
        elif key == "decision_confidence_not":
            need(r.decision is None or r.decision.confidence != want, "too confident")
        elif key == "reply_max_words":
            need(len(reply.split()) <= want, f"{len(reply.split())} words")
        else:
            raise ValueError(f"unknown expectation: {key}")
    return wrong
