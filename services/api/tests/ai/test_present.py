"""Being there: what may change, what is said aloud, what is shown, and what "it" means."""

from __future__ import annotations

import json
from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest

from app.ai.fake import FakeProvider
from app.services import clock
from tests.conftest import MONDAY, Person


@pytest.fixture
def a(person: Any) -> Person:
    who: Person = person("a@test.dev")
    who.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    return who


TASK = {"ref": "N1", "title": "Learn the guitar", "estimate_minutes": 600}


def titles(p: Person) -> list[str]:
    return [t["title"] for t in p.get("/tasks")["items"]]


# ---------------------------------------------------------------- what may change
def test_a_what_if_changes_nothing_whatever_the_model_lists(a: Person, fake: FakeProvider) -> None:
    fake.script({"intent": "request", "reply": "Then Friday fills up.", "tasks_create": [TASK]})
    out = a.say("What if I also learned the guitar?")
    assert titles(a) == []
    assert "nothing changed" in out["reply"]["content"]


def test_thinking_aloud_puts_nothing_on_a_list_but_offers_it(a: Person, fake: FakeProvider) -> None:
    fake.script({"intent": "talk", "reply": "That sounds like you.", "tasks_create": [TASK]})
    out = a.say("I keep thinking about the guitar lately, it would be so nice")
    assert titles(a) == []
    [card] = [c for c in out["reply"]["cards"] if c["type"] == "notice"]
    assert card["detail"] == "Learn the guitar"
    assert card["actions"][0]["target"] == "Learn the guitar"


def test_a_request_is_carried_out(a: Person, fake: FakeProvider) -> None:
    fake.script({"intent": "request", "reply": "On your list.", "tasks_create": [TASK]})
    a.say("Put learning the guitar on my list")
    assert titles(a) == ["Learn the guitar"]


# ---------------------------------------------------------------- what "it" means
def test_the_next_message_knows_what_was_just_touched(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {"topic": "guitar", "reply": "On your list.", "tasks_create": [TASK]},
        {"topic": "trip to Sylhet", "reply": "Nice."},
        {"topic": "guitar", "reply": "Sure."},
    )
    first = a.say("Put learning the guitar on my list")
    conv = first["conversation_id"]
    a.say("I also want to talk about the trip to Sylhet", conversation_id=conv)
    assert "Now: guitar" in fake.prompts[1]
    assert "Mentioned last, the latest first (“it”, “that one”): T1 Learn" in fake.prompts[1]
    a.say("ok back to the other thing", conversation_id=conv)
    assert "Now: trip to Sylhet" in fake.prompts[2]
    assert "may be picked up: guitar" in fake.prompts[2]


def test_what_is_on_the_screen_is_known(a: Person, fake: FakeProvider) -> None:
    task = a.post("/tasks", {"title": "Slides for Rafi"})
    fake.script({"reply": "Moved."})
    where = {"screen": "planner", "day": "2027-01-13", "entity_type": "task"}
    a.say("move this to the evening", where={**where, "entity_id": task["id"]})
    prompt = fake.prompts[0]
    assert "The planner screen, showing Wed 13 Jan = 2027-01-13." in prompt
    assert "Open in front of them: T1 Slides for Rafi" in prompt


def test_someone_elses_row_on_the_screen_is_ignored(
    a: Person, person: Any, fake: FakeProvider
) -> None:
    other = person("b@test.dev")
    task = other.post("/tasks", {"title": "Secret of B"})
    fake.script({"reply": "Which one?"})
    a.say("move this", where={"screen": "tasks", "entity_type": "task", "entity_id": task["id"]})
    assert "Secret of B" not in fake.prompts[0]


