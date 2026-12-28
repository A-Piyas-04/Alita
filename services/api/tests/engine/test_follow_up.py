"""Following up: when she speaks, and when she keeps quiet."""

from datetime import time, timedelta

import pytest

from app.engine.nudges import FOLLOW_UP_MAX, Candidate, NudgePrefs, Sent, judge
from app.engine.reminders import allowed, of_plan, sittings

from .helpers import NOW, block, event, local, task, world

DAY = timedelta(hours=24)
P = NudgePrefs("Asia/Dhaka", time(22, 30), time(8), 5)


def told(w, style="close", now=NOW, **kw):
    return [(r.kind, r.entity_id, r.at) for r in of_plan(w, now, DAY, style, **kw)]


def day(*blocks):
    return world(tasks=[task(t) for t in "abc"], blocks=blocks)


APART = day(
    block("1", "a", local(11, 10), local(11, 11)),
    block("2", "b", local(11, 14), local(11, 15)),
)
IN_A_ROW = day(
    block("1", "a", local(11, 10), local(11, 11)),
    block("2", "b", local(11, 11, 10), local(11, 12)),
)
WITH_A_BREAK = day(
    block("1", "a", local(11, 10), local(11, 11)),
    block("2", "a", local(11, 11, 15), local(11, 12)),
)


def test_close_says_when_each_piece_starts_and_asks_how_it_went():
    assert told(APART) == [
        ("work_reminder", "1", local(11, 10)),
        ("check_in", "1", local(11, 11)),
        ("work_reminder", "2", local(11, 14)),
        ("check_in", "2", local(11, 15)),
    ]


def test_back_to_back_work_gets_one_note_that_does_both():
    assert told(IN_A_ROW) == [
        ("work_reminder", "1", local(11, 10)),
        ("check_in", "1", local(11, 11)),
        ("check_in", "2", local(11, 12)),
    ]
    middle = next(r for r in of_plan(IN_A_ROW, NOW, DAY, "close") if r.at == local(11, 11))
    assert middle.title == "How did Task a go?"
    assert middle.body == "Next is Task b at 11:10 AM."


def test_a_break_is_not_the_end():
    assert told(WITH_A_BREAK) == [
        ("work_reminder", "1", local(11, 10)),
        ("check_in", "2", local(11, 12)),
    ]
    assert [len(s) for s in sittings(WITH_A_BREAK.blocks)] == [2]


def test_steady_reminds_once_a_day_per_task():
    w = day(
        block("1", "a", local(11, 10), local(11, 11)),
        block("2", "a", local(11, 14), local(11, 15)),
        block("3", "a", local(12, 8), local(12, 9)),
    )
    starts = [x for x in told(w, "steady") if x[0] == "work_reminder"]
    assert starts == [("work_reminder", "1", local(11, 10)), ("work_reminder", "3", local(12, 8))]


def test_light_only_keeps_times_the_user_picked():
    w = day(
        block("1", "a", local(11, 10), local(11, 11)),
        block("2", "b", local(11, 14), local(11, 15), locked=True),
    )
    assert told(w, "light") == [("work_reminder", "2", local(11, 14))]


def test_no_answers_means_no_more_questions_but_the_reminders_stay():
    assert told(IN_A_ROW, asking=False) == [
        ("work_reminder", "1", local(11, 10)),
        ("work_reminder", "2", local(11, 11, 10)),
    ]


def test_settled_work_and_blocks_without_a_task_are_left_alone():
    w = day(
        block("1", "a", local(11, 10), local(11, 11), status="done"),
        block("2", None, local(11, 14), local(11, 15), habit_id="run"),
    )
    assert told(w) == []


def test_events_are_always_announced():
    w = world(events=[event("e", local(11, 10), local(11, 11))])
    assert [r.kind for r in of_plan(w, NOW, DAY, "light")] == ["event_reminder"]


@pytest.mark.parametrize("style", ["light", "steady", "close"])
def test_follow_ups_have_their_own_allowance(style):
    prefs = NudgePrefs(P.tz, P.quiet_start, P.quiet_end, 5, follow_up=style)
    ask = Candidate("check_in", "planning", "normal", "b")
    news = Candidate("deadline_soon", "monitoring", "normal", "t")
    most = FOLLOW_UP_MAX[style]
    follow_ups = [Sent(NOW - timedelta(minutes=5), False, "b", "check_in")] * most
    assert judge(ask, prefs, follow_ups[1:], NOW).action == "send"
    assert judge(ask, prefs, follow_ups, NOW).reason == "daily_cap"
    assert judge(news, prefs, follow_ups, NOW).action == "send"
    full = [Sent(NOW - timedelta(hours=1), False, f"x{i}", "deadline_soon") for i in range(5)]
    assert judge(ask, prefs, full, NOW).action == "send"
    assert judge(news, prefs, full, NOW).reason == "daily_cap"


def test_a_phone_on_its_own_keeps_the_same_promises():
    light = NudgePrefs(P.tz, P.quiet_start, P.quiet_end, 1, follow_up="light")
    found = of_plan(APART, NOW, DAY, "close")
    assert len(allowed(found, light, 0, "2027-01-11")) == 4
    late = day(block("1", "a", local(11, 22), local(11, 23)))
    kept = allowed(of_plan(late, NOW, DAY, "close"), P, 0, "2027-01-11")
    assert [r.kind for r in kept] == ["work_reminder"]  # nobody is asked at 11 PM
