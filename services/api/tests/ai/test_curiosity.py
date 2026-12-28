"""ALITA gets to know someone: she asks, hears the answer, and stops asking what she knows."""

from __future__ import annotations

from typing import Any

import psycopg

from app.ai.fake import FakeProvider
from tests.conftest import Person

BANK = {
    "kind": "responsibility",
    "change": "add",
    "title": "Bank",
    "user_said": True,
    "evidence": "I work at a bank",
}
HOURS = {
    "title": "Bank",
    "days": [7, 1, 2, 3, 4],
    "start": "9:00",
    "end": "17:00",
    "takes": "own",
    "role": "Bank",
    "user_said": True,
}


def start(a: Person) -> list[Any]:
    """Signs up, and returns what she says first."""
    a.patch("/me", {"privacy_acknowledged": True, "onboarded": True})
    conversation = a.get("/conversations")["items"][0]["id"]
    return list(a.get(f"/conversations/{conversation}/messages")["items"])


def cards(out: Any, kind: str) -> list[Any]:
    return [c for c in out["reply"]["cards"] if c["type"] == kind]


def test_she_speaks_first_and_asks_the_broadest_thing(a: Person) -> None:
    said = start(a)
    assert len(said) == 1 and said[0]["input_mode"] == "proactive"
    assert said[0]["content"].startswith("Hi Sam, I'm ALITA.")
    [card] = said[0]["cards"]
    assert card["type"] == "question" and "every job" in card["title"]
    assert [x["kind"] for x in card["actions"]] == ["answer"] * 4 + ["skip"]
    assert [q["question"] for q in a.get("/today")["questions"]] == [card["title"]]
    a.patch("/me", {"onboarded": True})
    assert len(a.get("/questions")) == 1, "she introduces herself once"


def test_tapping_an_answer_gives_it_a_meaning(a: Person, fake: FakeProvider) -> None:
    question = start(a)[0]["cards"][0]["entity_id"]
    out = a.say("More than one job", answering=question)
    assert "[This answers your question: “What fills your days?" in fake.prompts[-1]
    assert a.get("/questions") == []
    [conversation] = [c["id"] for c in a.get("/conversations")["items"]]
    assert out["conversation_id"] == conversation, "it lands where she asked"
    first = a.get(f"/conversations/{conversation}/messages")["items"][0]["cards"][0]
    assert (first["state"], first["answer"], first["actions"]) == (
        "answered",
        "More than one job",
        [],
    )


def test_what_you_say_about_your_life_is_simply_true(a: Person, fake: FakeProvider) -> None:
    start(a)
    a.post("/tasks", {"title": "Ledger", "estimate_minutes": 60})
    fake.script({"reply": "Got it.", "profile_changes": [BANK], "week": [HOURS]})
    out = a.say("I work at a bank, Sunday to Thursday 9 to 5")
    assert a.get("/approvals")["items"] == [], "nothing to confirm, they just said it"
    assert [c["title"] for c in cards(out, "profile")] == ["Bank"]
    [week] = cards(out, "week")
    assert week["detail"] == "Sun to Thu 09:00–17:00, only this work"
    life = a.get("/life")
    assert life["rhythms"][0]["responsibility_id"] == life["responsibilities"][0]["id"]
    assert life["rhythms"][0]["source"] == "chat"
    assert cards(out, "plan_proposal"), "a new week means a new plan"
    [asked] = a.get("/questions")
    assert asked["question"].startswith("Is Bank your only work"), (
        "the opening question answered itself, and raised the next one"
    )
    a.post(f"/activity/{week['undo_activity_id']}/undo")
    assert a.get("/life")["rhythms"] == []


def test_what_she_only_concludes_waits_for_a_yes(a: Person, fake: FakeProvider) -> None:
    role = a.post("/responsibilities", {"title": "Bank"})["id"]
    fake.script({"reply": "Is that right?", "week": [{**HOURS, "user_said": False}]})
    a.say("I'm always at the bank until five")
    assert a.get("/life")["rhythms"] == []
    [asked] = a.get("/approvals")["items"]
    assert asked["action_type"] == "week.change"
    a.post(f"/approvals/{asked['id']}/approve")
    [rhythm] = a.get("/life")["rhythms"]
    assert (rhythm["responsibility_id"], rhythm["ends"]) == (role, "17:00:00")
    fake.script({"reply": "Yes.", "week": [{**HOURS, "id": "K1", "user_said": False}]})
    a.say("The same as always")
    assert a.get("/approvals?status=pending")["items"] == [], (
        "nothing changed, so nothing to confirm"
    )


