from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app.engine import conversation as c

NOW = datetime(2027, 1, 11, 3, 0, tzinfo=UTC)


@pytest.mark.parametrize(
    ("intent", "text", "expected"),
    [
        ("request", "Move the demo to Friday", "open"),
        ("request", "What if I moved the demo to Friday?", "closed"),
        ("hypothetical", "Maybe I should quit one day", "closed"),
        ("request", "Hmm, suppose I dropped the course", "closed"),
        ("request", "I'm just thinking out loud here, maybe a new job", "closed"),
        ("request", "Look at my week but don't change anything", "closed"),
        ("talk", "This project is killing me", "talk"),
        ("question", "Can you move it to Friday?", "open"),
        ("request", "Finish the what if analysis", "open"),
    ],
)
def test_thinking_out_loud_changes_nothing(intent: str, text: str, expected: str) -> None:
    assert c.gate(intent, text) == expected


def test_the_last_thing_mentioned_comes_first() -> None:
    s = c.advance(c.State(), NOW, "The demo", [("task", "1", "Slides"), ("event", "2", "Demo")])
    s = c.advance(s, NOW, None, [("event", "2", "Demo")])
    assert [t.id for t in s.things] == ["2", "1"]
    assert s.topic == "The demo"


def test_an_interruption_leaves_the_first_topic_open() -> None:
    s = c.advance(c.State(), NOW, "Thesis plan", [])
    s = c.advance(s, NOW, "Dinner tonight", [])
    assert (s.topic, s.left_open) == ("Dinner tonight", ("Thesis plan",))
    back = c.advance(s, NOW, "thesis plan", [])
    assert (back.topic, back.left_open) == ("thesis plan", ("Dinner tonight",))


def test_it_survives_storage_and_fades_after_half_a_day() -> None:
    s = c.advance(c.State(), NOW, "Thesis", [("task", "1", "Outline")])
    assert c.load(s.dump(), NOW + timedelta(hours=1)) == s
    assert c.load(s.dump(), NOW + timedelta(hours=13)) == c.State()
    assert c.load({"topics": [{"nope": 1}]}, NOW) == c.State()


def test_only_so_much_is_kept() -> None:
    s = c.State()
    for i in range(20):
        s = c.advance(s, NOW, f"T{i}", [("task", str(i), f"Task {i}")])
    assert (len(s.topics), len(s.things)) == (c.TOPICS, c.THINGS)
