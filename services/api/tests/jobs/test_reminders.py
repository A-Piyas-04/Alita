"""A reminder the user set rings once, at its time, whatever else is going on."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import pytest

from app.jobs import worker
from tests.conftest import Person, dhaka


@pytest.fixture
def ready(a: Person) -> Person:
    a.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    return a


def rung(p: Person) -> list[str]:
    return [
        n["title"] for n in p.get("/notifications")["items"] if n["data"].get("kind") == "reminder"
    ]


def test_it_rings_at_its_time_even_in_quiet_hours_and_focus(
    ready: Person, at: Callable[..., Any]
) -> None:
    ready.patch("/me", {"focus_until": dhaka(12, 9), "max_daily_nudges": 0})
    ready.post("/own-reminders", {"title": "Call the bank", "at": dhaka(11, 23)})
    at(hours=13, minutes=59)
    worker.run_due()
    assert rung(ready) == []
    at(hours=14)
    worker.run_due()
    assert rung(ready) == ["Call the bank"]
    worker.run_due()
    assert rung(ready) == ["Call the bank"]
    assert ready.get("/own-reminders") == []


def test_a_repeated_one_comes_back_the_next_day(ready: Person, at: Callable[..., Any]) -> None:
    ready.post("/own-reminders", {"title": "Pills", "at": dhaka(11, 10), "repeats": "daily"})
    at(hours=1)
    worker.run_due()
    [r] = ready.get("/own-reminders")
    assert r["at"] == "2027-01-12T04:00:00Z"
    at(days=1, hours=1)
    worker.run_due()
    assert rung(ready) == ["Pills", "Pills"]


def test_moved_or_cancelled_it_doesnt_ring_at_the_old_time(
    ready: Person, at: Callable[..., Any]
) -> None:
    moved = ready.post("/own-reminders", {"title": "Moved", "at": dhaka(11, 10)})
    gone = ready.post("/own-reminders", {"title": "Gone", "at": dhaka(11, 10)})
    ready.patch(f"/own-reminders/{moved['id']}", {"at": dhaka(11, 12)})
    done = ready.delete(f"/own-reminders/{gone['id']}")
    at(hours=1)
    worker.run_due()
    assert rung(ready) == []
    at(hours=2)
    ready.post(f"/activity/{done['activity_id']}/undo")  # back, but its time has passed
    at(hours=3)
    worker.run_due()
    assert set(rung(ready)) == {"Moved", "Gone"}


def test_focus_holds_back_what_can_wait(ready: Person, at: Callable[..., Any]) -> None:
    ready.patch("/me", {"focus_until": dhaka(11, 12)})
    ready.post("/tasks", {"title": "Invoice", "due_at": dhaka(13, 10), "estimate_minutes": 60})
    at(minutes=5)
    worker.run_due()
    assert ready.get("/notifications")["items"] == []


def test_talking_it_through_starts_a_conversation(
    ready: Person, sql: Any, at: Callable[..., Any]
) -> None:
    task = ready.post("/tasks", {"title": "Blog redesign"})
    sql.execute("update tasks set postponed_count = 4 where id = %s", (task["id"],))
    at(minutes=5)
    worker.run_due()
    [insight] = [i for i in ready.get("/today")["attention"] if i["kind"] == "postponed"]
    out = ready.post(f"/insights/{insight['id']}/act", {"action": "talk"})
    assert out["prompt"] == (
        "I keep putting off “Blog redesign”. Help me make it smaller, or tell me to let it go."
    )
