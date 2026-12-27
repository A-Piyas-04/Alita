"""Remembering, forgetting and learning."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import psycopg

from app.ai.fake import FakeProvider
from app.db import user_tx
from app.jobs import worker
from app.services import learn
from tests.conftest import Person


def test_a_new_conversation_remembers(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {
            "reply": "Noted.",
            "memories": [{"kind": "relationship", "content": "Sister Nadia lives in Sylhet"}],
        }
    )
    a.say("my sister Nadia lives in Sylhet")
    worker.run_due()
    fake.script({"reply": "Sylhet."})
    a.say("tell me about sister Nadia")
    assert "Sister Nadia lives in Sylhet" in fake.prompts[-1]
    kept = a.get("/memories")[0]
    assert kept["source_text"] == "my sister Nadia lives in Sylhet"


def test_correcting_and_forgetting(a: Person, fake: FakeProvider) -> None:
    old = a.post("/memories", {"content": "Lives in Sylhet"})
    worker.run_due()
    fixed = a.patch(f"/memories/{old['id']}", {"content": "Lives in Dhaka"})
    assert fixed["edited_by_user"]
    a.delete(f"/memories/{old['id']}")
    assert a.get("/memories") == []
    fake.script({"reply": "I don't know."})
    a.say("which city Dhaka Sylhet lives")
    assert "Lives in" not in fake.prompts[-1]


def test_the_same_fact_is_kept_once(a: Person, fake: FakeProvider) -> None:
    for _ in range(2):
        fake.script({"reply": "Ok.", "memories": [{"kind": "fact", "content": "Drinks green tea"}]})
        a.say("I drink green tea")
        worker.run_due()
    assert len(a.get("/memories")) == 1


def test_searching_by_word(a: Person) -> None:
    a.post("/memories", {"content": "Allergic to peanuts"})
    a.post("/memories", {"content": "Supports Liverpool"})
    found = a.get("/memories?q=pea")
    assert [m["content"] for m in found] == ["Allergic to peanuts"]


def test_long_conversations_are_summarised(
    a: Person, fake: FakeProvider, sql: psycopg.Connection[Any], at: Callable[..., Any]
) -> None:
    conversation = a.say("message number 0")["conversation_id"]
    for i in range(1, 17):
        a.say(f"message number {i}", conversation_id=conversation)
    worker.run_due()
    row = sql.execute("select * from conversations").fetchone()
    assert row is not None
    assert row["summary"].startswith("Earlier messages")
    a.say("and now?", conversation_id=conversation)
    assert "Earlier messages were about" in fake.prompts[-1]
    assert "message number 0" not in fake.prompts[-1]


def test_estimates_learn_from_reality(a: Person) -> None:
    for i in range(8):
        task = a.post("/tasks", {"title": f"Job {i}", "estimate_minutes": 60})
        a.post(f"/tasks/{task['id']}/complete", {"actual_minutes": 90})
    with user_tx(a.id) as tx:
        learn.run(tx)
        learn.run(tx)
    assert a.get("/me")["estimate_multiplier"] == 1.5
    learned = [m for m in a.get("/memories") if m["kind"] == "behavior"]
    assert any("50% longer" in m["content"] and "8 tasks" in m["content"] for m in learned)
    assert len(learned) == 1


def test_a_corrected_habit_is_left_alone(a: Person) -> None:
    a.post("/memories", {"kind": "behavior", "content": "Work takes about as long as I say"})
    for i in range(8):
        task = a.post("/tasks", {"title": f"Job {i}", "estimate_minutes": 60})
        a.post(f"/tasks/{task['id']}/complete", {"actual_minutes": 90})
    with user_tx(a.id) as tx:
        learn.run(tx)
    assert len(a.get("/memories")) in (1, 2)
    assert any("as long as I say" in m["content"] for m in a.get("/memories"))