# ---------------------------------------------------------------- shown and said
def test_code_fills_what_is_shown(a: Person, fake: FakeProvider) -> None:
    a.post("/tasks", {"title": "Slides for Rafi"})
    fake.script(
        {"reply": "Here it is.", "show": [{"what": "tasks"}, {"what": "goals"}, {"what": "week"}]}
    )
    panels = a.say("give me the overview of everything")["reply"]["panels"]
    assert [p["title"] for p in panels] == ["Open tasks", "Goals", "Your next seven days"]
    assert panels[0]["rows"][0]["title"] == "Slides for Rafi"
    assert panels[1]["note"] == "No goals yet"
    assert len(panels[2]["rows"]) == 7


def test_go_opens_what_it_names_and_is_not_kept(a: Person, fake: FakeProvider) -> None:
    task = a.post("/tasks", {"title": "Slides for Rafi"})
    fake.script({"reply": "There.", "go": {"to": "tasks", "id": "T1"}})
    out = a.say("open the slides")
    [ui] = out["ui"]
    assert (ui["type"], ui["entity_type"], ui["entity_id"]) == ("open_entity", "task", task["id"])
    page = a.get(f"/conversations/{out['conversation_id']}/messages")
    assert "ui" not in page["items"][-1]


def test_a_change_on_the_open_planner_is_pointed_at(a: Person, fake: FakeProvider) -> None:
    event = {"ref": "N1", "title": "Dentist", "start": "2027-01-12T15:00"}
    fake.script({"reply": "It's in.", "events_create": [event]})
    out = a.say("dentist tomorrow at 3", where={"screen": "planner"})
    assert [u["type"] for u in out["ui"]] == ["highlight"]


def test_what_she_says_aloud_is_short_and_ends_with_her_question(
    a: Person, fake: FakeProvider
) -> None:
    long = "First the invoice. " * 12
    fake.script(
        {
            "speech": "The invoice comes first.",
            "reply": long,
            "questions": [{"question": "Who is waiting for the slides?"}],
        }
    )
    reply = a.say("walk me through what matters")["reply"]
    assert reply["speech"].startswith("The invoice comes first.")
    assert reply["speech"].endswith("?")


# ---------------------------------------------------------------- reminders
def test_remind_me_works_without_a_model(a: Person, fake: FakeProvider) -> None:
    out = a.say("Remind me to call the bank at 5 pm")
    assert fake.prompts == []
    assert out["reply"]["content"] == "I'll remind you today at 5 PM."
    [r] = a.get("/own-reminders")
    assert (r["title"], r["at"]) == ("Call the bank", "2027-01-11T11:00:00Z")
    ahead = a.get("/reminders/upcoming")["items"]
    assert [i["title"] for i in ahead if i["key"].startswith("own:")] == ["Call the bank"]
    assert any(i["kind"] == "reminder" for i in [*a.get("/today")["next"]])


def test_undo_takes_back_the_last_answer(a: Person, fake: FakeProvider) -> None:
    conv = a.say("Remind me to call the bank at 5 pm")["conversation_id"]
    out = a.say("undo that", conversation_id=conv)
    assert out["reply"]["content"] == "Undone."
    assert a.get("/own-reminders") == []
    assert fake.prompts == []


def test_the_model_sets_changes_and_cancels_reminders(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {
            "reply": "Every weekday.",
            "reminders": [{"text": "Take the pills", "at": "2027-01-12T08:00", "repeat": "daily"}],
        },
        {"reply": "Nine it is.", "reminders": [{"id": "L1", "at": "2027-01-12T09:00"}]},
        {"reply": "Gone.", "reminders": [{"id": "L1", "cancel": True}]},
    )
    a.say("could you make sure I hear about my pills each morning")
    a.say("make it nine")
    [r] = a.get("/own-reminders")
    assert (r["at"], r["repeats"], r["title"]) == (
        "2027-01-12T03:00:00Z",
        "daily",
        "Take the pills",
    )
    a.say("no more pills")
    assert a.get("/own-reminders") == []


def test_a_reminder_in_the_past_is_refused(a: Person) -> None:
    at = (MONDAY - timedelta(hours=1)).isoformat()
    a.post("/own-reminders", {"title": "Too late", "at": at}, expect=422)


