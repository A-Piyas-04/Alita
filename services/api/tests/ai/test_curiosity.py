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
    assert a.get("/questions") == [], "and the opening question answered itself"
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
