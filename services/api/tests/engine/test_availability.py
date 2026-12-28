from datetime import date, time, timedelta

from app.engine.availability import (
    PERSONAL,
    Capacity,
    day_capacity,
    free,
    merge,
    subtract,
    total,
    waking,
    window,
    windows,
)
from app.engine.types import Habit, Interval, Lane

from .helpers import NOW, PREFS, WEEK, block, event, frame, local, with_prefs, world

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


def test_a_week_with_several_jobs():
    prefs = with_prefs(frames=WEEK)
    assert windows(MON, prefs, Lane(role="bank")) == [iv(9, 17)]
    assert windows(MON, prefs, Lane(role="shop")) == [iv(18, 20)]
    assert windows(MON, prefs, Lane(role="writing")) == []
    tue = date(2027, 1, 12)
    late = Interval(local(12, 20), local(12, 23))
    assert windows(tue, prefs, Lane(role="writing")) == [late]
    assert windows(tue, prefs, Lane(role="shop")) == []
    assert windows(tue, prefs, Lane(role="shop", stretch=True)) == [late]
    assert windows(FRI, prefs, PERSONAL) == [], "time kept free isn't planned at all"
    assert windows(MON, prefs, PERSONAL) == [
        Interval(local(11, 8, 30), local(11, 9)),
        iv(17, 18),
        iv(20, 23),
    ]


def test_a_night_shift_and_time_kept_free_inside_it():
    nights = with_prefs(
        frames=(frame("ward", "own", 20, 4, "1"), frame("meal", "none", 23, 24, "1")),
        sleep_start=time(6),
        sleep_end=time(14),
    )
    assert windows(MON, nights, Lane(role="ward")) == [
        Interval(local(11, 20), local(11, 23)),
        Interval(local(12, 0), local(12, 4)),
    ]


def test_the_day_is_judged_by_all_the_jobs_in_it():
    w = world(prefs=with_prefs(frames=WEEK))
    assert day_capacity(MON, w, NOW)["usable"] == 480, "eight hours and two, less a fifth"
    assert day_capacity(FRI, w, NOW)["usable"] == 0


def test_open_time_offered_nowhere_is_borrowed_sparingly():
    w = world(prefs=with_prefs(frames=WEEK[:1]))
    cap = Capacity(w, NOW)
    assert cap.until(local(12, 0), Lane(role="bank")) == 384
    # From 17:30 to 23:00: getting home from the bank isn't time for something else.
    assert cap.until(local(12, 0), Lane(role="writing")) == int(330 * 0.4)
    before_work = Interval(local(11, 8, 30), local(11, 9))
    writing = windows(MON, with_prefs(frames=WEEK[:1]), Lane(role="writing"))
    assert not any(before_work.overlaps(x) for x in writing), "nor is the way there"


def test_who_asks_for_mornings_gets_the_time_before_work():
    prefs = with_prefs(frames=WEEK)
    theory = Lane(early=True)
    usual = windows(MON, prefs, Lane())
    morning = Interval(local(11, 7, 45), local(11, 8, 30))
    assert windows(MON, prefs, theory) == [morning, *usual], "after getting up, before leaving"
    assert windows(MON, prefs, Lane(role="bank", early=True))[0] == morning
    assert windows(FRI, prefs, theory) == [], "a free day stays free"