def test_hours_of_an_unknown_job_make_the_job(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "Noted.", "week": [{**HOURS, "role": None, "title": "Tutoring"}]})
    a.say("I tutor every working day, 9 to 5")
    life = a.get("/life")
    assert [r["title"] for r in life["responsibilities"]] == ["Tutoring"]
    fake.script({"reply": "Moved.", "week": [{**HOURS, "id": "K1", "start": "10:00"}]})
    a.say("Actually it starts at 10")
    assert a.get("/life")["rhythms"][0]["starts"] == "10:00:00"
    fake.script({"reply": "Gone.", "week": [{**HOURS, "id": "K1", "remove": True}]})
    a.say("I stopped tutoring")
    assert a.get("/life")["rhythms"] == []


def ask(text: str, about: str | None = None, *options: str) -> dict[str, Any]:
    return {"question": text, "about": about, "why": "It helps.", "options": list(options)}


def test_her_questions_have_their_own_place(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {
            "reply": "Good to know you. What fills your days, which jobs do you have?",
            "questions": [
                ask("What fills your days? Which jobs do you have?", "Q1", "One", "Several"),
                ask("When do you sleep best?"),
                ask("When do you sleep best, usually?"),
            ],
        }
    )
    out = a.say("Hi")
    assert out["reply"]["content"] == "Good to know you.", "the reply doesn't ask it again"
    asked = cards(out, "question")
    assert [c["title"] for c in asked] == [
        "What fills your days? Which jobs do you have?",
        "When do you sleep best?",
    ]
    assert [x["label"] for x in asked[0]["actions"]] == ["One", "Several", "Skip"]
    a.say("Hm", conversation_id=out["conversation_id"])
    assert "[You asked: When do you sleep best?]" in fake.prompts[-1]
    assert "haven't answered yet" in fake.prompts[-1]


SHOP = {**BANK, "title": "Shop", "evidence": "and a small shop"}


def test_what_they_just_said_decides_what_she_asks(a: Person, fake: FakeProvider) -> None:
    goals = ask("What would you love to have done a few months from now?", "Q2")
    fake.script({"reply": "Two jobs, then.", "profile_changes": [BANK, SHOP], "questions": [goals]})
    out = a.say("I work at a bank, and I run a small shop")
    [asked] = cards(out, "question")
    assert asked["title"] == "What are your usual hours for Bank and Shop?", (
        "the jobs came up a moment ago, dreams can wait"
    )
    free = {**HOURS, "title": "Shop", "role": "Shop", "days": [1, 4], "start": "18:00"}

    def again(prompt: str) -> Any:
        handle = next(x.split(" | ")[0] for x in prompt.splitlines() if "| What are your" in x)
        return {
            "reply": "Clear.",
            "week": [HOURS, {**free, "end": "20:00"}],
            "questions": [ask("When do you work on the shop?", handle)],
        }

    fake.script(again)
    out = a.say("The bank is 9 to 5, the shop Monday and Thursday from 6 to 8")
    assert cards(out, "question") == [], "they just said it"


def test_one_job_makes_her_wonder_about_others(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "Good.", "profile_changes": [BANK], "week": [HOURS]})
    out = a.say("I work at a bank, Sunday to Thursday 9 to 5")
    [asked] = cards(out, "question")
    assert asked["title"].startswith("Is Bank your only work, or is there more?")


def test_her_own_question_about_it_is_enough(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {
            "reply": "Nice.",
            "profile_changes": [BANK],
            "questions": [ask("And which hours does the bank need you?")],
        }
    )
    [asked] = cards(a.say("I work at a bank"), "question")
    assert asked["title"] == "And which hours does the bank need you?"
    fake.script({"reply": "Clear.", "week": [HOURS]})
    a.say("9 to 5")
    assert asked["entity_id"] not in [q["id"] for q in a.get("/questions")], "and it was answered"


def test_she_does_not_repeat_herself(a: Person, fake: FakeProvider) -> None:
    question = ask("What do you do all day?", "Q1")
    fake.script(
        {"reply": "Hi.", "questions": [question]}, {"reply": "Sure.", "questions": [question]}
    )
    first = cards(a.say("Hi"), "question")[0]["entity_id"]
    assert cards(a.say("Later"), "question") == []
    a.post(f"/questions/{first}/skip")
    assert "Q1 | What fills your days?" not in _prompt(a, fake), "they'd rather not say"
    other = ask("Do you like working early in the morning?")
    fake.script({"reply": "Hi.", "questions": [other]})
    second = cards(a.say("Hi"), "question")[0]["entity_id"]
    a.post(f"/questions/{second}/skip")
    fake.script({"reply": "Hi.", "questions": [ask("Do you like working early?")]})
    assert cards(a.say("Hi"), "question") == [], "even when she words it another way"


