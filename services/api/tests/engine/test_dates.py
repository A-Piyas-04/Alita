from datetime import UTC, date, datetime, time, timedelta

import pytest

from app.engine import dates
from app.engine.types import Prefs

from .helpers import NOW, PREFS, local


def test_dhaka_is_six_hours_ahead():
    assert dates.parse_local("2027-01-12T11:00", "Asia/Dhaka") == datetime(
        2027, 1, 12, 5, tzinfo=UTC
    )


@pytest.mark.parametrize(
    ("days", "words"),
    [
        ({1, 2, 3, 4, 7}, "Sun to Thu"),
        ({5, 6}, "Fri, Sat"),
        ({1, 3, 5}, "Mon, Wed, Fri"),
        ({6, 7, 1}, "Sat to Mon"),
        (set(range(1, 8)), "every day"),
        ({2}, "Tue"),
    ],
)
def test_weekdays_in_words(days, words):
    assert dates.days_text(days) == words


def test_skipped_hour_moves_forward():
    got = dates.parse_local("2027-03-14T02:30", "America/New_York")
    assert dates.to_local(got, "America/New_York").strftime("%H:%M") == "03:30"


def test_repeated_hour_takes_the_first():
    got = dates.parse_local("2027-11-07T01:30", "America/New_York")
    assert got == datetime(2027, 11, 7, 5, 30, tzinfo=UTC)


@pytest.mark.parametrize(
    "text",
    [
        "2027-02-29T10:00",
        "2027-13-01T10:00",
        "tomorrow",
        "2027-01-01 10:00",
        "",
        "0000-01-01T00:00",
    ],
)
def test_bad_dates_are_refused(text):
    with pytest.raises(dates.BadDate):
        dates.parse_local(text, "Asia/Dhaka")


def test_leap_day_is_fine_in_a_leap_year():
    got = dates.parse_local("2028-02-29T12:00", "Asia/Dhaka")
    assert dates.to_local(got, "Asia/Dhaka").date() == date(2028, 2, 29)


def test_past_and_absurd_dates_are_refused():
    with pytest.raises(dates.BadDate, match="already passed"):
        dates.parse_future("2027-01-10T10:00", "Asia/Dhaka", NOW)
    with pytest.raises(dates.BadDate, match="too far"):
        dates.parse_future("2099-01-10T10:00", "Asia/Dhaka", NOW)
    assert dates.parse_future("2027-01-11T08:57", "Asia/Dhaka", NOW)


def test_naive_only():
    with pytest.raises(ValueError):
        dates.to_utc(NOW, "Asia/Dhaka")


def test_late_night_still_belongs_to_the_evening_before():
    assert dates.user_day(local(12, 1, 30), PREFS) == date(2027, 1, 11)
    assert dates.user_day(local(12, 4, 0), PREFS) == date(2027, 1, 12)
    early_bird = Prefs(sleep_end=time(3))
    assert dates.user_day(local(12, 3, 30), early_bird) == date(2027, 1, 12)


def test_month_end():
    assert dates.user_day(local(1, 1, 0, month=2), PREFS) == date(2027, 1, 31)
    assert dates.next_round_hour(local(31, 23, 10)) == local(1, 0, 0, month=2)


def test_next_round_hour_leaves_air():
    assert dates.next_round_hour(local(11, 21, 0)) == local(11, 22, 0)
    assert dates.next_round_hour(local(11, 20, 40)) == local(11, 21, 0)


def test_next_occurrence_daily_and_weekly():
    assert dates.next_occurrence(time(8, 15), "Asia/Dhaka", NOW) == local(12, 8, 15)
    assert dates.next_occurrence(time(9, 1), "Asia/Dhaka", NOW) == local(11, 9, 1)
    assert dates.next_occurrence(time(18), "Asia/Dhaka", NOW, dow=6) == local(16, 18)
    assert dates.next_occurrence(time(8), "Asia/Dhaka", NOW, dow=1) == local(18, 8)


def test_daily_window_can_cross_midnight():
    quiet = (time(22, 30), time(8))
    assert dates.in_daily_window(local(11, 23), *quiet, "Asia/Dhaka")
    assert dates.in_daily_window(local(12, 7, 59), *quiet, "Asia/Dhaka")
    assert not dates.in_daily_window(local(12, 8), *quiet, "Asia/Dhaka")
    assert dates.in_daily_window(local(11, 13), time(12), time(14), "Asia/Dhaka")
    assert not dates.in_daily_window(local(11, 13), time(8), time(8), "Asia/Dhaka")


def test_words():
    assert dates.when_text(local(12, 18), NOW, PREFS) == "tomorrow at 6 PM"
    assert dates.when_text(local(12, 23, 59), NOW, PREFS) == "tomorrow"
    assert dates.when_text(local(10, 18), NOW, PREFS) == "yesterday at 6 PM"
    assert dates.when_text(local(14, 0, 30), NOW, PREFS) == "Thursday at 12:30 AM"
    assert dates.when_text(local(11, 12), NOW, PREFS) == "today at 12 PM"
    assert dates.day_text(NOW + timedelta(days=20), NOW, PREFS) == "31 January"
    assert [dates.minutes_text(m) for m in (45, 60, 95)] == ["45 min", "1 h", "1 h 35 min"]


def test_timezones_are_checked():
    assert dates.is_timezone("Europe/London")
    assert not dates.is_timezone("Mars/Base")
