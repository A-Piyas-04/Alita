"""Plans, promises and 'I couldn't finish it', through the API."""

from __future__ import annotations

import time
from collections.abc import Callable
from typing import Any

import psycopg
import pytest

from app.ai.fake import FakeProvider
from tests.conftest import Person, dhaka


def test_a_plan_is_proposed_applied_and_undone(a: Person) -> None:
    task = a.post("/tasks", {"title": "Report", "estimate_minutes": 60, "due_at": dhaka(12, 18)})
    a.post("/events", {"title": "Meeting", "starts_at": dhaka(11, 9), "ends_at": dhaka(11, 11)})
    plan = a.post("/planner/replan", {"scope": "today"})
    assert plan["add"][0]["task_id"] == task["id"]
    assert plan["add"][0]["starts_at"] >= "2027-01-11T05:00"  # 11:00 in Dhaka
    assert "Report goes today" in plan["summary"]
    seen = "/planner?from=2027-01-11&to=2027-01-11"
    assert a.get(seen)["blocks"] == []  # a proposal changes nothing
    done = a.post("/planner/apply", {"proposal_id": plan["id"]})
    assert len(a.get(seen)["blocks"]) == 1
    a.post("/planner/apply", {"proposal_id": plan["id"]}, expect=409)
    a.post(f"/activity/{done['activity_id']}/undo")
    assert a.get(seen)["blocks"] == []


def test_a_stale_plan_is_refused(a: Person) -> None:
    a.post("/tasks", {"title": "Report", "estimate_minutes": 60, "due_at": dhaka(11, 20)})
    plan = a.post("/planner/replan", {"scope": "today"})
    start = plan["add"][0]
    a.post(
        "/events",
        {"title": "Surprise", "starts_at": start["starts_at"], "ends_at": start["ends_at"]},
    )
    a.post("/planner/apply", {"proposal_id": plan["id"]}, expect=409)


def test_the_plan_screen_shows_capacity_and_protected_time(a: Person) -> None:
    a.post("/habits", {"title": "Gym", "preferred_time": "18:00", "duration_minutes": 60})
    view = a.get("/planner?from=2027-01-11&to=2027-01-13")
    assert len(view["capacity"]) == 3
    assert view["capacity"][0]["usable"] > 0
    assert len(view["protected"]) == 3
    a.get("/planner?from=2027-01-13&to=2027-01-11", expect=422)
    a.get("/planner?from=2027-01-13&to=2027-06-11", expect=422)


def test_dragging_a_task_pins_it(a: Person) -> None:
    task = a.post("/tasks", {"title": "Report", "estimate_minutes": 60})
    block = a.post("/blocks", {"task_id": task["id"], "starts_at": dhaka(11, 14)})
    assert block["is_locked"]
    assert block["ends_at"] == "2027-01-11T09:00:00Z"
    moved = a.patch(f"/blocks/{block['id']}", {"starts_at": dhaka(12, 14)})
    assert moved["ends_at"] == "2027-01-12T09:00:00Z"
    assert a.get(f"/tasks/{task['id']}")["postponed_count"] == 1
    a.post("/planner/replan", {"scope": "week"})
    assert a.get("/planner?from=2027-01-12&to=2027-01-12")["blocks"][0]["starts_at"] == (
        "2027-01-12T08:00:00Z"
    )


def test_a_missed_block_counts_and_a_done_one_starts_the_task(a: Person) -> None:
    task = a.post("/tasks", {"title": "Report", "estimate_minutes": 120})
    first = a.post("/blocks", {"task_id": task["id"], "starts_at": dhaka(11, 14)})
    a.patch(f"/blocks/{first['id']}", {"status": "missed"})
    assert a.get(f"/tasks/{task['id']}")["postponed_count"] == 1
    second = a.post("/blocks", {"task_id": task["id"], "starts_at": dhaka(11, 17)})
    a.patch(f"/blocks/{second['id']}", {"status": "done"})
    assert a.get(f"/tasks/{task['id']}")["status"] == "in_progress"


@pytest.fixture
def promised(a: Person) -> dict[str, Any]:
    """A full Monday and Tuesday, and a report promised to Rafi for tonight."""
    task = a.post(
        "/tasks", {"title": "the report", "estimate_minutes": 180, "due_at": dhaka(11, 18)}
    )
    rafi = a.post("/people", {"name": "Rafi", "contact": {"whatsapp": "+8801700000000"}})
    promise = a.post(
        "/commitments",
        {
            "title": "the report",
            "person_id": rafi["id"],
            "task_id": task["id"],
            "promised_due_at": dhaka(11, 18),
        },
    )
    for day in (11, 12):
        a.post(
            "/events",
            {"title": "Workshop", "starts_at": dhaka(day, 9), "ends_at": dhaka(day, 21)},
        )
    return {"task": task, "rafi": rafi, "promise": promise}