def _prompt(a: Person, fake: FakeProvider) -> str:
    a.say("Hello")
    return fake.prompts[-1]


def test_an_answer_in_their_own_words_counts(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "Hi.", "questions": [ask("Do you like quiet mornings?")]})
    question = cards(a.say("Hi"), "question")[0]["entity_id"]

    def answer(prompt: str) -> Any:
        handle = next(
            line.split(" | ")[0]
            for line in prompt.splitlines()
            if "quiet mornings" in line and line.startswith("Q")
        )
        return {"reply": "Noted.", "answered": [{"id": handle, "answer": "Loves them"}]}

    fake.script(answer)
    a.say("Oh yes, I love the mornings")
    assert question not in [q["id"] for q in a.get("/questions")]


def test_a_task_goes_to_the_job_it_is_for(a: Person, fake: FakeProvider) -> None:
    bank = a.post("/responsibilities", {"title": "Bank"})["id"]
    a.post("/responsibilities", {"title": "Shop"})
    task = {"ref": "N1", "title": "Audit", "role": "Bank"}
    fake.script({"reply": "Added.", "tasks_create": [task]})
    a.say("Prepare the audit for the bank")
    assert a.get("/tasks")["items"][0]["responsibility_id"] == bank
    a.post("/tasks", {"title": "Labels"})
    fake.script({"reply": "Ok.", "tasks_update": [{"id": "T1", "role": "R2", "reason": "For it"}]})
    a.say("That one is for the shop")
    assert "only for" not in fake.prompts[-1]


def test_what_can_wait_waits_in_the_plan_too(a: Person, fake: FakeProvider) -> None:
    a.post("/tasks", {"title": "Exams", "estimate_minutes": 60})
    fake.script(
        {
            "reply": "Tomorrow, then.",
            "tasks_update": [{"id": "T1", "not_before": "2027-01-12T09:00", "reason": "Tired"}],
            "replan": "week",
        }
    )
    a.say("I'm tired")
    [block] = a.get("/planner?from=2027-01-11&to=2027-01-17")["blocks"]
    assert block["starts_at"] == "2027-01-12T03:00:00Z"


EXAM = {
    "ref": "N1",
    "title": "Study anatomy",
    "due": "2027-02-01T09:00",
    "estimate_minutes": 600,
    "daily_minutes": 30,
    "part_of_day": "morning",
}


def _week(a: Person) -> list[Any]:
    blocks = a.get("/planner?from=2027-01-11&to=2027-01-17")["blocks"]
    return [b for b in blocks if b["status"] == "planned"]


def test_a_little_every_morning_is_a_plan(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "Half an hour each morning, then.", "tasks_create": [EXAM]})
    out = a.say("Help me study anatomy, a little every morning. The exam is on 1 February")
    [card] = cards(out, "task_created")
    assert "10 h" in card["detail"] and "30 min a day, in the morning" in card["detail"]
    plan = _week(a)
    assert len(plan) == 5 and len({b["starts_at"][:10] for b in plan}) == 5, "every working day"
    assert "at most 30m a day | in the morning" in _prompt(a, fake)


def test_an_hour_they_did_anyway_counts(a: Person, fake: FakeProvider) -> None:
    fake.script({"reply": "Ok.", "tasks_create": [{**EXAM, "part_of_day": "afternoon"}]})
    a.say("Help me study anatomy, a little every afternoon")
    before = _week(a)
    done = {"id": "T1", "actual_minutes": 60, "reason": "They said so"}
    fake.script({"reply": "Strong start.", "tasks_update": [done]})
    out = a.say("I did an hour of anatomy just now!")
    [card] = cards(out, "task_updated")
    assert card["detail"] == "1 h done, about 9 h to go"
    assert a.get("/tasks")["items"][0]["status"] == "in_progress"
    assert [b["starts_at"] for b in _week(a)] == [b["starts_at"] for b in before[1:]], (
        "that was enough for today"
    )
    [plan] = cards(out, "plan_proposal")
    assert plan["detail"].startswith("Study anatomy is off the plan today at")
    a.post(f"/activity/{card['undo_activity_id']}/undo")
    assert "60m of it done" not in _prompt(a, fake)


