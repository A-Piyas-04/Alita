"""Several specialists at once: who is asked, what ALITA hears, and what happens without them."""

from __future__ import annotations

import re
import time
from threading import Event
from typing import Any

import psycopg
import pytest

from app.ai import gateway
from app.ai.fake import FakeProvider
from app.ai.gateway import Reply, TemporaryError
from app.config import get_settings
from app.engine import routing
from app.services import team
from tests.conftest import Person, dhaka

EVERYONE = dict.fromkeys(team.NAMES)


@pytest.mark.parametrize(
    ("message", "yes"),
    [
        ("What do you think my week should look like?", True),
        ("I'm overwhelmed, where do I start today", True),
        ("Should I quit the shop or the bank?", True),
        ("honestly I'm tired this week, didn't sleep well", True),
        ("Tired today", False),
        ("Buy milk tomorrow", False),
        ("Move the meeting to 3", False),
        ("thanks", False),
        # Wanting to see it isn't asking what to do about it.
        ("What does my week look like after Tuesday?", False),
        ("Tell me about my schedule", False),
        ("Take your time and think about the shop", True),
        # Long isn't hard. Only what is asked for decides.
        (" ".join(["and then this happened"] * 20), False),
        (" ".join(["and then this happened"] * 20) + " so should I quit?", True),
        (" ".join(["buy milk and call the bank about the balance"] * 9), False),
    ],
)
def test_what_deserves_the_team(message: str, yes: bool) -> None:
    assert routing.route(message).team is yes
    assert routing.route(message, harder=True).team
    if "take your time" not in message.lower():
        assert not routing.route(message, talking=True).team  # nobody waits that long on a call


def test_who_is_asked() -> None:
    tired = team.pick("I'm so tired and stressed, my family never sees me", EVERYONE)
    assert tired[0] == "personal_life" and len(tired) == 4
    assert team.pick("should I accept the offer or not?", EVERYONE)[0] == "decision"
    assert team.pick("hello", EVERYONE, first="goal")[0] == "goal"
    assert team.pick("plan my week", {"planning": None, "memory": None}) == ["planning", "memory"]


def view(prompt: str) -> dict[str, Any]:
    who = re.search(r"You are the ([\w ]+) specialist", prompt)
    assert who
    return {
        "sees": f"{who[1]} sees a full week.",
        "ideas": [{"what": "Keep Friday free", "because": "nothing is due", "weight": "high"}],
        "risk": "It fills up again",
    }


def test_nobody_sees_the_codes(a: Person, fake: FakeProvider) -> None:
    a.post("/tasks", {"title": "Study anatomy"})
    fake.advice = lambda _: {
        "sees": "Your afternoons hold T1 Study anatomy (T1). T1 comes first, not the A4 paper.",
        "ideas": [],
    }
    fake.script({"reply": "T1 first, then rest."})
    out = a.say("What do you think my week should look like?")
    assert out["reply"]["content"] == "Study anatomy first, then rest."
    [team_card] = [c for c in out["reply"]["cards"] if c["type"] == "team"]
    assert {x["after"] for x in team_card["lines"]} == {
        "Your afternoons hold Study anatomy. Study anatomy comes first, not the A4 paper."
    }


def test_they_all_look_and_she_decides(
    a: Person, fake: FakeProvider, sql: psycopg.Connection[Any]
) -> None:
    fake.advice = view
    fake.script({"reply": "Work until Thursday, and leave Friday alone."})
    out = a.say("What do you think my week should look like?")["reply"]
    assert out["content"] == "Work until Thursday, and leave Friday alone."
    assert len(fake.specialists) == 4 and len(fake.prompts) == 1
    assert all("What do you think my week" in p for p in fake.specialists)
    heard = fake.prompts[0]
    assert "## Planning\nPlanning sees a full week.\n- (high) Keep Friday free" in heard
    assert heard.index("# YOUR TEAM") < heard.rindex("# NEW MESSAGE")
    card = out["cards"][-1]
    assert card["type"] == "team" and card["title"] == "How I got there"
    assert {line["label"] for line in card["lines"]} == {
        "Planning",
        "Personal life",
        "Goals",
        "Monitoring",
    }
    runs = sql.execute(
        "select agent, status, summary, llm_calls from agent_runs where message_id is not null"
    ).fetchall()
    assert {r["agent"] for r in runs if r["llm_calls"]} == {
        "planning",
        "personal_life",
        "goal",
        "monitoring",
    }
    assert all(r["status"] == "done" for r in runs)


def test_the_app_can_show_who_is_thinking(a: Person, fake: FakeProvider) -> None:
    seen: list[Any] = []

    def look(prompt: str) -> dict[str, Any]:
        seen.append([r["agent"] for r in a.get("/agents/working")])
        return view(prompt)

    fake.advice = look
    fake.script({"reply": "Light until Friday."})
    a.say("What do you think my week should look like?")
    assert sorted(seen[0]) == ["goal", "monitoring", "personal_life", "planning"]
    assert a.get("/agents/working") == []


def test_a_plain_request_stays_one_call(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "On it.", "tasks_create": [{"ref": "N1", "title": "Buy milk"}]})
    a.say("buy milk tomorrow")
    assert len(fake.prompts) == 1 and not fake.specialists


def test_she_can_ask_for_them_herself(a: Person, fake: FakeProvider) -> None:
    """Any language, any wording: the first look decides."""
    fake.advice = view
    fake.script(
        {"reply": "Let me think.", "needs_team": True}, {"reply": "Sunday is for the shop."}
    )
    out = a.say("আমার সপ্তাহটা কেমন হওয়া উচিত?")["reply"]
    assert out["content"] == "Sunday is for the shop."
    assert len(fake.prompts) == 2 and len(fake.specialists) == 4