# ---------------------------------------------------------------- at once
def test_a_look_at_the_day_needs_no_model(a: Person, fake: FakeProvider) -> None:
    times = {"starts_at": "2027-01-11T09:00:00Z", "ends_at": "2027-01-11T10:00:00Z"}
    a.post("/events", {"title": "Dentist", **times})
    out = a.say("what's on today?")
    assert out["reply"]["content"].startswith("One thing still to come today: Dentist, at 3 PM.")
    assert out["reply"]["panels"][0]["kind"] == "timeline"
    assert fake.prompts == []
    fake.script({"reply": "Moved."})
    a.say("move it an hour later please", conversation_id=out["conversation_id"])
    assert "that one”): E1 Dentist" in fake.prompts[0]


# ---------------------------------------------------------------- how she talks, and focus
def test_style_and_focus_are_set_by_talking(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {
            "reply": "Quiet until noon.",
            "settings": {"answers": "short", "focus_until": "2027-01-11T12:00"},
        },
        {"reply": "Yes."},
        {"reply": "Welcome back.", "settings": {"focus_until": "2027-01-11T09:00"}},
    )
    out = a.say("keep it short from now on, and leave me alone until noon")
    [card] = [c for c in out["reply"]["cards"] if c["type"] == "settings"]
    assert {line["label"]: line["after"] for line in card["lines"]} == {
        "Answers": "short",
        "Focus until": "today at 12 PM",
    }
    me = a.get("/me")
    assert (me["style"]["answers"], me["style"]["tone"]) == ("short", "warm")
    assert me["focus_until"] == "2027-01-11T06:00:00Z"
    a.say("are you there")
    assert "They're in focus time until" in fake.prompts[1]
    a.say("I'm back")
    assert a.get("/me")["focus_until"] is None


# ---------------------------------------------------------------- the stream
def test_the_stream_says_each_step_and_ends_with_the_answer(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "Hello there."})
    body = {"text": "hello you", "client_message_id": str(uuid4())}
    from tests.conftest import token

    headers = {"Authorization": f"Bearer {token(a.id, a.email)}"}
    with a.http.stream("POST", "/v1/chat/stream", json=body, headers=headers) as r:
        assert r.headers["content-type"].startswith("text/event-stream")
        events = [json.loads(line[6:]) for line in r.iter_lines() if line.startswith("data: ")]
    assert [e["step"]["step"] for e in events[:-1]] == ["heard", "thinking", "doing"]
    assert events[-1]["done"]["reply"]["content"] == "Hello there."
    # Sent again after a lost connection: the same answer, not a second turn.
    assert a.post("/chat", body)["reply"]["content"] == "Hello there."


def test_a_dump_is_read_as_a_whole(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "Sorted."})
    where = {"screen": "chat", "voice_mode": "dump"}
    a.say("so there is this and that", input_mode="voice", where=where)
    assert "emptied their head" in fake.prompts[0]


def test_nothing_quick_for_a_message_that_waited(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "That moment has passed."})
    written = (clock.now() - timedelta(hours=3)).isoformat()
    a.say("remind me in 10 minutes to call Sam", written_at=written)
    assert a.get("/own-reminders") == []
    assert len(fake.prompts) == 1


# ---------------------------------------------------------------- the live voice
def test_a_live_conversation_gets_a_key_of_its_own(a: Person, fake: FakeProvider) -> None:
    a.post("/voice/session", expect=503)  # the demo brain has no voice, so the device speaks
    fake.live_token = "auth_tokens/one-time"
    a.post("/people", {"name": "Nadia"})
    out = a.post("/voice/session", {"mode": "quick"})
    assert out["token"] == "auth_tokens/one-time"
    assert out["url"].startswith("wss://")
    words = fake.live[-1]
    assert "Nadia" in words.instructions
    assert words.patience_ms == 500
    a.patch("/me", {"style": {"live": False}})
    a.post("/voice/session", expect=503)
