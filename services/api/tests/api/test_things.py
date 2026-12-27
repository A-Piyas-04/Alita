"""CRUD, the audit trail, undo, idempotency and the guard around promises."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any
from uuid import uuid4

import psycopg
import pytest

from tests.conftest import Person, dhaka


def _last(p: Person) -> Any:
    return p.get("/activity")["items"][0]


def test_undo_restores_a_deleted_task_with_everything_around_it(a: Person) -> None:
    first = a.post("/tasks", {"title": "Design"})["id"]
    task = a.post("/tasks", {"title": "Build", "estimate_minutes": 90, "importance": 5})["id"]
    after = a.post("/tasks", {"title": "Ship"})["id"]
    a.call("PUT", f"/tasks/{task}/dependencies", json={"depends_on": [first]})
    a.call("PUT", f"/tasks/{after}/dependencies", json={"depends_on": [task]})
    promise = a.post("/commitments", {"title": "Feature", "task_id": task})["id"]
    a.post("/blocks", {"task_id": task, "starts_at": dhaka(12, 10)})
    gone = a.delete(f"/tasks/{task}")
    a.get(f"/tasks/{task}", expect=404)
    a.post(f"/activity/{gone['activity_id']}/undo")
    back = a.get(f"/tasks/{task}")
    assert (back["title"], back["estimate_minutes"], back["importance"]) == ("Build", 90, 5)
    assert back["depends_on"] == [first]
    assert a.get(f"/tasks/{after}")["depends_on"] == [task]
    assert next(c for c in a.get("/commitments") if c["id"] == promise)["task_id"] == task
    assert len(a.get("/planner?from=2027-01-12&to=2027-01-12")["blocks"]) == 1
    again = a.post(f"/activity/{gone['activity_id']}/undo", expect=409)
    assert again["error"]["message"] == "That's already undone."


def test_undo_never_throws_away_newer_edits(a: Person) -> None:
    task = a.post("/tasks", {"title": "Draft"})["id"]
    a.patch(f"/tasks/{task}", {"title": "Draft two"})
    edit = _last(a)
    assert edit["changes"][0] == {"label": "Title", "before": "Draft", "after": "Draft two"}
    a.patch(f"/tasks/{task}", {"importance": 5})
    refused = a.post(f"/activity/{edit['id']}/undo", expect=409)
    assert "newer edits" in refused["error"]["message"]
    assert a.get(f"/tasks/{task}")["title"] == "Draft two"


def test_the_promised_date_is_guarded(a: Person) -> None:
    promise = a.post("/commitments", {"title": "Feature", "promised_due_at": dhaka(13, 18)})
    path = f"/commitments/{promise['id']}"
    refused = a.patch(path, {"promised_due_at": dhaka(14, 18)}, expect=409)
    assert refused["error"]["code"] == "conflict"
    assert "They agreed" in refused["error"]["message"]
    a.patch(path, {"status": "renegotiating", "proposed_due_at": dhaka(14, 18)})
    assert a.get("/commitments")[0]["promised_due_at"] == promise["promised_due_at"]
    moved = a.post(f"{path}/confirm-new-date", {"new_due_at": dhaka(14, 18)})
    assert moved["promised_due_at"] == "2027-01-14T12:00:00Z"
    assert (moved["status"], moved["proposed_due_at"]) == ("open", None)
    a.patch(path, {"promised_due_at": dhaka(15, 18)}, expect=409)


def test_confirming_moves_the_work_deadline_along(a: Person) -> None:
    task = a.post("/tasks", {"title": "Feature", "due_at": dhaka(13, 18)})["id"]
    promise = a.post(
        "/commitments", {"title": "Feature", "task_id": task, "promised_due_at": dhaka(13, 18)}
    )["id"]
    a.post(f"/commitments/{promise}/confirm-new-date", {"new_due_at": dhaka(15, 12)})
    assert a.get(f"/tasks/{task}")["due_at"] == "2027-01-15T06:00:00Z"
    a.post(f"/commitments/{promise}/confirm-new-date", {"new_due_at": dhaka(10, 12)}, expect=422)


def test_a_repeated_create_returns_the_first_result(a: Person) -> None:
    key = {"Idempotency-Key": str(uuid4())}
    one = a.post("/tasks", {"title": "Once"}, headers=key)
    two = a.post("/tasks", {"title": "Once"}, headers=key)
    assert one["id"] == two["id"]
    assert len(a.get("/tasks")["items"]) == 1
    goal = a.post("/goals", {"title": "Same key, other thing"}, headers=key)
    assert goal["id"] != one["id"]


def test_two_devices_editing_the_same_task_keep_both_changes(a: Person) -> None:
    task = a.post("/tasks", {"title": "Shared"})["id"]
    a.patch(f"/tasks/{task}", {"title": "Renamed on the phone"})
    a.patch(f"/tasks/{task}", {"importance": 5})
    both = a.get(f"/tasks/{task}")
    assert (both["title"], both["importance"]) == ("Renamed on the phone", 5)


def test_every_change_is_logged_in_the_same_breath(a: Person, sql: psycopg.Connection[Any]) -> None:
    area = a.post("/areas", {"name": "Chess"})["id"]
    a.patch(f"/areas/{area}", {"name": "Chess club"})
    a.delete(f"/areas/{area}")
    assert [x["action"] for x in a.get("/activity")["items"]] == [
        "area.archive",
        "area.update",
        "area.create",
    ]
    assert next(x for x in a.get("/areas") if x["id"] == area)["archived_at"]
    a.post(f"/activity/{_last(a)['id']}/undo")
    assert next(x for x in a.get("/areas") if x["id"] == area)["archived_at"] is None


def test_dependencies_refuse_a_circle(a: Person) -> None:
    ids = [a.post("/tasks", {"title": t})["id"] for t in ("One", "Two", "Three")]
    a.call("PUT", f"/tasks/{ids[1]}/dependencies", json={"depends_on": [ids[0]]})
    a.call("PUT", f"/tasks/{ids[2]}/dependencies", json={"depends_on": [ids[1]]})
    body = {"depends_on": [ids[2]]}
    a.call("PUT", f"/tasks/{ids[0]}/dependencies", expect=422, json=body)
    a.call("PUT", f"/tasks/{ids[0]}/dependencies", expect=422, json={"depends_on": [ids[0]]})


def test_completing_settles_the_plan_and_undo_brings_it_back(
    a: Person, at: Callable[..., Any]
) -> None:
    task = a.post("/tasks", {"title": "Slides", "estimate_minutes": 60})["id"]
    a.post("/blocks", {"task_id": task, "starts_at": dhaka(11, 15)})
    at(hours=2)
    done = a.post(f"/tasks/{task}/complete", {"actual_minutes": 45})
    assert a.get(f"/tasks/{task}")["status"] == "done"
    plan = "/planner?from=2027-01-11&to=2027-01-11"
    assert a.get(plan)["blocks"] == []
    a.post(f"/activity/{done['activity_id']}/undo")
    assert a.get(f"/tasks/{task}")["status"] == "todo"
    assert len(a.get(plan)["blocks"]) == 1


def test_postponing_counts_but_leaves_the_deadline(a: Person) -> None:
    task = a.post("/tasks", {"title": "CV", "due_at": dhaka(14, 18)})["id"]
    a.post(f"/tasks/{task}/postpone", {"not_before": dhaka(12, 9)})
    now = a.get(f"/tasks/{task}")
    assert now["postponed_count"] == 1
    assert now["due_at"] == "2027-01-14T12:00:00Z"
    a.post(f"/tasks/{task}/postpone", {"not_before": dhaka(10, 9)}, expect=422)


def test_task_filters_and_pages(a: Person) -> None:
    project = a.post("/projects", {"title": "Thesis"})["id"]
    for i in range(5):
        a.post("/tasks", {"title": f"T{i}", "project_id": project if i < 2 else None})
    done = a.get("/tasks")["items"][0]["id"]
    a.post(f"/tasks/{done}/complete")
    assert len(a.get("/tasks")["items"]) == 4
    assert [t["id"] for t in a.get("/tasks?status=done")["items"]] == [done]
    assert len(a.get(f"/tasks?project_id={project}&status=todo&status=done")["items"]) == 2
    first = a.get("/tasks?limit=3")
    rest = a.get(f"/tasks?limit=3&cursor={first['next_cursor']}")
    seen = {t["id"] for t in first["items"]} | {t["id"] for t in rest["items"]}
    assert len(seen) == 4
    a.get("/tasks?cursor=nonsense", expect=422)


def test_events_must_make_sense(a: Person) -> None:
    body = {"title": "Demo", "starts_at": dhaka(12, 11), "ends_at": dhaka(12, 10)}
    a.post("/events", body, expect=422)
    a.post("/events", {**body, "ends_at": "2027-01-12T12:00:00"}, expect=422)
    event = a.post("/events", {**body, "ends_at": dhaka(12, 12)})
    moved = a.patch(f"/events/{event['id']}", {"starts_at": dhaka(13, 9)})
    assert moved["ends_at"] == "2027-01-13T04:00:00Z"


def test_habits_are_logged_once_a_day(a: Person) -> None:
    habit = a.post("/habits", {"title": "Read"})["id"]
    a.post(f"/habits/{habit}/log")
    a.post(f"/habits/{habit}/log")
    assert a.get("/habits")[0]["done_dates"] == ["2027-01-11"]
    a.post(f"/habits/{habit}/log", {"done": False})
    assert a.get("/habits")[0]["done_dates"] == []


def test_deciding_records_when(a: Person) -> None:
    d = a.post("/decisions", {"title": "Which job", "revisit_at": dhaka(14, 9)})["id"]
    out = a.patch(f"/decisions/{d}", {"choice": "The second one"})
    assert out["status"] == "decided"
    assert out["decided_at"] is not None


def test_life_in_one_call(a: Person) -> None:
    a.post("/people", {"name": "Rafi", "contact": {"email": "r@example.com"}})
    life = a.get("/life")
    assert len(life["areas"]) == 8
    assert life["people"][0]["contact"] == {"email": "r@example.com"}


@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/tasks", {"title": "  "}),
        ("/tasks", {"title": "x", "surprise": 1}),
        ("/tasks", {"title": "x", "importance": 9}),
        ("/areas", {"name": "x", "color": "red"}),
        ("/blocks", {"task_id": "nope", "starts_at": dhaka(12, 9)}),
    ],
)
def test_bad_input_gets_a_plain_answer(a: Person, path: str, body: dict[str, Any]) -> None:
    out = a.post(path, body, expect=422)
    assert out["error"]["code"] == "invalid"
    assert out["error"]["message"].startswith("Check ")


def test_nulls_are_refused_where_they_make_no_sense(a: Person) -> None:
    task = a.post("/tasks", {"title": "x"})["id"]
    a.patch(f"/tasks/{task}", {"title": None}, expect=422)


def test_profile_changes(a: Person, sql: psycopg.Connection[Any]) -> None:
    a.patch("/me", {"onboarded": True}, expect=409)
    me = a.patch("/me", {"onboarded": True, "privacy_acknowledged": True, "timezone": "Asia/Tokyo"})
    assert me["onboarded_at"] and me["privacy_ack_at"]
    jobs = sql.execute("select type from jobs where status = 'queued' order by type").fetchall()
    kinds = {j["type"] for j in jobs}
    assert {"brief.morning", "review.evening", "review.weekly", "signals.scan"} <= kinds
    a.patch("/me", {"timezone": "Mars/Base"}, expect=422)
    kept = a.patch("/me", {"autonomy": {"move_flexible_blocks": "ask"}})["autonomy"]
    assert kept["send_reminders"] == "auto"


def test_moving_to_another_time_zone_moves_the_brief(
    a: Person, sql: psycopg.Connection[Any]
) -> None:
    a.patch("/me", {"onboarded": True, "privacy_acknowledged": True})
    query = "select run_at from jobs where type = 'brief.morning' and status = 'queued'"
    before = sql.execute(query).fetchall()
    a.patch("/me", {"timezone": "Europe/London"})
    after = sql.execute(query).fetchall()
    assert len(before) == len(after) == 1
    assert (after[0]["run_at"] - before[0]["run_at"]).total_seconds() == -18 * 3600
