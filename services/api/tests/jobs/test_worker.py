"""Background work: never twice, never lost, and never waking anyone for nothing."""

from __future__ import annotations

from collections import Counter
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import uuid4

import psycopg
import pytest

from app.ai.fake import FakeProvider
from app.ai.gateway import QuotaError, TemporaryError
from app.delivery import push
from app.engine.nudges import FOLLOW_UP_MAX, FOLLOW_UPS
from app.jobs import handlers, worker
from tests.conftest import MONDAY, Person, dhaka

Sql = psycopg.Connection[Any]


@pytest.fixture
def ready(a: Person) -> Person:
    """Finished onboarding, so the recurring jobs exist."""
    a.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    return a


def jobs(sql: Sql, kind: str, status: str = "queued") -> list[dict[str, Any]]:
    return sql.execute(
        "select * from jobs where type = %s and status = %s order by run_at", (kind, status)
    ).fetchall()


def test_onboarding_starts_the_chain_in_local_time(ready: Person, sql: Sql) -> None:
    morning = jobs(sql, "brief.morning")
    assert [j["run_at"] for j in morning] == [datetime(2027, 1, 12, 2, 15, tzinfo=UTC)]
    assert len(jobs(sql, "review.evening")) == len(jobs(sql, "review.weekly")) == 1
    assert jobs(sql, "calendar.sync") == []
    ready.patch("/me", {"briefing_time": "07:00"})
    assert [j["run_at"].hour for j in jobs(sql, "brief.morning")] == [1]


def test_onboarding_needs_the_privacy_note(a: Person) -> None:
    a.patch("/me", {"onboarded": True}, expect=409)


def test_a_claimed_job_isnt_claimed_twice(ready: Person, at: Callable[..., Any]) -> None:
    now = at(days=1)
    first = worker.claim(100, now)
    assert first and not worker.claim(100, now)
    later = worker.claim(100, now + timedelta(minutes=11))  # a crashed worker's jobs come back
    assert {j.id for j in later} >= {j.id for j in first}
    assert all(j.attempts == 2 for j in later if j.id in {f.id for f in first})