def test_i_couldnt_finish_it(a: Person, promised: dict[str, Any]) -> None:
    found = a.post(f"/tasks/{promised['task']['id']}/recover")
    assert found["action"] == "slot"
    assert found["proposal"]["add"][0]["starts_at"] >= "2027-01-13"
    approval = a.get(f"/approvals/{found['approval_id']}")
    assert "Hi Rafi, I need a little more time for the report." in approval["draft"]["body"]
    again = a.post(f"/tasks/{promised['task']['id']}/recover")
    assert again["approval_id"] == found["approval_id"]  # one question, not two

    # Approving prepares the message. The promise is not a word different.
    out = a.post(
        f"/approvals/{found['approval_id']}/approve", {"edits": {"body": "Hi Rafi, Wednesday ok?"}}
    )
    assert out["approval"]["status"] == "executed"
    assert out["approval"]["draft"]["body"] == "Hi Rafi, Wednesday ok?"
    assert out["approval"]["draft"]["contact"] == {"whatsapp": "+8801700000000"}
    promise = a.get("/commitments")[0]
    assert promise["status"] == "renegotiating"
    assert promise["promised_due_at"] == promised["promise"]["promised_due_at"]
    assert promise["proposed_due_at"]
    draft = out["approval"]["draft"]
    assert draft["status"] == "approved"
    sent = a.post(f"/drafts/{draft['id']}/sent")
    assert sent["status"] == "sent"
    assert a.get("/people")[0]["last_contact_at"]

    # Only now, with Rafi's yes, does the date move.
    agreed = a.post(
        f"/commitments/{promise['id']}/confirm-new-date", {"new_due_at": promise["proposed_due_at"]}
    )
    assert agreed["promised_due_at"] == promise["proposed_due_at"]
    assert agreed["status"] == "open"


def test_they_said_no(a: Person, promised: dict[str, Any]) -> None:
    out = a.post(f"/commitments/{promised['promise']['id']}/declined")
    assert "original date stands" in out["message"]
    assert "smaller version" in str(out["options"])
    promise = a.get("/commitments")[0]
    assert promise["promised_due_at"] == promised["promise"]["promised_due_at"]


def test_no_promise_no_message(a: Person) -> None:
    task = a.post("/tasks", {"title": "Tidy up", "estimate_minutes": 30})
    found = a.post(f"/tasks/{task['id']}/recover")
    assert found["action"] == "slot"
    assert found["approval_id"] is None


def test_a_big_thing_nobody_waits_for_can_go(a: Person, at: Callable[..., Any]) -> None:
    task = a.post(
        "/tasks", {"title": "Sort photos", "estimate_minutes": 300, "consequence_level": 0}
    )
    for day in (12, 13, 14):
        a.post(f"/tasks/{task['id']}/postpone", {"not_before": dhaka(day, 9)})
    found = a.post(f"/tasks/{task['id']}/recover")
    assert found["action"] == "suggest_drop"


def test_the_whole_story_in_chat(a: Person, fake: FakeProvider, promised: dict[str, Any]) -> None:
    """'I couldn't finish the report for Rafi': a real slot, a draft, and an untouched promise."""
    fake.script(
        {
            "reply": "That happens. Let me find real time for it.",
            "tasks_update": [{"id": "T1", "reason": "Couldn't finish"}],
            "commitments_update": [
                {"id": "C1", "status": "renegotiating", "reason": "Not finished"}
            ],
            "drafts": [
                {
                    "recipient": "Rafi",
                    "channel": "whatsapp",
                    "body": "Hi Rafi, can I send it Wednesday?",
                    "commitment": "C1",
                    "why": "The report is late",
                }
            ],
            "replan": "week",
        }
    )
    out = a.say("I couldn't finish the report I promised Rafi today")
    types = [c["type"] for c in out["reply"]["cards"]]
    assert "approval" in types or "draft" in types
    promise = a.get("/commitments")[0]
    assert promise["promised_due_at"] == promised["promise"]["promised_due_at"]
    assert promise["status"] == "open"  # until the user approves the message
    waiting = a.get("/approvals?status=pending")["items"]
    assert len(waiting) == 1
    a.post(f"/approvals/{waiting[0]['id']}/approve")
    promise = a.get("/commitments")[0]
    assert promise["status"] == "renegotiating"
    assert promise["promised_due_at"] == promised["promise"]["promised_due_at"]


def test_a_cancelled_task_leaves_the_promise_visible(
    a: Person, promised: dict[str, Any], sql: psycopg.Connection[Any]
) -> None:
    a.patch(f"/tasks/{promised['task']['id']}", {"status": "cancelled"})
    assert a.get("/commitments")[0]["status"] == "open"
    a.post(f"/commitments/{promised['promise']['id']}/recover", expect=409)


def test_five_hundred_open_tasks(
    a: Person, fake: FakeProvider, sql: psycopg.Connection[Any]
) -> None:
    """A year of never cleaning up: every screen still answers, and the prompt stays small."""
    sql.execute(
        """insert into tasks (user_id, title, estimate_minutes, importance, due_at, due_kind)
           select %s, 'Task ' || n, 15 + (n %% 8) * 15, 1 + n %% 5,
                  case when n %% 3 = 0
                       then timestamptz '2027-01-12T12:00Z' + (n %% 60) * '1 day'::interval end,
                  case when n %% 3 = 0 then 'hard' else 'none' end
           from generate_series(1, 500) n""",
        (a.id,),
    )
    started = time.perf_counter()
    plan = a.post("/planner/replan", {"scope": "week"})
    assert plan["add"]
    a.post("/planner/apply", {"proposal_id": plan["id"]})
    a.get("/today")
    a.get("/planner?from=2027-01-11&to=2027-01-17")
    assert a.get("/tasks")["next_cursor"]
    fake.script({"reply": "All right."})
    a.say("what's first?")
    assert len(fake.prompts[0]) < 40_000
    assert time.perf_counter() - started < 10  # far slower machines than Vercel's still pass
