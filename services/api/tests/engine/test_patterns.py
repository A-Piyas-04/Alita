"""What really happened, turned into something to plan with. Few samples mean no conclusion."""

from datetime import timedelta

from app.engine.patterns import Sitting, balance, best_parts, insights
from app.engine.types import Lane

from .helpers import NOW, WEEK, block, local, task, with_prefs, world

TZ = "Asia/Dhaka"
NAMES = {"bank": "Bank", "shop": "Shop"}


def sittings(hour, done, missed, role=None, minutes=60):
    start = local(4, hour)
    return [
        Sitting(start - timedelta(days=i), minutes, i < done, role) for i in range(done + missed)
    ]


def test_a_few_evenings_prove_nothing():
    assert best_parts(sittings(10, 4, 0) + sittings(20, 0, 2), TZ) == ()
    assert insights(sittings(10, 4, 0), TZ, NAMES) == []


def test_when_work_really_gets_done():
    history = sittings(10, 8, 1) + sittings(20, 2, 6)
    assert best_parts(history, TZ) == ((None, "morning"),)
    assert insights(history, TZ, NAMES) == [
        "Planned work gets done 8 times out of 9 in the morning, 2 out of 8 in the evening."
    ]


def test_each_job_has_its_own_rhythm():
    history = sittings(10, 6, 0, "bank") + sittings(20, 1, 5, "bank")
    history += sittings(20, 6, 0, "shop") + sittings(10, 0, 5, "shop")
    assert dict(best_parts(history, TZ)) == {"bank": "morning", "shop": "evening"}
    assert "Bank gets done 6 times out of 6 in the morning, 1 out of 6 in the evening." in (
        insights(history, TZ, NAMES)
    )


def test_no_real_difference_is_no_finding():
    assert best_parts(sittings(10, 6, 2) + sittings(20, 5, 2), TZ) == ()


def test_what_each_job_needs_against_what_it_has():
    prefs = with_prefs(frames=WEEK)
    w = world(
        prefs=prefs,
        tasks=[
            task("ledger", local(14, 17), est=120, role="bank"),
            task("audit", est=60, role="bank"),
            task("stock", local(16, 20), est=600, role="shop"),
            task("own", est=30),
            task("gym", est=30, personal=True),
        ],
        blocks=[block("b", "ledger", local(11, 10), local(11, 11))],
    )
    rows = {b.role: b for b in balance(w, NOW)}
    assert (rows["bank"].needed, rows["bank"].due) == (180, 120)
    assert rows["bank"].free > 1000, "planned work doesn't eat the time it is planned in"
    assert (rows["shop"].needed, rows["shop"].due) == (600, 600)
    assert rows["shop"].short == 600 - rows["shop"].free > 0
    assert rows["bank"].short == 0
    assert rows[None].needed == 30
    assert "gym" not in str(rows)


def test_balance_knows_the_lane():
    assert Lane(role="bank").role == "bank"
    assert balance(world(), NOW) == []