def test_without_them_her_first_answer_stands(a: Person, fake: FakeProvider) -> None:
    def lost(_: str) -> Any:
        return TemporaryError("503")

    fake.advice = lost
    fake.script({"reply": "Keep it light.", "needs_team": True})
    out = a.say("hmm, not sure about any of this")["reply"]
    assert out["content"] == "Keep it light."
    assert [c["type"] for c in out["cards"]] == []


def test_one_who_is_missing_doesnt_stop_the_others(
    a: Person, fake: FakeProvider, sql: psycopg.Connection[Any]
) -> None:
    def most(prompt: str) -> Any:
        return TemporaryError("503") if "the Goals specialist" in prompt else view(prompt)

    fake.advice = most
    fake.script({"reply": "Here's how I'd do it."})
    out = a.say("What do you think my week should look like?")["reply"]
    assert len(out["cards"][-1]["lines"]) == 3
    failed = sql.execute("select agent from agent_runs where status = 'failed'").fetchall()
    assert [f["agent"] for f in failed] == ["goal"]


def test_private_things_stay_out_of_every_prompt(a: Person, fake: FakeProvider) -> None:
    a.post("/memories", {"content": "Has a heart condition", "sensitivity": "private"})
    fake.script({"reply": "Fine."})
    a.say("What do you think my week should look like?")
    assert fake.specialists and not any("heart condition" in p for p in fake.specialists)


def test_when_the_day_is_nearly_used_up_the_team_rests(
    a: Person, fake: FakeProvider, sql: psycopg.Connection[Any]
) -> None:
    sql.execute(
        """insert into llm_usage (day_pacific, model, bucket, requests)
           values ('2027-01-10', %s, 'interactive', 398)""",
        (get_settings().gemini_model_main,),
    )
    fake.script({"reply": "Keep it light."})
    a.say("What do you think my week should look like?")
    assert not fake.specialists and len(fake.prompts) == 1


def test_a_slow_model_gets_company(
    clean: None, fake: FakeProvider, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Whoever answers first is heard. Nobody watches a spinner because one server is stuck."""
    monkeypatch.setitem(gateway.COMPANY, "chat", 0.05)
    s = get_settings()

    def answer(model: str) -> Reply:
        if model == s.gemini_model_main:
            Event().wait(1.0)
        return Reply(model)

    started = time.monotonic()
    assert gateway._attempt("chat", answer).text == s.gemini_model_backup
    assert time.monotonic() - started < 0.9
    assert gateway._attempt("brief", answer).text == s.gemini_model_main, "nobody is waiting"


def planned(a: Person, title: str, hour: int) -> dict[str, Any]:
    made = a.post("/tasks", {"title": title, "estimate_minutes": 60})
    out: dict[str, Any] = a.post(
        "/blocks",
        {"task_id": made["id"], "starts_at": dhaka(11, hour), "ends_at": dhaka(11, hour + 1)},
    )
    a.patch(f"/blocks/{out['id']}", {"is_locked": False})
    return out


def test_she_can_put_planned_work_somewhere_better(a: Person, fake: FakeProvider) -> None:
    b = planned(a, "Orders", 19)
    fake.script(
        {
            "reply": "Tonight is yours. The orders go to tomorrow.",
            "moves": [{"id": "B1", "to": "2027-01-12T18:00", "reason": "You need this evening"}],
        }
    )
    out = a.say("I'm too tired for the orders tonight")["reply"]
    card = out["cards"][0]
    assert (card["title"], card["detail"]) == ("Moved for you", "You need this evening")
    assert [(x["before"], x["after"]) for x in card["lines"]] == [
        ("today at 7 PM", "tomorrow at 6 PM")
    ]
    assert blocks(a) == ["2027-01-12T12:00:00Z"]
    a.post(f"/activity/{card['undo_activity_id']}/undo")
    assert blocks(a) == [b["starts_at"]]


def blocks(a: Person) -> list[str]:
    found = a.get("/planner?from=2027-01-11&to=2027-01-17")["blocks"]
    return [str(x["starts_at"]) for x in found]


@pytest.mark.parametrize("to", [None, "2027-01-12T03:00"])
def test_a_time_that_isnt_free_becomes_the_next_one_that_is(
    a: Person, fake: FakeProvider, to: str | None
) -> None:
    planned(a, "Orders", 19)
    fake.script({"reply": "Not tonight.", "moves": [{"id": "B1", "to": to, "reason": "Rest"}]})
    a.say("not tonight please")
    assert blocks(a) == ["2027-01-12T03:00:00Z"], "tomorrow, in working hours, never at 3 AM"


def test_moving_a_block_as_if_it_were_an_event_works_too(a: Person, fake: FakeProvider) -> None:
    planned(a, "Orders", 19)
    fake.script(
        {
            "reply": "Done.",
            "events_update": [{"id": "B1", "start": "2027-01-12T18:00", "reason": "Rest"}],
        }
    )
    a.say("move the orders to tomorrow at 6")
    assert blocks(a) == ["2027-01-12T12:00:00Z"] and len(fake.prompts) == 1


def test_a_time_the_user_picked_stays(a: Person, fake: FakeProvider) -> None:
    b = planned(a, "Orders", 19)
    a.patch(f"/blocks/{b['id']}", {"is_locked": True})
    fake.script({"reply": "Rest.", "moves": [{"id": "B1", "to": "2027-01-12T18:00"}]})
    out = a.say("I'm tired")["reply"]
    assert blocks(a) == [b["starts_at"]] and "You picked the time" in out["content"]
