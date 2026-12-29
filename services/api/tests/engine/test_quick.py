from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from app.engine import quick
from app.engine.types import Prefs

# Monday 11 January 2027, 09:00 in Dhaka.
NOW = datetime(2027, 1, 11, 3, 0, tzinfo=UTC)
PREFS = Prefs(tz="Asia/Dhaka")


def dhaka(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2027, 1, day, hour, minute, tzinfo=UTC) - timedelta(hours=6)


@pytest.mark.parametrize(
    ("text", "what"),
    [
        ("What's next?", "next"),
        ("Hey ALITA, what is next", "next"),
        ("what’s on today?", "today"),
        ("Show me my day please", "today"),
        ("How does my day look?", "today"),
        ("What do I have tomorrow?", "tomorrow"),
        ("What does my day look like tomorrow?", "tomorrow"),
        ("How is my day tomorrow", "tomorrow"),
        ("What does my schedule look like?", "today"),
        ("How does my week look?", "week"),
        ("Show me my week", "week"),
        ("How much time do I have left today?", "free"),
        ("Undo that.", "undo"),
    ],
)
def test_plain_questions(text: str, what: str) -> None:
    found = quick.read(text, NOW, PREFS)
    assert found is not None and found.what == what


@pytest.mark.parametrize(
    "text",
    [
        "What's next for my career?",
        "What's on today and should I skip it?",
        "Undo the plan you made for Friday and start again",
        "Tomorrow is a bad day",
        "Remind me to call Sam and to buy milk at 5",
        "Remind me about the demo on Friday at 5",
        "Remind me when I get home to call Sam",
        "Remind me",
    ],
)
def test_everything_else_goes_to_her(text: str) -> None:
    assert quick.read(text, NOW, PREFS) is None


@pytest.mark.parametrize(
    ("text", "about", "at", "repeat"),
    [
        ("Remind me in 10 minutes to check the oven", "Check the oven", dhaka(11, 9, 10), "none"),
        ("remind me in an hour to call my mother", "Call your mother", dhaka(11, 10), "none"),
        ("Remind me to stretch in half an hour", "Stretch", dhaka(11, 9, 30), "none"),
        ("Remind me at 5 to call Sam", "Call Sam", dhaka(11, 17), "none"),
        ("Remind me at 8 to call Sam", "Call Sam", dhaka(11, 20), "none"),
        ("Remind me tomorrow at 9 to pay rent", "Pay rent", dhaka(12, 9), "none"),
        ("Remind me to pay rent at 9:30 pm tomorrow", "Pay rent", dhaka(12, 21, 30), "none"),
        ("Remind me to pay rent tomorrow at 9:30 pm", "Pay rent", dhaka(12, 21, 30), "none"),
        ("Remind me at 5 am to catch the train", "Catch the train", dhaka(12, 5), "none"),
        ("Remind me at 7:45 every weekday to take my pills", "Take your pills", None, "weekdays"),
        ("Remind me at 21:00 daily to journal", "Journal", dhaka(11, 21), "daily"),
    ],
)
def test_reminders(text: str, about: str, at: datetime | None, repeat: str) -> None:
    found = quick.read(text, NOW, PREFS)
    assert found is not None
    assert (found.what, found.text, found.repeat) == ("remind", about, repeat)
    assert at is None or found.at == at


def test_a_repeated_reminder_keeps_its_time_on_the_clock() -> None:
    friday = dhaka(15, 7)
    assert quick.following(friday, "daily", "Asia/Dhaka", friday) == dhaka(16, 7)
    assert quick.following(friday, "weekdays", "Asia/Dhaka", friday) == dhaka(18, 7)
    assert quick.following(friday, "weekly", "Asia/Dhaka", friday) == dhaka(22, 7)
    assert quick.following(friday, "none", "Asia/Dhaka", friday) is None
    # Missed for a while: it goes on from now, not through every day it wasn't heard.
    assert quick.following(friday, "daily", "Asia/Dhaka", dhaka(20, 12)) == dhaka(21, 7)
    # Clocks change in New York on 14 March 2027.
    before = datetime(2027, 3, 13, 13, 0, tzinfo=UTC)
    assert quick.following(before, "daily", "America/New_York", before) == datetime(
        2027, 3, 14, 12, 0, tzinfo=UTC
    )


@pytest.mark.parametrize(
    ("said", "means"),
    [
        ("Yes, do it", "yes"),
        ("approve that", "yes"),
        ("ok go ahead, please", "yes"),
        ("Yes.", "yes"),
        ("sounds good", "yes"),
        ("No, leave it as it is", "no"),
        ("no thanks", "no"),
        ("don't do that", "no"),
        ("yes, but on Friday", None),
        ("do it tomorrow", None),
        ("yes and also call Rafi", None),
        ("Okay", None),
        ("not yet", None),
    ],
)
def test_a_plain_yes_or_no(said: str, means: str | None) -> None:
    assert quick.consent(said) == means
