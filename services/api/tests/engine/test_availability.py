from datetime import date, time, timedelta

from app.engine.availability import (
    Capacity,
    day_capacity,
    free,
    merge,
    subtract,
    total,
    waking,
    window,
)
from app.engine.types import Habit, Interval

from .helpers import NOW, PREFS, block, event, local, with_prefs, world

MON, FRI = date(2027, 1, 11), date(2027, 1, 15)


def iv(a, b):
    return Interval(local(11, a), local(11, b))


def test_merge_and_subtract():
    assert merge([iv(9, 10), iv(10, 11), iv(13, 14), iv(12, 12)]) == [iv(9, 11), iv(13, 14)]
    assert subtract([iv(9, 17)], [iv(8, 10), iv(12, 13), iv(16, 18)]) == [iv(10, 12), iv(13, 16)]
    assert subtract([iv(9, 10)], [iv(8, 11)]) == []


def test_working_window_and_weekend():
    assert window(MON, PREFS) == Interval(local(11, 9), local(11, 21))
    assert window(FRI, PREFS) is None
    assert window(FRI, with_prefs(work_on_weekends=True)) is not None
    assert window(FRI, PREFS, personal=True) == Interval(local(15, 8, 30), local(15, 23))


def test_work_past_midnight_stops_at_sleep():
    night_owl = with_prefs(
        work_start=time(18), work_end=time(3), sleep_start=time(2), sleep_end=time(10)
    )
    assert window(MON, night_owl) == Interval(local(11, 18), local(12, 2))
    assert waking(MON, with_prefs(sleep_start=time(23))).end == local(11, 23)


def test_events_with_people_get_a_buffer():
    w = world(events=[event("a", local(11, 12), local(11, 13), has_company=True)])
    assert free(MON, w, NOW) == [
        Interval(local(11, 9), local(11, 11, 50)),
        Interval(local(11, 13, 10), local(11, 21)),
    ]


def test_all_day_events_do_not_block_the_day():
    w = world(events=[event("a", local(11, 0), local(12, 0), all_day=True)])
    assert total(free(MON, w, NOW)) == 720


def test_habits_are_protected_on_their_days():
    gym = Habit("h", "Gym", frozenset({1}), time(18), 60)
    loose = Habit("r", "Read", frozenset({1}), None, 30)
    assert total(free(MON, world(habits=[gym, loose]), NOW)) == 660
    assert total(free(date(2027, 1, 12), world(habits=[gym]), NOW)) == 720


def test_nothing_is_free_in_the_past():
    assert free(date(2027, 1, 10), world(), NOW) == []
    assert total(free(MON, world(), local(11, 20))) == 60


def test_capacity_is_eighty_percent():
    cap = Capacity(world(), NOW)
    assert cap.until(local(11, 14)) == 240
    assert cap.until(NOW - timedelta(hours=1)) == 0
    assert cap.until(local(13, 9)) == int(1440 * 0.8)


def test_day_capacity_for_the_planner():
    w = world(blocks=[block("b", "t", local(11, 10), local(11, 12))])
    assert day_capacity(MON, w, NOW) == {"usable": 576, "planned": 120, "open": 456}
    locked = world(blocks=[block("b", "t", local(11, 10), local(11, 12), locked=True)])
    # Pinned work is planned work too, and it doesn't lower what the day can hold.
    assert day_capacity(MON, locked, NOW) == {"usable": 600, "planned": 120, "open": 480}
    assert day_capacity(date(2027, 1, 10), w, NOW)["usable"] == 0
    weekend = world(blocks=[block("b", "t", local(15, 10), local(15, 11))])
    assert day_capacity(FRI, weekend, NOW) == {"usable": 60, "planned": 60, "open": 0}
