from dataclasses import replace
from datetime import time

from app.engine.availability import nominal_day_minutes
from app.engine.effort import default_estimate, learn_multiplier, remaining
from app.engine.priority import explain, rank
from app.engine.types import Commitment

from .helpers import NOW, PREFS, event, local, task, with_prefs, world


def test_default_estimates():
    assert default_estimate("Call Rafi") == 30
    assert default_estimate("Prepare slides") == 60
    assert default_estimate("Finish backend integration") == 60


def test_multiplier_needs_five_samples_and_is_clamped():
    assert learn_multiplier([(60, 120)] * 4) == (1.0, 4)
    assert learn_multiplier([(60, 90)] * 5 + [(0, 10)]) == (1.5, 5)
    assert learn_multiplier([(60, 600)] * 5) == (2.0, 5)
    assert learn_multiplier([(60, 10)] * 5) == (1.0, 5)
    assert learn_multiplier([(10, 10)] * 20 + [(10, 20)] * 50) == (1.0, 20)


def test_remaining_counts_work_already_done():
    padded = with_prefs(estimate_multiplier=1.5)
    assert remaining(task("a", est=60, done_minutes=30), padded) == 60
    assert remaining(task("a", est=60, done_minutes=300), PREFS) == 15
    assert remaining(task("a", est=10, done_minutes=300), PREFS) == 10


def test_formula_without_deadline():
    r = rank(world(tasks=[task("a", importance=3, consequence_level=0)]), NOW)["a"]
    assert r.score == 13.0  # 100 * (0.30*0.1 + 0.20*0.5)
    assert r.available is None and not r.at_risk


def test_overdue_beats_far_and_soft_counts_less():
    far = local(25, 18)
    tasks = [
        task("late", local(10, 18)),
        task("far", far),
        task("soft", local(11, 11), est=120, due_kind="soft"),
        task("hard", local(11, 11), est=120),
    ]
    r = rank(world(tasks=tasks), NOW)
    assert r["late"].parts["urgency"] == 1
    assert r["far"].parts["urgency"] == 0
    assert r["hard"].at_risk and not r["soft"].at_risk
    assert r["soft"].parts["urgency"] == 0.7 * r["hard"].parts["urgency"]


def test_urgency_flows_to_what_blocks_it_even_through_a_loop():
    a, b = task("a"), task("b", local(11, 12), est=120, depends_on=("a",))
    r = rank(world(tasks=[a, b]), NOW)
    assert r["a"].parts["urgency"] == r["b"].parts["urgency"]
    assert r["a"].inherited_from == "b"
    looped = [replace(a, depends_on=("b",)), b]
    assert rank(world(tasks=looped), NOW)["a"].inherited_from == "b"


def test_promise_levels():
    def level(due, **kw):
        c = Commitment("c", "x", promised_due_at=due, task_id="a", **kw)
        return rank(world(tasks=[task("a")], commitments=[c]), NOW)["a"].parts["promise"]

    assert level(None) == 0.6
    assert level(local(20, 9)) == 0.6
    assert level(local(12, 9)) == 0.8
    assert level(local(10, 9)) == 1
    assert level(local(12, 9), status="fulfilled") == 0
    assert level(local(12, 9), direction="they_owe") == 0


def test_explanations_read_like_a_person():
    late = Commitment("c", "auth", promised_due_at=local(10, 18), task_id="a", who="Rafi")
    a = task("a", local(10, 18), title="Auth", consequence_level=3)
    w = world(tasks=[a], commitments=[late])
    assert explain(a, rank(w, NOW)["a"], w, NOW) == (
        "It was due yesterday at 6 PM and missing it would have real consequences."
    )
    b = task("b", local(11, 12), est=600, title="Report")
    w = world(tasks=[b])
    assert explain(b, rank(w, NOW)["b"], w, NOW) == (
        "It's due today at 12 PM and needs 10 h, with 2 h 24 min free before then."
    )
    assert explain(b, rank(w, NOW)["b"], w, NOW, say_due=False) == (
        "It needs 10 h, with 2 h 24 min free before it's due."
    )
    soon = task("d", local(14, 12), importance=2)
    w = world(tasks=[soon])
    assert explain(soon, rank(w, NOW)["d"], w, NOW) == "It's due Thursday at 12 PM."
    assert explain(soon, rank(w, NOW)["d"], w, NOW, say_due=False) == (
        "There's enough free time before then."
    )
    late = task("e", local(9, 12), importance=2)
    w = world(tasks=[late])
    assert explain(late, rank(w, NOW)["e"], w, NOW, say_due=False) == "It's late."
    idle = task("c", importance=2)
    w = world(tasks=[idle])
    assert "No deadline" in explain(idle, rank(w, NOW)["c"], w, NOW)


def test_explanations_cover_every_reason():
    first = task("a", title="Schema")
    second = task("b", local(11, 14), title="API", depends_on=("a",))
    w = world(tasks=[first, second])
    assert explain(first, rank(w, NOW)["a"], w, NOW) == '"API" waits for it.'
    w = world(tasks=[first, task("b", depends_on=("a",)), task("c", depends_on=("a",))])
    assert explain(first, rank(w, NOW)["a"], w, NOW) == "2 tasks wait for it."
    w = world(tasks=[first, task("b", title="API", depends_on=("a",))])
    assert explain(first, rank(w, NOW)["a"], w, NOW) == '"API" waits for it.'
    big = task("a", importance=5, consequence_level=2, miss_consequence="Lose the client.")
    w = world(tasks=[big])
    assert explain(big, rank(w, NOW)["a"], w, NOW) == (
        "It matters a lot to you and missing it would hurt: Lose the client."
    )
    for due, words in ((None, "you promised it to Nadia"), (local(14, 17), "for Thursday at 5 PM")):
        c = Commitment("c", "x", promised_due_at=due, task_id="a", who="Nadia")
        w = world(tasks=[task("a")], commitments=[c])
        assert words.lower() in explain(task("a"), rank(w, NOW)["a"], w, NOW).lower()
    c = Commitment("c", "x", promised_due_at=local(10, 9), task_id="a")
    w = world(tasks=[task("a")], commitments=[c])
    assert (
        "the date you gave someone has passed"
        in explain(task("a"), rank(w, NOW)["a"], w, NOW).lower()
    )


def test_night_shift_has_a_normal_day():
    assert nominal_day_minutes(with_prefs(work_start=time(22), work_end=time(6))) == 384


def test_events_make_deadlines_tighter():
    due = local(11, 13)
    busy = [event("e", local(11, 9), local(11, 12))]
    calm = rank(world(tasks=[task("a", due)]), NOW)["a"]
    tight = rank(world(tasks=[task("a", due)], events=busy), NOW)["a"]
    assert tight.available == 48 and tight.at_risk and tight.score > calm.score


def test_a_pace_that_is_too_slow_is_a_risk():
    exam = task("exam", local(20, 18), est=600)
    assert not rank(world(tasks=[exam]), NOW)["exam"].at_risk
    slow = rank(world(tasks=[replace(exam, daily_minutes=30)]), NOW)["exam"]
    assert slow.at_risk and slow.available == 240, "eight working days of half an hour"
    assert not rank(world(tasks=[replace(exam, daily_minutes=80)]), NOW)["exam"].at_risk
    far = replace(exam, due_at=local(7, 18, month=2), daily_minutes=30)
    have = rank(world(tasks=[far]), NOW)["exam"].available
    assert have is not None and 570 <= have <= 630, (
        "four weeks of five days, though it looks at two"
    )
