from __future__ import annotations

from datetime import UTC, datetime, time, timedelta

import pytest
from hypothesis import given
from hypothesis import strategies as st

from app.engine import cadence, steps
from app.engine.cadence import Cadence
from app.engine.steps import Step

DHAKA, YORK = "Asia/Dhaka", "America/New_York"
# Monday 11 January 2027, 09:00 in Dhaka.
NOW = datetime(2027, 1, 11, 3, tzinfo=UTC)


@pytest.mark.parametrize(
    ("c", "comes", "said"),
    [
        (Cadence("day", time(8)), "2027-01-12T02:00", "every day at 8 AM"),
        (Cadence("day", time(9, 30)), "2027-01-11T03:30", "every day at 9:30 AM"),
        (Cadence("day", time(9)), "2027-01-12T03:00", "every day at 9 AM"),  # not twice
        (Cadence("week", time(8), frozenset({1})), "2027-01-18T02:00", "every Monday at 8 AM"),
        (Cadence("week", time(18), frozenset({5})), "2027-01-15T12:00", None),
        (Cadence("week", time(8)), "2027-01-12T02:00", "every day at 8 AM"),
        (Cadence("month", time(9), month_day=1), "2027-02-01T03:00", None),
        (
            Cadence("month", time(9), month_day=31),
            "2027-01-31T03:00",
            "on the 31st of every month at 9 AM",
        ),
    ],
)
def test_when_it_comes_back(c: Cadence, comes: str, said: str | None) -> None:
    assert cadence.next_run(c, NOW, DHAKA) == datetime.fromisoformat(comes).replace(tzinfo=UTC)
    if said:
        assert cadence.words(c, DHAKA).lower() == said.lower()
    assert cadence.read(c.stored()) == c


def test_eight_stays_eight_when_the_clocks_change() -> None:
    before = datetime(2027, 3, 13, 14, tzinfo=UTC)  # the day before, in New York
    found = cadence.next_run(Cadence("day", time(8)), before, YORK)
    assert found == datetime(2027, 3, 14, 12, tzinfo=UTC)
    # The 31st comes on the last day of February.
    late = datetime(2027, 2, 1, tzinfo=UTC)
    assert cadence.next_run(Cadence("month", time(8), month_day=31), late, DHAKA).day == 28


def test_steps_wait_for_what_they_need() -> None:
    plan = [Step(1), Step(2), Step(3, (1, 2)), Step(4, (3,))]
    assert steps.ready(plan, NOW) == [1, 2]
    plan = [Step(1, status="done"), Step(2, status="failed"), *plan[2:]]
    assert steps.ready(plan, NOW) == [3]  # one of the two is better than nothing
    plan = [Step(1, status="skipped"), Step(2, status="failed"), Step(3, (1, 2)), Step(4, (3,))]
    settled = steps.settle(plan)
    assert [s.status for s in settled] == ["skipped", "failed", "skipped", "skipped"]
    assert steps.over(settled) and steps.outcome(settled, True) == "failed"
    later = NOW + timedelta(minutes=5)
    assert steps.ready([Step(1, not_before=later)], NOW) == []
    assert steps.resumes([Step(1, not_before=later)]) == later


def test_how_it_ended_is_not_a_matter_of_words() -> None:
    done, failed = Step(1, status="done"), Step(2, status="failed")
    assert steps.outcome([done], complete=True) == "done"
    assert steps.outcome([done], complete=False) == "partly"
    assert steps.outcome([done, failed], complete=True) == "partly"
    assert steps.outcome([failed], complete=True) == "failed"


def test_results_go_where_the_plan_left_room() -> None:
    found = {1: "ten papers, see {{S2}}", 2: "secret"}
    assert steps.fill("Use {{S1}} and {{ S9 }}.", found) == "Use ten papers, see {{S2}} and ."
    assert steps.refers("{{S1}} {{ S12 }} {{title}}") == [1, 12]
    assert steps.renumber("{{S7}} {{S8}}", {7: 2}) == "{{S2}} "


@given(
    st.lists(
        st.tuples(st.integers(0, 12), st.lists(st.integers(0, 12), max_size=4), st.just([])),
        max_size=10,
    ),
    st.lists(st.sampled_from(["done", "failed", "skipped"]), min_size=10, max_size=10),
)
def test_every_plan_comes_to_an_end(wanted, fates) -> None:  # type: ignore[no-untyped-def]
    needs = steps.in_order(wanted)
    assert all(a < n for n, after in enumerate(needs, 1) for a in after)
    plan = [Step(n, after) for n, after in enumerate(needs, 1)]
    for _ in range(len(plan) + 1):
        plan = steps.settle(plan)
        now = steps.ready(plan, NOW)
        assert now or steps.over(plan)
        plan = [Step(s.n, s.after, fates[s.n - 1]) if s.n in now else s for s in plan]
    assert steps.over(plan)
