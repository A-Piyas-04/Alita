from __future__ import annotations

import itertools
from dataclasses import replace
from datetime import date, time

import pytest

from app.engine import wishes
from app.engine.availability import PERSONAL, WORK, windows
from app.engine.dates import to_local
from app.engine.scheduler import plan
from app.engine.types import PlanRules

from .helpers import NOW, PREFS, local, task, with_prefs, world


@pytest.mark.parametrize(
    ("said", "rules"),
    [
        ("Never plan anything before 10am", PlanRules(not_before=time(10))),
        ("Start work at 9:30", PlanRules(not_before=time(9, 30))),
        ("No work after 9pm.", PlanRules(not_after=time(21))),
        ("Nothing after 9", PlanRules(not_after=time(21))),
        ("Stop by 18:00", PlanRules(not_after=time(18))),
        ("Sessions no longer than 45 minutes", PlanRules(longest=45)),
        ("I like 50-minute blocks", PlanRules(longest=50)),
        ("At most 4 hours of work a day", PlanRules(most_a_day=240)),
        ("Leave 20 minutes between sessions", PlanRules(gap=20)),
        ("Give me a 15 min break", PlanRules(gap=15)),
        ("Keep Fridays free", PlanRules(free_days=frozenset({5}))),
        ("No work on weekends", PlanRules(free_days=frozenset({6, 7}))),
        ("Don't schedule anything on Sunday and Monday", PlanRules(free_days=frozenset({7, 1}))),
        (
            "No work after 8pm; max 60 minute sessions",
            PlanRules(not_after=time(20), longest=60),
        ),
    ],
)
def test_common_wishes_become_limits(said: str, rules: PlanRules) -> None:
    understood = wishes.read(said)
    assert understood.rules == rules
    assert understood.lines


@pytest.mark.parametrize(
    "said",
    [
        None,
        "",
        "Be kind to me",
        "Prefer deep work in the mornings",
        "Nothing after 6 on Fridays",  # a rule for one weekday: not something it can hold
        "Keep Friday evenings free",
        "Always finish the thesis before the job",
        "Break big tasks into small steps",
    ],
)
def test_what_it_cant_hold_is_left_to_the_model(said: str | None) -> None:
    understood = wishes.read(said)
    assert understood.rules == PlanRules()
    assert understood.lines == ()


MONDAY = date(2027, 1, 11)


def test_hours_are_cut_for_work_and_not_for_personal_time() -> None:
    prefs = with_prefs(rules=PlanRules(not_before=time(11), not_after=time(18)))
    [day] = windows(MONDAY, prefs, WORK)
    assert (day.start, day.end) == (local(11, 11), local(11, 18))
    assert windows(MONDAY, prefs, PERSONAL) == windows(MONDAY, PREFS, PERSONAL)
    free = replace(prefs, rules=PlanRules(free_days=frozenset({1})))
    assert windows(MONDAY, free, WORK) == []


def test_the_plan_keeps_to_them() -> None:
    rules = PlanRules(not_after=time(17), longest=45, gap=30, most_a_day=90)
    w = world(prefs=with_prefs(rules=rules), tasks=[task("a", est=180), task("b", est=60)])
    out = plan(w, NOW, "week")
    assert out.add
    per_day: dict[date, int] = {}
    placed = sorted(out.add, key=lambda p: p.starts_at)
    for p in placed:
        assert p.interval.minutes <= 45
        assert to_local(p.ends_at, PREFS.tz).time() <= time(17)
        day = to_local(p.starts_at, PREFS.tz).date()
        per_day[day] = per_day.get(day, 0) + p.interval.minutes
    assert max(per_day.values()) <= 90
    for one, two in itertools.pairwise(placed):
        assert (two.starts_at - one.ends_at).total_seconds() >= 30 * 60
