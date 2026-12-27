"""What ALITA notices, and what one tap does about it."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import psycopg
import pytest

from app.jobs import worker
from tests.conftest import Person, dhaka

At = Callable[..., Any]


@pytest.fixture(autouse=True)
def onboarded(a: Person) -> None:
    """So the hourly look runs."""
    a.patch("/me", {"privacy_acknowledged": True, "onboarded": True})


def notes(a: Person, kind: str) -> list[dict[str, Any]]:
    return [i for i in a.get("/insights") if i["kind"] == kind]


def look(at: At, **when: float) -> None:
    at(**when)
    worker.run_due()


def test_a_deadline_that_cant_work_out(a: Person, at: At) -> None:
    a.post("/events", {"title": "Workshop", "starts_at": dhaka(11, 9), "ends_at": dhaka(11, 20)})
    a.post(
        "/tasks",
        {"title": "Report", "estimate_minutes": 240, "due_at": dhaka(11, 21), "due_kind": "hard"},
    )
    look(at, minutes=2)
    risk = notes(a, "deadline_at_risk")[0]
    assert "Report" in risk["title"] + risk["body"]
    told = a.get("/notifications")["items"]
    assert len(told) == 1
    out = a.post(f"/insights/{risk['id']}/act", {"action": "replan"})
    assert out["proposal"]["unplaced"][0]["title"] == "Report"
    assert notes(a, "deadline_at_risk") == []
    look(at, minutes=70)
    assert len(a.get("/notifications")["items"]) == 1  # once told is told


def test_solved_things_disappear(a: Person, at: At) -> None:
    one = a.post("/events", {"title": "A", "starts_at": dhaka(12, 10), "ends_at": dhaka(12, 12)})
    a.post("/events", {"title": "B", "starts_at": dhaka(12, 11), "ends_at": dhaka(12, 13)})
    look(at, minutes=2)
    assert notes(a, "conflict")
    a.delete(f"/events/{one['id']}")
    look(at, minutes=4)
    assert notes(a, "conflict") == []


def test_an_overdue_promise_is_urgent_and_opens_recovery(a: Person, at: At) -> None:
    task = a.post("/tasks", {"title": "the report", "estimate_minutes": 60})
    a.post(
        "/commitments",
        {
            "title": "the report",
            "counterparty": "Rafi",
            "task_id": task["id"],
            "promised_due_at": dhaka(11, 10),
        },
    )
    look(at, hours=2)
    late = notes(a, "commitment_overdue")[0]
    assert late["severity"] == "urgent"
    out = a.post(f"/insights/{late['id']}/act", {"action": "recover"})
    assert out["approval_id"]
    assert "Rafi" in out["message"]


def test_they_owe_me(a: Person, at: At) -> None:
    a.post(
        "/commitments",
        {
            "title": "the invoice",
            "counterparty": "Nadia",
            "direction": "they_owe",
            "promised_due_at": dhaka(11, 10),
        },
    )
    look(at, days=1, hours=2)
    nudge = notes(a, "follow_up_due")[0]
    out = a.post(f"/insights/{nudge['id']}/act", {"action": "draft"})
    draft = a.get(f"/approvals/{out['approval_id']}")["draft"]
    assert draft["body"].startswith("Hi Nadia, just checking in on the invoice")


def test_people_and_goals_that_went_quiet(a: Person, at: At, sql: psycopg.Connection[Any]) -> None:
    a.post(
        "/people",
        {"name": "Mum", "desired_contact_days": 7, "last_contact_at": "2026-12-20T10:00:00Z"},
    )
    a.post("/goals", {"title": "Learn German"})
    sql.execute("set session_replication_role = replica")
    sql.execute("update goals set created_at = '2026-11-01', updated_at = '2026-11-01'")
    sql.execute("set session_replication_role = default")
    look(at, hours=1)
    due = notes(a, "contact_due")[0]
    assert "Mum" in due["title"]
    assert notes(a, "stale_goal")
    a.post(f"/insights/{due['id']}/act", {"action": "contacted"})
    look(at, hours=2)
    assert notes(a, "contact_due") == []


def test_snoozing_brings_it_back(a: Person, at: At) -> None:
    a.post("/events", {"title": "A", "starts_at": dhaka(13, 10), "ends_at": dhaka(13, 12)})
    a.post("/events", {"title": "B", "starts_at": dhaka(13, 11), "ends_at": dhaka(13, 13)})
    look(at, minutes=2)
    note = notes(a, "conflict")[0]
    a.post(f"/insights/{note['id']}/snooze", {"until": dhaka(11, 12)})
    assert notes(a, "conflict") == []
    a.post(f"/insights/{note['id']}/snooze", {"until": dhaka(10, 12)}, expect=422)
    look(at, hours=4)
    assert notes(a, "conflict")


def test_an_action_has_to_be_offered(a: Person, at: At) -> None:
    a.post("/events", {"title": "A", "starts_at": dhaka(13, 10), "ends_at": dhaka(13, 12)})
    a.post("/events", {"title": "B", "starts_at": dhaka(13, 11), "ends_at": dhaka(13, 13)})
    look(at, minutes=2)
    note = notes(a, "conflict")[0]
    a.post(f"/insights/{note['id']}/act", {"action": "delete_everything"}, expect=422)


def test_a_quiet_agent_stays_quiet(a: Person, at: At) -> None:
    a.patch("/agents/personal_life", {"enabled": False})
    a.post(
        "/people",
        {"name": "Mum", "desired_contact_days": 7, "last_contact_at": "2026-12-20T10:00:00Z"},
    )
    look(at, hours=1)
    assert notes(a, "contact_due") == []


def test_pausing_holds_everything(a: Person, at: At) -> None:
    a.patch("/me", {"proactive_paused_until": dhaka(12, 9)})
    a.post(
        "/commitments",
        {"title": "x", "counterparty": "Rafi", "promised_due_at": dhaka(11, 10)},
    )
    look(at, hours=3)
    assert notes(a, "commitment_overdue")  # it's there to see
    assert a.get("/notifications")["items"] == []  # but nobody was bothered


def test_reading_notifications(a: Person, at: At) -> None:
    a.post(
        "/commitments",
        {"title": "x", "counterparty": "Rafi", "promised_due_at": dhaka(11, 10)},
    )
    look(at, hours=2)
    assert a.get("/today")["unread_notifications"] == 1
    a.post("/notifications/read", {})
    assert a.get("/today")["unread_notifications"] == 0


def test_a_prepared_message_replaces_the_warning(a: Person, at: At) -> None:
    task = a.post("/tasks", {"title": "Slides", "estimate_minutes": 60})
    promise = a.post(
        "/commitments",
        {
            "title": "Slides",
            "counterparty": "Farhan",
            "task_id": task["id"],
            "promised_due_at": dhaka(10, 18),
        },
    )
    look(at, minutes=2)
    assert [i["entity_id"] for i in a.get("/today")["attention"]] == [promise["id"]]
    a.post(f"/commitments/{promise['id']}/recover", {})
    today = a.get("/today")
    assert [p["title"] for p in today["approvals"]] == ["Message to Farhan"]
    assert today["attention"] == []


def test_today_in_one_call(a: Person, at: At) -> None:
    a.post("/events", {"title": "Dentist", "starts_at": dhaka(11, 14), "ends_at": dhaka(11, 15)})
    task = a.post("/tasks", {"title": "Report", "estimate_minutes": 60})
    a.post("/blocks", {"task_id": task["id"], "starts_at": dhaka(11, 11)})
    today = a.get("/today")
    assert today["greeting"] == "Good morning"
    assert today["name"] == "Sam"
    assert [n["title"] for n in today["next"]] == ["Report", "Dentist"]
    assert today["usable_minutes"] > today["free_minutes"] > 0
