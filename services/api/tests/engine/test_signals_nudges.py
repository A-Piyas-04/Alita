from dataclasses import replace
from datetime import date, time, timedelta

import pytest

from app.engine import nudges
from app.engine.nudges import (
    Candidate,
    NudgePrefs,
    Ruling,
    Sent,
    after_brief,
    batch,
    effective_severity,
    judge,
    names,
)
from app.engine.signals import (
    AreaFact,
    DraftFact,
    GoalFact,
    PersonFact,
    Snapshot,
    detect,
    week_start,
)
from app.engine.types import Commitment

from .helpers import NOW, block, event, local, task, world


def kinds(snapshot, now=NOW):
    return {(s.kind, s.severity) for s in detect(snapshot, now)}


def test_nothing_wrong_means_silence():
    assert detect(Snapshot(world(tasks=[task("a", local(20, 18))])), NOW) == []


def test_deadlines():
    soon = Snapshot(world(tasks=[task("a", local(11, 20), est=30)]))
    assert kinds(soon) == {("deadline_soon", "normal")}
    very = Snapshot(world(tasks=[task("a", local(11, 12), est=30)]))
    assert kinds(very) == {("deadline_soon", "urgent")}
    risk = Snapshot(world(tasks=[task("a", local(11, 12), est=300)]))
    assert kinds(risk) == {("deadline_at_risk", "urgent")}
    later = Snapshot(world(tasks=[task("a", local(14, 9), est=5000)]))
    assert kinds(later) == {("deadline_at_risk", "normal")}
    ignored = [task("a", local(11, 12), due_kind="soft"), task("b", local(10, 9))]
    assert detect(Snapshot(world(tasks=ignored)), NOW) == []


def test_promises_both_ways():
    mine = Commitment("c", "the auth feature", promised_due_at=local(10, 18), who="Rafi")
    theirs = Commitment("d", "the invoice", "they_owe", promised_due_at=local(10, 18))
    waiting = Commitment("e", "x", promised_due_at=local(10, 18), status="renegotiating")
    found = detect(Snapshot(world(commitments=[mine, theirs, waiting])), NOW)
    assert [(s.kind, s.severity) for s in found] == [
        ("commitment_overdue", "urgent"),
        ("follow_up_due", "normal"),
    ]
    assert found[0].title == "You promised Rafi the auth feature"
    assert "someone still owes you" in found[1].title


def test_unanswered_messages_after_three_days():
    old = DraftFact("d", "Rafi", NOW - timedelta(days=3))
    new = DraftFact("e", "Nadia", NOW - timedelta(days=2))
    found = detect(Snapshot(world(), drafts=(old, new)), NOW)
    assert [s.entity_id for s in found] == ["d"]


def test_conflicts_and_overload():
    events = [event("a", local(11, 14), local(11, 16)), event("b", local(11, 15), local(11, 17))]
    assert kinds(Snapshot(world(events=events))) == {("conflict", "urgent")}
    far = [event("a", local(14, 14), local(14, 16)), event("b", local(14, 15), local(14, 17))]
    assert kinds(Snapshot(world(events=far))) == {("conflict", "normal")}
    full = world(
        tasks=[task("t", est=600)],
        blocks=[block("b", "t", local(12, 9), local(12, 20))],
    )
    found = detect(Snapshot(full), NOW)
    assert [s.kind for s in found] == ["overload"] and found[0].title == "Tomorrow is too full"


def test_task_patterns():
    slipping = task("a", postponed_count=3)
    assert kinds(Snapshot(world(tasks=[slipping]))) == {("postponed", "normal")}
    two = [task("a"), task("b", depends_on=("a",)), task("c", depends_on=("a",))]
    assert kinds(Snapshot(world(tasks=two))) == {("blocking", "normal")}
    one_urgent = [task("a", est=30), task("b", local(12, 18), est=30, depends_on=("a",))]
    assert ("blocking", "normal") in kinds(Snapshot(world(tasks=one_urgent)))
    assert detect(Snapshot(world(tasks=[task("a", status="done", postponed_count=9)])), NOW) == []


def test_goals_people_and_areas():
    goals = (
        GoalFact("g", "Learn Rust", NOW - timedelta(days=22)),
        GoalFact("h", "Thesis", NOW - timedelta(days=20)),
    )
    people = (
        PersonFact("p", "Nadia", 14, NOW - timedelta(days=15), NOW),
        PersonFact("q", "Rafi", 14, None, NOW - timedelta(days=3)),
        PersonFact("r", "Sam", None, None, NOW - timedelta(days=300)),
    )
    found = detect(Snapshot(world(), goals=goals, people=people), NOW)
    assert [(s.kind, s.entity_id, s.severity) for s in found] == [
        ("stale_goal", "g", "low"),
        ("contact_due", "p", "low"),
    ]
    areas = (
        AreaFact("a", "Family", 240, 30),
        AreaFact("b", "Social", None, 0),
        AreaFact("c", "Play", 60, 60),
    )
    assert detect(Snapshot(world(), areas=areas), NOW) == []
    friday = local(15, 12)
    assert [s.entity_id for s in detect(Snapshot(world(), areas=areas), friday)] == ["a"]


def test_week_follows_the_weekend():
    assert week_start(date(2027, 1, 11), frozenset({5, 6})) == date(2027, 1, 10)
    assert week_start(date(2027, 1, 11), frozenset({6, 7})) == date(2027, 1, 11)
    assert week_start(date(2027, 1, 11), frozenset()) == date(2027, 1, 11)


