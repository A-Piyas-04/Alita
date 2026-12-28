"""She says when planned work starts, asks how it went, and changes the plan to match."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import psycopg

from app.ai.fake import FakeProvider
from app.delivery import push
from app.jobs import worker
from tests.conftest import Person, dhaka

Sql = psycopg.Connection[Any]


def block(a: Person, title: str, starts: str, ends: str, **task: Any) -> dict[str, Any]:
    made = a.post("/tasks", {"title": title, "estimate_minutes": 60, **task})
    out: dict[str, Any] = a.post(
        "/blocks", {"task_id": made["id"], "starts_at": starts, "ends_at": ends}
    )
    return out


def run(at: Callable[..., Any], **later: float) -> None:
    at(**later)
    worker.run_due()


def told(sql: Sql, kind: str) -> list[Any]:
    return sql.execute(
        "select title, body, data from notifications where data->>'kind' = %s order by sent_at",
        (kind,),
    ).fetchall()


def last(a: Person) -> Any:
    thread = a.get("/conversations")["items"][0]["id"]
    return a.get(f"/conversations/{thread}/messages")["items"][-1]


def test_start_check_in_and_one_tap(a: Person, sql: Sql, at: Callable[..., Any]) -> None:
    b = block(a, "Audit", dhaka(11, 10), dhaka(11, 11))
    run(at, minutes=5)
    run(at, hours=1)
    assert [n["title"] for n in told(sql, "work_reminder")] == ["Time for Audit"]
    run(at, hours=2)
    asked = told(sql, "check_in")
    assert [n["title"] for n in asked] == ["How did Audit go?"]
    assert asked[0]["data"]["block_id"] == b["id"]
    row = {"id": "n1", "title": "How did Audit go?", "body": "", "urgent": False}
    sent = push.message({**row, "data": asked[0]["data"]}, "token", True)
    assert (sent["categoryId"], sent["data"]["check_in"]) == ("check_in", b["id"])
    message = last(a)
    assert asked[0]["data"]["route"] == f"/chat?conversation={message['conversation_id']}"
    card = message["cards"][0]
    assert card["type"] == "check_in" and card["detail"] == "10 AM to 11 AM"
    assert [x["kind"] for x in card["actions"]] == ["finished", "progress", "missed"]
    assert [c["title"] for c in a.get("/today")["check_ins"]] == ["Audit"]

    reply = a.post(f"/blocks/{b['id']}/check-in", {"how": "finished"})
    assert reply["content"].startswith("“Audit” is done, nice.")
    assert a.get(f"/tasks/{b['task_id']}")["status"] == "done"
    assert a.get("/today")["check_ins"] == []
    messages = a.get(f"/conversations/{message['conversation_id']}/messages")["items"]
    assert messages[-2]["cards"][0]["state"] == "done"
    assert messages[-2]["cards"][0]["actions"] == []
    a.call("post", f"/blocks/{b['id']}/check-in", expect=409, json={"how": "missed"})


def test_missed_work_gets_a_new_time_at_once(a: Person, sql: Sql, at: Callable[..., Any]) -> None:
    b = block(a, "Audit", dhaka(11, 10), dhaka(11, 11))
    at(hours=2, minutes=5)
    reply = a.post(f"/blocks/{b['id']}/check-in", {"how": "missed"})
    assert "No problem" in reply["content"]
    card = reply["cards"][0]
    assert card["type"] == "plan_proposal" and card["undo_activity_id"]
    planned = a.get("/planner?from=2027-01-11&to=2027-01-15")["blocks"]
    assert [x["status"] for x in planned] == ["missed", "planned"]
    assert planned[1]["starts_at"] == "2027-01-11T05:05:00Z"


def test_the_second_miss_asks_why(a: Person, sql: Sql, at: Callable[..., Any]) -> None:
    first = block(a, "Audit", dhaka(11, 10), dhaka(11, 11))
    at(hours=2, minutes=5)
    a.post(f"/blocks/{first['id']}/check-in", {"how": "missed"})
    again = sql.execute("select id, ends_at from time_blocks where status = 'planned'").fetchone()
    assert again
    sql.execute(
        "update time_blocks set starts_at = %s, ends_at = %s where id = %s",
        (dhaka(11, 11, 10), dhaka(11, 11, 30), again["id"]),
    )
    at(hours=3)
    reply = a.post(f"/blocks/{again['id']}/check-in", {"how": "missed"})
    question = next(c for c in reply["cards"] if c["type"] == "question")
    assert question["title"] == "“Audit” keeps slipping. What gets in the way?"


def test_progress_counts_and_the_rest_gets_time(
    a: Person, sql: Sql, at: Callable[..., Any]
) -> None:
    b = block(a, "Audit", dhaka(11, 10), dhaka(11, 11), estimate_minutes=150)
    at(hours=2, minutes=5)
    reply = a.post(f"/blocks/{b['id']}/check-in", {"how": "progress"})
    assert "1 h 30 min to go" in reply["content"] or "hour and a half" in reply["content"]
    blocks = a.get("/planner?from=2027-01-11&to=2027-01-15")["blocks"]
    assert blocks[0]["status"] == "done" and any(x["status"] == "planned" for x in blocks)


def test_three_unanswered_and_she_stops_asking(a: Person, sql: Sql, at: Callable[..., Any]) -> None:
    made = [
        block(a, f"Piece {i}", dhaka(11, 9 + 2 * i), dhaka(11, 10 + 2 * i)) for i in range(1, 6)
    ]
    for hour in range(1, 13):
        run(at, hours=hour, minutes=1)
    assert len(told(sql, "check_in")) == 3
    assert len(told(sql, "work_reminder")) == 5, "the reminders stay"
    assert len(a.get("/today")["check_ins"]) == 3
    for b in made[:2]:
        a.post(f"/blocks/{b['id']}/check-in", {"how": "finished"})
    block(a, "One more", dhaka(11, 21, 30), dhaka(11, 22))
    planned = {r["title"]: r for r in a.get("/reminders/upcoming")["items"]}
    assert planned["How did One more go?"]["check_in"], "a phone can offer the answers"


def test_words_do_the_same_as_taps(a: Person, fake: FakeProvider, at: Callable[..., Any]) -> None:
    done = block(a, "Audit", dhaka(11, 10), dhaka(11, 11))
    missed = block(a, "Homepage", dhaka(11, 11, 30), dhaka(11, 12, 30))
    at(hours=4)
    fake.script(
        {
            "reply": "Good. I'll find the homepage a new place.",
            "check_ins": [{"id": "B1", "how": "finished"}, {"id": "B2", "how": "missed"}],
        }
    )
    out = a.say("finished the audit, didn't get to the homepage")
    assert (
        "## Waiting to hear how these went\nB1 | Mon 11 Jan 10:00-11:00 | Audit T1"
        in (fake.prompts[0])
    )
    cards = {c["title"]: c for c in out["reply"]["cards"]}
    assert cards["Audit"]["state"] == "done" and cards["Homepage"]["state"] == "missed"
    assert "This week's plan" in cards
    assert a.get(f"/tasks/{done['task_id']}")["status"] == "done"
    assert a.get(f"/tasks/{missed['task_id']}")["postponed_count"] == 1


def test_a_new_event_on_planned_time_moves_the_work(
    a: Person, sql: Sql, at: Callable[..., Any]
) -> None:
    a.post("/tasks", {"title": "Audit", "estimate_minutes": 60, "not_before": dhaka(11, 11)})
    a.post("/planner/apply", {"proposal_id": a.post("/planner/replan", {"scope": "week"})["id"]})
    before = a.get("/planner?from=2027-01-11&to=2027-01-15")["blocks"][0]
    a.post(
        "/events",
        {
            "title": "Dentist",
            "starts_at": before["starts_at"],
            "ends_at": before["ends_at"],
        },
    )
    run(at, minutes=3)
    after = a.get("/planner?from=2027-01-11&to=2027-01-15")["blocks"][0]
    assert after["starts_at"] >= before["ends_at"]
    assert last(a)["content"].startswith("Something new took time I had planned.")
    assert last(a)["cards"][0]["undo_activity_id"]


def test_a_changed_week_replans_itself(a: Person, sql: Sql, at: Callable[..., Any]) -> None:
    role = a.post("/responsibilities", {"title": "Bank"})["id"]
    a.post("/tasks", {"title": "Ledger", "responsibility_id": role, "estimate_minutes": 60})
    a.post(
        "/rhythms",
        {
            "title": "Bank",
            "responsibility_id": role,
            "days": [1, 2, 3, 4, 7],
            "starts": "13:00",
            "ends": "17:00",
            "takes": "own",
        },
    )
    run(at, minutes=3)
    (ledger,) = a.get("/planner?from=2027-01-11&to=2027-01-15")["blocks"]
    assert ledger["starts_at"] == "2027-01-11T07:00:00Z"
    assert last(a)["content"].startswith("Your week changed, so I went over the plan again.")


def test_silence_is_not_a_miss(a: Person, sql: Sql, at: Callable[..., Any]) -> None:
    """Overnight, silent work is planned again, but it never counts as evidence against anyone."""
    a.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    b = block(a, "Audit", dhaka(11, 10), dhaka(11, 11))
    at(days=1, minutes=30)
    worker.run_due()
    row = sql.execute("select status, told from time_blocks where id = %s", (b["id"],)).fetchone()
    assert row == {"status": "missed", "told": False}
    reply = a.post(f"/blocks/{b['id']}/check-in", {"how": "finished"})
    assert "is done" in reply["content"]
    assert a.get(f"/tasks/{b['task_id']}")["status"] == "done"
