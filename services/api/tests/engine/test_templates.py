from app.engine import templates as t


def test_morning_leads_with_the_risk():
    out = t.morning(
        {
            "events": [{"title": "Demo", "time": "10 AM", "fixed": True}],
            "risks": [
                {"title": "Auth is a day late", "body": "I found 7 PM."},
                {"title": "x", "body": "Second."},
            ],
            "focus": [{"title": "Backend"}, {"title": "Report"}],
            "free_minutes": 180,
        }
    )
    assert out["headline"] == "Auth is a day late"
    assert out["body"] == (
        "I found 7 PM. On the calendar: Demo at 10 AM. "
        "Planned work: Backend and Report. That leaves about 3 h open."
    )
    assert out["suggestion"] == "Second."


def test_morning_variants():
    ev = {"title": "Demo", "time": "10 AM", "fixed": True}
    assert t.morning({"events": [ev]})["headline"] == "Demo at 10 AM comes first"
    assert t.morning({"focus": [{"title": "Report"}]})["headline"] == "Start with Report"
    empty = t.morning({"overdue": [{"title": "CV"}]})
    assert empty["headline"] == "A light day" and "CV" in (empty["suggestion"] or "")
    assert len(t.morning({"focus": [{"title": "x" * 200}]})["headline"] or "") == 60


def test_evening():
    out = t.evening(
        {
            "done": [{"title": "CV"}],
            "moved": [{"title": "Report", "to": "Thursday"}],
            "unknown": [{"title": "Gym"}],
            "tomorrow": [{"title": "Demo", "time": "10 AM"}],
        }
    )
    assert out["headline"] == "1 thing done today"
    assert out["questions"] == ["Did you get to Gym?"]
    assert "Report to Thursday" in out["body"] and "Demo at 10 AM" in out["body"]
    assert t.evening({})["body"] == "Nothing needs you tonight."


def test_weekly():
    out = t.weekly(
        {
            "done_count": 7,
            "commitments_kept": 2,
            "postponed": [{"title": "Blog"}],
            "stale_goals": [{"title": "Rust"}],
            "lowered_kinds": ["block_check_in"],
            "estimate": {"samples": 8, "multiplier": 1.4},
            "next_focus": [{"title": "Thesis"}],
        }
    )
    assert "7 tasks" in out["body"] and "2 promises kept" in out["body"]
    assert "block check in reminders" in out["body"]
    assert out["patterns"] == [
        "Things take you about 40% longer than you expect (8 finished tasks)."
    ]
    assert t.weekly({"done_count": 1})["body"] == "You finished 1 task this week."


def test_queued_reply():
    assert "until 2 PM" in t.queued_reply("2 PM")
    assert "for the moment" in t.queued_reply(None)