def test_failures_back_off_and_end_as_dead(
    ready: Person, sql: Sql, at: Callable[..., Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_: Any) -> None:
        raise RuntimeError("the user's private words")

    monkeypatch.setitem(handlers.HANDLERS, "signals.scan", broken)
    sql.execute("delete from jobs")
    sql.execute(
        "insert into jobs (user_id, type, payload, run_at) values (%s, 'signals.scan', '{}', %s)",
        (ready.id, MONDAY),
    )
    waits = []
    for _ in range(5):
        assert worker.run_due()["failed"] == 1
        row = sql.execute("select * from jobs").fetchone()
        assert row is not None
        assert "private" not in row["last_error"]
        waits.append((row["run_at"] - worker.clock.now()).total_seconds() / 60)
        worker.clock.freeze(row["run_at"])
    assert waits[:4] == [1, 5, 25, 120]
    assert row["status"] == "dead"


def test_a_failing_handler_doesnt_break_the_chain(
    ready: Person, sql: Sql, at: Callable[..., Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_: Any) -> None:
        raise RuntimeError

    monkeypatch.setitem(handlers.HANDLERS, "brief.morning", broken)
    at(days=1)
    worker.run_due()
    assert datetime(2027, 1, 13, 2, 15, tzinfo=UTC) in [
        j["run_at"] for j in jobs(sql, "brief.morning")
    ]


def test_repair_puts_a_lost_chain_back(ready: Person, sql: Sql, http: Any) -> None:
    sql.execute("delete from jobs")
    r = http.get("/internal/keepalive", headers={"Authorization": f"Bearer {'w' * 40}"})
    assert r.json()["users"] == 1
    assert jobs(sql, "brief.morning") and jobs(sql, "signals.scan")


def test_the_brief_is_written_once_and_told_once(
    ready: Person, fake: FakeProvider, at: Callable[..., Any], sql: Sql
) -> None:
    ready.post("/tasks", {"title": "Demo", "estimate_minutes": 60, "due_at": dhaka(12, 18)})
    at(days=1)
    fake.script({"headline": "The demo decides today", "body": "Everything else can wait."})
    worker.run_due()
    today = ready.get("/today")
    assert today["brief"]["headline"] == "The demo decides today"
    assert today["brief"]["generated_by"] == "llm"
    sql.execute(
        "update jobs set status = 'queued', run_at = %s where type = 'brief.morning'"
        " and status = 'done'",
        (worker.clock.now(),),
    )
    worker.run_due()
    titles = [n["title"] for n in ready.get("/notifications")["items"]]
    assert titles.count("The demo decides today") == 1
    assert len(ready.get("/reviews?kind=morning")) == 1


def test_what_the_brief_said_isnt_said_again(ready: Person, at: Callable[..., Any]) -> None:
    ready.post(
        "/commitments",
        {"title": "Slides", "counterparty": "Farhan", "promised_due_at": dhaka(11, 18)},
    )
    for hour, minute in ((-1, 0), (-1, 15), (-1, 20), (2, 0)):  # 8:00, 8:15, 8:20 and 11:00
        at(days=1, hours=hour, minutes=minute)
        worker.run_due()
    told = [n["title"] for n in ready.get("/notifications")["items"]]
    assert [t for t in told if "Slides" in t or "Farhan" in t] == ["You promised Farhan Slides"]


def test_a_brief_with_an_invented_time_is_thrown_out(
    ready: Person, fake: FakeProvider, at: Callable[..., Any]
) -> None:
    at(days=1)
    fake.script({"headline": "Busy day", "body": "Your flight leaves at 6:45 PM."})
    worker.run_due()
    brief = ready.get("/today")["brief"]
    assert brief["generated_by"] == "template"
    assert "6:45" not in brief["body"]


@pytest.mark.parametrize("trouble", [QuotaError(True, 0, None), TemporaryError("503")])
def test_briefs_come_without_the_model(
    ready: Person, fake: FakeProvider, at: Callable[..., Any], trouble: Exception
) -> None:
    ready.post("/events", {"title": "Exam", "starts_at": dhaka(12, 11), "ends_at": dhaka(12, 13)})
    at(days=1)
    fake.script(*[trouble] * 12)
    worker.run_due()
    brief = ready.get("/today")["brief"]
    assert brief["generated_by"] == "template"
    assert "Exam" in brief["headline"] + brief["body"]


def test_the_evening_asks_about_what_it_doesnt_know(
    ready: Person, fake: FakeProvider, at: Callable[..., Any]
) -> None:
    task = ready.post("/tasks", {"title": "Report", "estimate_minutes": 60})
    ready.post("/blocks", {"task_id": task["id"], "starts_at": dhaka(11, 14)})
    at(hours=12, minutes=31)
    worker.run_due()
    review = ready.get("/reviews?kind=evening")[0]
    assert "Report" in str(review)
    assert ready.get(f"/tasks/{task['id']}")["status"] == "todo"


def test_a_reminder_follows_the_event(
    ready: Person, fake: FakeProvider, at: Callable[..., Any], sql: Sql
) -> None:
    event = ready.post(
        "/events", {"title": "Dentist", "starts_at": dhaka(11, 14), "ends_at": dhaka(11, 15)}
    )
    at(minutes=2)
    worker.run_due()  # the scan that follows every change
    ready.patch(f"/events/{event['id']}", {"starts_at": dhaka(11, 16)})
    at(minutes=4)
    worker.run_due()
    at(hours=4, minutes=45)
    worker.run_due()
    told = lambda: [  # noqa: E731
        n["title"] for n in ready.get("/notifications")["items"] if "Dentist" in n["title"]
    ]
    assert told() == []  # not at the old time
    at(hours=6, minutes=45)
    worker.run_due()
    assert told() == ["Dentist at 4 PM"]


def test_push_goes_out_once_and_dead_phones_switch_to_their_own_alarms(
    ready: Person,
    sql: Sql,
    at: Callable[..., Any],
    monkeypatch: pytest.MonkeyPatch,
    fake: FakeProvider,
) -> None:
    calls: list[tuple[str, Any]] = []

    def post(url: str, body: Any) -> Any:
        calls.append((url, body))
        if url == push.SEND:
            return {"data": [{"status": "ok", "id": "t1"}]}
        return {"data": {"t1": {"status": "error", "details": {"error": "DeviceNotRegistered"}}}}

    monkeypatch.setattr(push, "_post", post)
    phone = str(uuid4())
    ready.call(
        "PUT",
        f"/devices/{phone}",
        json={
            "platform": "android",
            "push_mode": "remote",
            "expo_push_token": "ExponentPushToken[x]",
        },
    )
    ready.patch("/me", {"lock_screen_detail": False})
    ready.post(
        "/events", {"title": "Dentist", "starts_at": dhaka(11, 14), "ends_at": dhaka(11, 15)}
    )
    at(minutes=2)
    worker.run_due()
    at(hours=4, minutes=45)
    worker.run_due()
    worker.run_due()
    sent = [m for url, body in calls if url == push.SEND for m in body]
    assert [m["title"] for m in sent] == ["ALITA"]  # the lock screen says nothing
    assert "Dentist" not in str(sent)
    assert sent[0]["data"]["route"].startswith("/planner?event=")
    at(hours=5, minutes=6)
    worker.run_due()
    assert calls[-1][0] == push.RECEIPTS
    device = sql.execute("select push_mode, expo_push_token from devices").fetchone()
    assert device == {"push_mode": "local", "expo_push_token": None}


def test_a_phone_without_push_gets_its_own_list(ready: Person) -> None:
    ready.post(
        "/events", {"title": "Dentist", "starts_at": dhaka(11, 14), "ends_at": dhaka(11, 15)}
    )
    items = ready.get("/reminders/upcoming")["items"]
    assert items[0]["title"] == "Dentist at 2 PM"
    assert items[0]["at"] == "2027-01-11T07:45:00Z"
    keys = [i["key"] for i in items]
    assert any(k.startswith("brief.morning") for k in keys)
    assert len(keys) == len(set(keys))


def test_two_people_never_mix(
    ready: Person, b: Person, fake: FakeProvider, at: Callable[..., Any]
) -> None:
    b.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    ready.post("/tasks", {"title": "Secret of A", "estimate_minutes": 60, "due_at": dhaka(12, 18)})
    at(days=1)
    worker.run_due()
    assert "Secret of A" not in str(b.get("/today"))
    assert "Secret of A" not in str(b.get("/reviews"))


def test_fourteen_quiet_days(
    ready: Person, fake: FakeProvider, sql: Sql, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Runs the scheduler for two weeks: calm, in daytime, one brief a day, chain intact."""
    lagging = ready.post(
        "/tasks",
        {"title": "Thesis", "estimate_minutes": 600, "due_at": dhaka(22, 18), "due_kind": "hard"},
    )
    for i in range(6):
        ready.post("/tasks", {"title": f"Chore {i}", "estimate_minutes": 45})
        ready.post(
            "/events",
            {"title": f"Call {i}", "starts_at": dhaka(12 + i, 15), "ends_at": dhaka(12 + i, 16)},
        )
    end = MONDAY + timedelta(days=14)
    wakes = 0
    while True:
        due = sql.execute("select min(run_at) as t from jobs where status = 'queued'").fetchone()
        assert due and due["t"], "the chain broke"
        if due["t"] > end:
            break
        worker.clock.freeze(max(due["t"], worker.clock.now()))
        ran = worker.run_due()
        assert ran["failed"] == 0
        wakes += 1
    assert ready.get(f"/tasks/{lagging['id']}")
    reviews = sql.execute("select kind, period_start from reviews").fetchall()
    assert sum(r["kind"] == "morning" for r in reviews) == 14
    assert sum(r["kind"] == "evening" for r in reviews) == 14
    assert sum(r["kind"] == "weekly" for r in reviews) == 2
    sent = sql.execute(
        """select title, urgent, data->>'kind' as kind,
             sent_at at time zone 'Asia/Dhaka' as at from notifications where status = 'sent'"""
    ).fetchall()
    news: Counter[Any] = Counter()
    follow_ups: Counter[Any] = Counter()
    for n in sent:
        minutes = n["at"].hour * 60 + n["at"].minute
        assert 8 * 60 <= minutes < 22 * 60 + 30, n
        if n["kind"] in FOLLOW_UPS:
            follow_ups[n["at"].date()] += 1
        elif not str(n["kind"]).startswith(("brief", "review")):
            news[n["at"].date()] += 1
    assert max(news.values()) <= 5
    assert max(follow_ups.values()) <= FOLLOW_UP_MAX["close"]
    asked = Counter(n["at"].date() for n in sent if n["kind"] == "check_in")
    assert max(asked.values()) <= 3, "nobody answers, so she stops asking for the day"
    assert sum(asked.values()) <= 27, "and leaves whole days in between"
    calls = sql.execute("select count(*) as n from llm_usage").fetchone()
    assert calls and wakes < 14 * 40  # a handful of short wake-ups an hour, not a busy server
