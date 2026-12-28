"""ALITA thinking on her own. She may rearrange and speak up, never invent, finish or drop."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import psycopg
import pytest

from app.ai.fake import FakeProvider
from app.jobs import worker
from tests.ai.test_team import blocks, view
from tests.conftest import Person, dhaka

Sql = psycopg.Connection[Any]


@pytest.fixture
def ready(a: Person) -> Person:
    a.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    return a


def work(a: Person, title: str, hour: int, day: int = 11) -> dict[str, Any]:
    made = a.post("/tasks", {"title": title, "estimate_minutes": 60})
    out: dict[str, Any] = a.post(
        "/blocks",
        {"task_id": made["id"], "starts_at": dhaka(day, hour), "ends_at": dhaka(day, hour + 1)},
    )
    a.patch(f"/blocks/{out['id']}", {"is_locked": False})
    return out


def last(a: Person) -> Any:
    thread = a.get("/conversations")["items"][0]["id"]
    return a.get(f"/conversations/{thread}/messages")["items"][-1]


def brief(prompt: str) -> dict[str, Any]:
    return {"headline": "One thing decides today", "body": "The report. Everything else can wait."}


def test_the_morning_starts_with_her_own_thinking(
    ready: Person, fake: FakeProvider, at: Callable[..., Any], sql: Sql
) -> None:
    work(ready, "Orders", 19, day=12)
    fake.advice = view
    at(days=1)
    fake.script(
        {
            "reply": "I moved the orders to tomorrow, so tonight stays yours.",
            "moves": [{"id": "B1", "to": "2027-01-13T18:00", "reason": "Two heavy days in a row"}],
            "tasks_create": [{"ref": "N1", "title": "Invented work"}],
            "tasks_update": [{"id": "T1", "status": "done", "user_confirmed": True, "reason": "x"}],
        },
        brief,
    )
    worker.run_due()
    assert len(fake.specialists) == 4
    assert "# NOBODY WROTE ANYTHING\nIt is Tuesday 09:00." in fake.prompts[0]
    assert "I moved the orders to tomorrow" in fake.prompts[1], "the brief knows what follows it"
    message = last(ready)
    assert message["content"] == (
        "Good morning, Sam. One thing decides today. The report. Everything else can wait."
        "\n\nI moved the orders to tomorrow, so tonight stays yours."
    )
    assert [c["title"] for c in message["cards"]] == ["Moved for you", "How I got there"]
    assert message["cards"][0]["undo_activity_id"]
    assert blocks(ready) == ["2027-01-13T12:00:00Z"]
    tasks = ready.get("/tasks")["items"]
    assert [(t["title"], t["status"]) for t in tasks] == [("Orders", "todo")]
    calls = sql.execute("select title from notifications where status = 'sent'").fetchall()
    assert [c["title"] for c in calls if "decides" in c["title"]] == ["One thing decides today"]


def test_nothing_to_say_leaves_no_trace(
    ready: Person, fake: FakeProvider, at: Callable[..., Any]
) -> None:
    fake.advice = view
    at(days=1)
    fake.script({"reply": ""}, brief)
    worker.run_due()
    assert last(ready)["content"].endswith("The report. Everything else can wait.")
    assert last(ready)["cards"] == []


def test_a_day_that_falls_apart_makes_her_think_again_once(
    ready: Person, fake: FakeProvider, at: Callable[..., Any], sql: Sql
) -> None:
    made = [work(ready, title, hour) for title, hour in (("A", 10), ("B", 11), ("C", 12))]
    fake.advice = view
    at(hours=4, minutes=5)
    ready.post(f"/blocks/{made[0]['id']}/check-in", {"how": "missed"})
    assert not sql.execute("select 1 from jobs where type = 'team.think'").fetchall()
    ready.post(f"/blocks/{made[1]['id']}/check-in", {"how": "missed"})
    fake.script({"reply": "Let's call today a half day and start fresh tomorrow."})
    at(hours=4, minutes=10)
    worker.run_due()
    ready.post(f"/blocks/{made[2]['id']}/check-in", {"how": "missed"})
    at(hours=4, minutes=20)
    worker.run_due()
    found = sql.execute(
        "select body from notifications where data->>'kind' = 'thought' and status = 'sent'"
    ).fetchall()
    assert [f["body"] for f in found] == ["Let's call today a half day and start fresh tomorrow."]
    assert "2 things didn't happen" in " ".join(fake.prompts)


def test_without_a_model_the_morning_still_works(
    ready: Person, fake: FakeProvider, at: Callable[..., Any]
) -> None:
    from app.ai.gateway import TemporaryError

    def lost(_: str) -> Any:
        return TemporaryError("503")

    fake.advice = lost
    work(ready, "Orders", 19, day=12)
    at(days=1)
    worker.run_due()
    assert last(ready)["content"].startswith("Good morning, Sam.")


def test_the_evening_asks_about_what_was_never_said(
    ready: Person, fake: FakeProvider, at: Callable[..., Any]
) -> None:
    work(ready, "Audit", 10)
    at(hours=12, minutes=30)
    worker.run_due()
    message = last(ready)
    assert message["content"].startswith("Good evening, Sam.")
    assert [(c["type"], c["title"]) for c in message["cards"]] == [("check_in", "Audit")]
