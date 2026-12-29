"""Things that used to get lost: long messages, asked-for reminders, the week's review."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from app.ai.fake import FakeProvider
from app.jobs import worker
from app.models import MESSAGE_CHARS
from tests.conftest import Person, dhaka

At = Callable[..., Any]


def test_a_long_message_arrives_whole(a: Person, fake: FakeProvider) -> None:
    text = "word " * (MESSAGE_CHARS // 5 - 2) + "the end"
    fake.script({"reply": "Got it."})
    out = a.say(text)
    assert out["user_message"]["content"] == text
    assert text in fake.prompts[-1]
    refused = a.post("/chat", {"text": "x" * (MESSAGE_CHARS + 1), "client_message_id": str(a.id)},
                     expect=422)  # fmt: skip
    assert refused["error"]["code"] == "invalid"  # told, never cut in silence


def test_many_events_are_all_announced(a: Person, at: At) -> None:
    a.patch("/me", {"max_daily_nudges": 1})
    for hour in (10, 12, 14, 16):
        a.post("/events", {"title": f"Call {hour}", "starts_at": dhaka(11, hour),
                           "ends_at": dhaka(11, hour, 30)})  # fmt: skip
    for minute in range(0, 8 * 60, 5):
        at(minutes=minute)
        worker.run_due()
    told = [n["title"] for n in a.get("/notifications?limit=50")["items"]]
    assert sum(t.startswith("Call ") for t in told) == 4


def test_the_review_of_the_week_is_on_today(a: Person, at: At) -> None:
    a.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    assert a.get("/today")["weekly"] is None
    seen = None
    for hours in range(0, 24 * 8, 2):
        at(hours=hours)
        worker.run_due()
        seen = a.get("/today")["weekly"]
        if seen:
            break
    assert seen and seen["kind"] == "weekly"
    at(hours=hours + 49)
    assert a.get("/today")["weekly"] is None


def test_instructions_for_planning_change_the_plan(a: Person, at: At) -> None:
    task = a.post("/tasks", {"title": "Write the report", "estimate_minutes": 60})
    assert task
    agent = a.patch(
        "/agents/planning", {"extra_instructions": "Nothing before 2pm. Be gentle with me."}
    )
    assert agent["kept_to"] == ["Nothing before 2 PM"]
    at(minutes=1)
    worker.run_due()
    plan = a.post("/planner/replan", {"scope": "today"})
    starts = [x["starts_at"] for x in plan["add"] + plan["move"] if "starts_at" in x]
    starts += [b["starts_at"] for b in a.get("/planner?from=2027-01-11&to=2027-01-12")["blocks"]]
    assert starts and min(starts) >= "2027-01-11T08:00:00Z"
