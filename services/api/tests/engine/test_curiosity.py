from dataclasses import replace
from datetime import timedelta

from app.engine.curiosity import (
    Gap,
    Known,
    Role,
    Slipped,
    familiarity,
    fresh,
    gaps,
    may_ask,
)

from .helpers import NOW, WEEK, event, frame, local, task, with_prefs, world

BANK, SHOP = Role("bank", "Bank", "professional"), Role("shop", "Shop", "professional")


def known(**kw):
    w = kw.pop("world", None) or world(prefs=kw.pop("prefs", with_prefs()))
    return Known(w, kw.pop("since", NOW), **kw)


def topics(k):
    return [g.topic for g in gaps(k, NOW)]


def test_the_first_question_is_the_broadest():
    found = gaps(known(), NOW)
    assert found[0].topic == "roles" and "every job" in found[0].question
    assert "energy" not in topics(known()), "details wait until the outline is there"


def test_every_job_is_asked_for_its_own_hours():
    found = topics(known(roles=(BANK, SHOP)))
    assert found[:2] == ["hours:bank", "hours:shop"]
    first, second = gaps(known(roles=(BANK, SHOP)), NOW)[:2]
    assert first.question == "What are your usual hours for Bank and Shop?", "asked in one go"
    assert second.question == "What are your usual hours for Shop?"
    assert "more_roles" not in found


def test_one_job_is_not_assumed_to_be_everything():
    found = topics(known(roles=(BANK,)))
    assert found[:2] == ["hours:bank", "more_roles"]


def test_being_a_father_has_no_working_hours():
    assert not any(
        t.startswith("hours") for t in topics(known(roles=(Role("dad", "Dad", "family"),)))
    )


def test_a_job_before_getting_up_raises_the_question_of_sleep():
    bakery = frame("bakery", "own", 6, 14, "123456")
    found = gaps(known(prefs=with_prefs(frames=(bakery,)), roles=(Role("bakery", "Bakery"),)), NOW)
    asked = next(g for g in found if g.topic == "sleep")
    assert "Bakery starts at 06:00" in asked.question
    assert "sleep" not in topics(known(prefs=with_prefs(frames=WEEK), roles=(BANK,)))


def test_known_hours_lead_to_the_time_around_them():
    k = known(prefs=with_prefs(frames=WEEK[:1]), roles=(BANK,))
    found = [g for g in gaps(k, NOW) if g.topic != "more_roles"]
    assert found[0].topic == "open_time" and "Outside Bank" in found[0].question
    assert [g.topic for g in found[:3]] == ["open_time", "free_time", "energy"]


def test_several_jobs_with_hours_say_enough_about_open_time():
    k = known(prefs=with_prefs(frames=WEEK[:2]), roles=(BANK, SHOP))
    assert topics(k)[0] == "free_time", "they said when they work on what, so rest comes first"
    assert "open_time" not in topics(k)
    k = known(prefs=with_prefs(frames=WEEK[:1]), roles=(BANK,))
    assert "open_time" in topics(k)[:2]


def test_a_known_life_leaves_no_basic_questions():
    prefs = with_prefs(frames=WEEK, preferred_part="morning")
    k = known(prefs=prefs, roles=(BANK, SHOP), goals=1, people=1, habits=1)
    assert gaps(k, NOW) == []
    assert familiarity([]) == "known"


def test_tasks_raise_only_questions_that_change_the_plan():
    prefs = with_prefs(frames=WEEK, preferred_part="morning")
    tasks = [
        task("vague", est=None, importance=5, role="bank"),
        task("whose", est=60),
        task("clear", est=60, role="shop"),
        task("slow", est=60, role="shop"),
        task("undated", est=60, role="bank", importance=4),
        task("mine", personal=True),
    ]
    k = known(
        world=world(prefs=prefs, tasks=tasks),
        roles=(BANK, SHOP),
        goals=1,
        people=1,
        habits=1,
        slipped=(Slipped("slow", "Task slow", 3), Slipped("clear", "Task clear", 1)),
    )
    found = gaps(k, NOW)
    assert [g.topic for g in found] == [
        "missed:slow",
        "task_role:whose",
        "task_time:vague",
        "task_due:undated",
    ]
    assert found[1].options == ("Bank", "Shop", "Just for me")


def test_answered_and_skipped_things_rest_for_a_while():
    found = gaps(known(roles=(BANK,)), NOW)
    settled = {
        "hours:bank": ("answered", NOW - timedelta(days=10)),
        "more_roles": ("skipped", NOW - timedelta(days=40)),
        "energy": ("skipped", NOW - timedelta(days=4)),
        "goals": ("open", NOW),
    }
    left = [g.topic for g in fresh(found, settled, NOW)]
    assert "hours:bank" not in left and "energy" not in left
    assert "more_roles" in left and "goals" in left


def test_how_well_she_knows_someone():
    def g(topic):
        return Gap(topic, "?", "", (), 1)

    assert familiarity([g("roles")]) == "new"
    assert familiarity([g("hours:a"), g("energy"), g("goals")]) == "new"
    assert familiarity([g("hours:a"), g("hours:b")]) == "learning"
    assert familiarity([g("people"), g("task_time:x")]) == "known"


def test_a_good_moment_to_ask():
    free, busy = world(), world(events=[event("e", local(11, 8), local(11, 10))])
    ago = NOW - timedelta(hours=4)
    assert may_ask(free, "new", NOW, None, 0)
    assert not may_ask(busy, "new", NOW, None, 0), "not in the middle of something"
    assert may_ask(free, "new", NOW, ago, 0)
    assert not may_ask(free, "known", NOW, ago, 0), "a friend doesn't interview you"
    assert not may_ask(free, "new", NOW, ago, 1), "the last one is still open"
    assert may_ask(free, "new", NOW, NOW - timedelta(hours=21), 1)
    assert not may_ask(free, "new", NOW, NOW - timedelta(days=5), 3)


def test_after_some_days_she_asks_about_herself():
    k = known(prefs=with_prefs(frames=WEEK), roles=(BANK,), since=NOW - timedelta(days=4))
    assert "follow_up" in topics(k)
    assert "follow_up" not in topics(replace(k, since=NOW))
    assert "open_time" not in topics(
        known(prefs=with_prefs(frames=(frame("f", "any", 9, 12),)), roles=(BANK,))
    )