def test_classes_are_not_time_to_study_in(a: Person, fake: FakeProvider) -> None:
    classes = {**HOURS, "title": "Classes", "role": "Medicine", "end": "13:00", "takes": "busy"}
    fake.script({"reply": "Noted.", "week": [classes]})
    out = a.say("I study medicine, classes are Sunday to Thursday 9 to 1")
    [week] = cards(out, "week")
    assert week["detail"] == "Sun to Thu 09:00–13:00, busy there, so nothing is planned"
    [rhythm] = a.get("/life")["rhythms"]
    assert rhythm["takes"] == "none" and rhythm["responsibility_id"]
    assert not any("hours for" in c["title"] for c in cards(out, "question"))
    fake.script({"reply": "Ok.", "tasks_create": [{**EXAM, "part_of_day": None}]})
    a.say("I have to study anatomy half an hour a day")
    assert "busy there, no tasks fit in: R1" in fake.prompts[-1]
    assert _week(a) and all(b["starts_at"][11:13] >= "07" for b in _week(a)), "after one o'clock"


def test_hours_that_wait_for_a_yes_are_not_asked_again(a: Person, fake: FakeProvider) -> None:
    guess = {**HOURS, "user_said": False}
    fake.script({"reply": "Is that right?", "profile_changes": [BANK], "week": [guess]})
    out = a.say("I work at a bank in the mornings")
    assert not any("hours" in c["title"] for c in cards(out, "question"))
    assert len(a.get("/approvals")["items"]) == 1


def test_one_question_not_two_that_mean_the_same(a: Person, fake: FakeProvider) -> None:
    card = "Would you rather tackle a bit of anatomy first thing in the morning, or in tiny chunks?"
    fake.script(
        {
            "reply": "Anatomy is a slog. Do you prefer the dry stuff first thing in the morning, "
            "or in short daily bursts?",
            "questions": [ask(card)],
        }
    )
    assert a.say("Anatomy is so boring")["reply"]["content"] == "Anatomy is a slog."


def test_a_bad_night_is_remembered_for_some_days(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {
            "reply": "Then today stays light.",
            "memories": [
                {"kind": "episode", "content": "Sam hardly slept and is exhausted this week."},
                {"kind": "behavior", "content": "Sam is usually tired on Mondays."},
            ],
        }
    )
    a.say("I'm exhausted this week, hardly slept. Mondays always do that")
    kept = {m["kind"]: m["expires_at"] for m in a.get("/memories")}
    assert kept["episode"] == "2027-01-14T03:00:00Z", "nobody is tired forever"
    assert kept["behavior"] is None


def test_a_warning_is_given_once(a: Person, fake: FakeProvider) -> None:
    a.post(
        "/tasks", {"title": "Logo", "estimate_minutes": 900, "due_at": "2027-01-11T18:00:00+06:00"}
    )
    fake.script({"reply": "On it.", "replan": "week"}, {"reply": "Rest well.", "replan": "week"})
    assert "Logo doesn't fully fit." in a.say("Plan my work")["reply"]["content"]
    out = a.say("I'm tired")
    assert out["reply"]["content"] == "Rest well."
    assert cards(out, "plan_proposal") == []


def test_settings_change_when_asked(a: Person, fake: FakeProvider) -> None:
    fake.script(
        {"reply": "I'll keep quiet.", "settings": {"follow_up": "light", "sleep_end": "6:30"}}
    )
    out = a.say("Check in less, and I get up at 6:30")
    me = a.get("/me")
    assert (me["follow_up"], me["sleep_end"]) == ("light", "06:30:00")
    [card] = cards(out, "settings")
    assert card["lines"] == [
        {"label": "Checking in", "before": "close", "after": "light"},
        {"label": "Up at", "before": "07:30", "after": "06:30"},
    ]


def test_questions_are_private(a: Person, b: Person, sql: psycopg.Connection[Any]) -> None:
    question = start(a)[0]["cards"][0]["entity_id"]
    assert b.get("/questions") == []
    b.post(f"/questions/{question}/skip", expect=404)
    b.post(
        "/chat",
        {
            "text": "x",
            "client_message_id": "00000000-0000-0000-0000-000000000001",
            "answering": question,
        },
        expect=404,
    )
    assert a.get("/questions")[0]["id"] == question
    assert a.get("/export")["questions"][0]["id"] == question
