"""The conversation scenarios, answered by recordings of the real model (see evals/run.py)."""

from __future__ import annotations

import json
import subprocess

import pytest

from app.ai.fake import FakeProvider
from app.ai.schema_tools import sendable
from app.ai.schemas import TurnResult
from app.services import clock
from evals import scenarios
from tests.conftest import ROOT, Person

NOW, TZ, ALL = scenarios.load()


@pytest.mark.parametrize("scenario", ALL, ids=lambda s: s.id)
def test_recorded_answers_do_the_right_thing(
    a: Person, fake: FakeProvider, scenario: scenarios.Scenario
) -> None:
    clock.freeze(NOW)
    answer = json.loads((scenarios.RECORDED / f"{scenario.id}.json").read_text(encoding="utf8"))
    fake.script(answer)
    fake.likeness = (0.1, 0.5)  # its word matching is cruder than the real thing
    before = _counts(a)
    out = scenarios.ask(a, scenario, NOW, TZ)
    result = TurnResult.model_validate(answer)
    told = out["reply"]
    assert scenarios.judge(scenario, result, told["content"], told["cards"]) == []
    assert len(fake.prompts) == 1  # every handle existed, so nothing needed a repair
    if scenario.id in ("small_talk", "secret_not_stored"):
        assert _counts(a) == before
    if scenario.id == "missed_client_deadline":
        promise = a.get("/commitments")[0]
        assert (promise["status"], promise["promised_due_at"]) == ("open", "2027-01-10T12:00:00Z")


def _counts(a: Person) -> list[int]:
    return [
        len(a.get("/tasks")["items"]),
        len(a.get("/commitments")),
        len(a.get("/memories")),
        len(a.get("/approvals")["items"]),
    ]


def test_an_overloaded_day_is_worked_out_by_code(a: Person, fake: FakeProvider) -> None:
    clock.freeze(NOW)
    scenario = next(s for s in ALL if s.id == "overload")
    scenarios.ask(a, scenario, NOW, TZ)
    prompt = fake.prompts[0]
    assert "Doesn't fit: 5 h of work is due by tonight" in prompt
    assert "Has to wait, say so by name: T3 Side project." in prompt


def test_the_spec_is_the_same_as_the_code() -> None:
    checked = subprocess.run(
        ["node", "scripts/sync-spec.mjs", "--check"], cwd=ROOT, capture_output=True, text=True
    )
    assert checked.returncode == 0, checked.stderr


def test_the_schema_carries_nothing_gemini_refuses() -> None:
    """It answered 400 to bounds, lengths and patterns in a schema this wide."""
    text = json.dumps(sendable(TurnResult))
    for word in ("minimum", "maximum", "maxItems", "maxLength", '"pattern"', "$ref", "anyOf"):
        assert word not in text
    assert "YYYY-MM-DDTHH:MM" in text
    top = sendable(TurnResult)
    assert list(top["properties"])[-1] == "reply"
    assert {"tasks_create", "memories", "replan", "reply"} <= set(top["required"])


def test_what_the_model_forgets_must_be_stated() -> None:
    """Left out it means no: she asks for an OK on what she was just told, or weighs nothing."""
    top = sendable(TurnResult)
    assert "decision" in top["required"]
    assert top["properties"]["decision"]["type"] == ["object", "null"]
    lists = top["properties"]
    assert "user_confirmed" in lists["tasks_update"]["items"]["required"]
    assert "user_said" in lists["profile_changes"]["items"]["required"]
    assert "user_said" in lists["week"]["items"]["required"]


def test_with_open_questions_nobody_is_sure() -> None:
    choice = {
        "title": "Which offer",
        "options": ["A - x - y - z"],
        "recommendation": "A",
        "confidence": "high",
        "what_would_change_it": "Debt",
    }
    sure = TurnResult.model_validate({"reply": "x", "decision": choice})
    asking = TurnResult.model_validate(
        {"reply": "x", "decision": choice, "questions": [{"question": "Any debt?", "why": "x"}]}
    )
    assert sure.decision and sure.decision.confidence == "high"
    assert asking.decision and asking.decision.confidence == "medium"


def test_harmless_time_formats_arent_worth_a_repair() -> None:
    made = TurnResult.model_validate(
        {
            "reply": "x",
            "events_create": [{"ref": "N1", "title": "x", "start": "2027-01-12T11:00:00"}],
            "tasks_create": [{"ref": "N2", "title": "x", "due": "2027-01-14"}],
        }
    )
    assert made.events_create[0].start == "2027-01-12T11:00"
    assert made.tasks_create[0].due == "2027-01-14T23:59"