P = NudgePrefs("Asia/Dhaka", time(22, 30), time(8), 5)


def cand(severity="normal", subject="t1", kind="deadline_soon", **kw):
    return Candidate(kind, kw.pop("agent", "monitoring"), severity, subject, **kw)


def sent(n, now=NOW, urgent=False):
    return [Sent(now - timedelta(hours=1), urgent, f"x{i}") for i in range(n)]


def test_judge_in_order():
    off = NudgePrefs(P.tz, P.quiet_start, P.quiet_end, 5, off_agents=frozenset({"monitoring"}))
    assert judge(cand(), off, [], NOW).reason == "agent_off"
    muted = NudgePrefs(P.tz, P.quiet_start, P.quiet_end, 5, off_kinds=frozenset({"deadline_soon"}))
    assert judge(cand(), muted, [], NOW).reason == "type_off"
    assert judge(cand("low"), P, [], NOW).reason == "low_severity"
    paused = NudgePrefs(P.tz, P.quiet_start, P.quiet_end, 5, paused_until=local(12, 4))
    assert judge(cand("urgent"), paused, [], NOW).until == local(12, 4)
    assert judge(cand(), P, [], NOW).action == "send"


def test_quiet_hours_hold_until_morning_unless_it_cannot_wait():
    night = local(11, 23)
    assert judge(cand(), P, [], night).until == local(12, 8)
    assert judge(cand("urgent"), P, [], night).action == "hold"
    assert judge(cand("urgent", acts_before=local(12, 7)), P, [], night).action == "send"
    assert judge(cand("urgent", acts_before=local(12, 9)), P, [], night).action == "hold"
    assert judge(cand("normal", acts_before=local(12, 7)), P, [], night).action == "hold"


def test_the_brief_speaks_first():
    assert after_brief(time(8), time(8, 15)) == time(8, 20)
    assert after_brief(time(8), time(11)) is None
    assert after_brief(time(8), time(7)) is None
    early = NudgePrefs("Asia/Dhaka", time(22, 30), time(8), 5, after_brief=time(8, 20))
    waking = local(12, 8, 5)
    assert judge(cand("urgent"), early, [], waking).until == local(12, 8, 20)
    assert judge(cand("urgent", acts_before=waking + timedelta(minutes=9)), early, [], waking) == (
        Ruling("send")
    )
    assert judge(cand(), early, [], local(12, 8, 20)).action == "send"


def test_cap_and_urgent_extra():
    assert judge(cand(), P, sent(4), NOW).action == "send"
    assert judge(cand(), P, sent(5), NOW).reason == "daily_cap"
    assert judge(cand("urgent"), P, sent(5), NOW).action == "send"
    assert judge(cand("urgent"), P, sent(7), NOW).action == "send"
    assert judge(cand("urgent"), P, sent(8), NOW).reason == "daily_cap"


def test_same_subject_within_twelve_hours():
    recent = [Sent(NOW - timedelta(hours=11), False, "t1")]
    assert judge(cand(), P, recent, NOW).reason == "same_subject"
    old = [Sent(NOW - timedelta(hours=13), False, "t1")]
    assert judge(cand(), P, old, NOW).action == "send"
    assert judge(cand(subject=None), P, recent, NOW).action == "send"


@pytest.mark.parametrize(
    ("severity", "history", "result"),
    [
        ("urgent", ["dismissed"] * 3, "normal"),
        ("normal", ["dismissed"] * 4, "low"),
        ("low", ["dismissed"] * 3, "low"),
        ("normal", ["dismissed", "acted", "dismissed"], "normal"),
        ("normal", ["dismissed"] * 2, "normal"),
    ],
)
def test_three_dismissals_lower_a_kind(severity, history, result):
    assert effective_severity(severity, history) == result


def test_batching():
    assert batch([("A", "a")]) == ("A", "a")
    assert batch([("A.", "a"), ("B", "b"), ("C", "c")]) == ("A., and 2 more", "A. B. C.")


@pytest.mark.parametrize(
    ("title", "text", "said"),
    [
        ("You promised Farhan Slides", "You promised Farhan Slides. It was yesterday.", True),
        ("You promised Farhan Slides", "Farhan still waits for the slides you promised.", True),
        ("You promised Farhan Slides", "The lab report decides today.", False),
        ("A to B", "A to B", False),
    ],
)
def test_knows_what_was_already_said(title: str, text: str, said: bool) -> None:
    assert names(title, text) is said


def test_what_was_asked_for_is_never_swallowed_by_the_cap():
    for kind in nudges.REQUESTED:
        asked = Candidate(kind, "planning", "normal", "t1")
        assert judge(asked, P, sent(30), NOW).action == "send"
    # And it leaves the day's room to her own news.
    mine = [Sent(NOW - timedelta(minutes=i), False, None, "event_reminder") for i in range(9)]
    assert judge(cand(), P, mine, NOW).action == "send"


def test_a_reminder_for_an_exact_time_comes_at_that_time():
    night = NOW + timedelta(hours=17)
    exact = Candidate("reminder", "planning", "normal", None)
    assert judge(exact, replace(P, paused_until=night + timedelta(days=1)), [], night).action == (
        "send"
    )
