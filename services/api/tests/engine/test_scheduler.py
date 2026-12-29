import time as clock
from dataclasses import replace
from datetime import time, timedelta

import pytest
from hypothesis import HealthCheck, given, settings
from hypothesis import strategies as st

from app.engine.availability import frame_time, habit_busy, total, waking
from app.engine.dates import to_local, user_day
from app.engine.priority import rank
from app.engine.scheduler import _chunk, apply, plan, scope_days
from app.engine.types import Commitment, Habit, Interval

from .helpers import NOW, PREFS, WEEK, block, event, frame, local, task, with_prefs, world


def test_places_work_before_its_deadline_around_events():
    w = world(
        tasks=[task("a", local(11, 14), est=120)],
        events=[event("e", local(11, 10), local(11, 12))],
    )
    p = plan(w, NOW, "today")
    assert [(x.starts_at, x.ends_at) for x in p.add] == [
        (local(11, 9), local(11, 9, 50)),
        (local(11, 12, 10), local(11, 13, 20)),
    ] or total([x.interval for x in p.add]) == 120
    assert all(x.ends_at <= local(11, 14) for x in p.add)
    assert not p.unplaced


def test_long_work_is_split_and_capped_per_day():
    p = plan(world(tasks=[task("a", est=600)]), NOW, "week")
    assert all(25 <= x.interval.minutes <= 120 for x in p.add)
    first_day = [x for x in p.add if x.starts_at < local(12, 0)]
    assert total([x.interval for x in first_day]) == 240
    for a, b in zip(p.add, p.add[1:], strict=False):
        assert b.starts_at - a.ends_at >= timedelta(minutes=10)


def test_dependencies_come_first():
    w = world(tasks=[task("a", local(12, 12), depends_on=("b",)), task("b", est=90)])
    p = plan(w, NOW, "week")
    ends = max(x.ends_at for x in p.add if x.task_id == "b")
    assert min(x.starts_at for x in p.add if x.task_id == "a") >= ends


def test_what_an_important_thing_waits_for_goes_in_with_it():
    w = world(
        tasks=[
            task("report", local(11, 12), est=60, importance=5, depends_on=("numbers",)),
            task("numbers", est=60, importance=1),
            task("tidy", est=120, importance=3),
        ]
    )
    p = plan(w, NOW, "today")
    first = {x.task_id: x.starts_at for x in reversed(p.add)}
    assert first["numbers"] < first["report"] < first["tidy"]
    assert not plan(apply(w, p), NOW, "today").changes


def test_blocked_by_something_that_does_not_fit():
    w = world(
        tasks=[task("a", local(11, 20), depends_on=("b",)), task("b", local(11, 11), est=400)]
    )
    p = plan(w, NOW, "today")
    stuck = {u.task_id: u for u in p.unplaced}
    assert "has to be finished first" in stuck["a"].reason
    assert stuck["b"].needed == 400 and stuck["b"].available < 400


def test_a_block_that_works_stays_put():
    b = block("b1", "a", local(12, 15), local(12, 16))
    p = plan(world(tasks=[task("a", local(13, 12))], blocks=[b]), NOW, "week")
    assert p.keep == ("b1",) and not p.changes


def test_a_new_event_moves_only_what_it_hits():
    blocks = [
        block("b1", "a", local(12, 15), local(12, 16)),
        block("b2", "b", local(12, 11), local(12, 12)),
    ]
    w = world(
        tasks=[task("a"), task("b")],
        blocks=blocks,
        events=[event("e", local(12, 14), local(12, 17))],
    )
    p = plan(w, NOW, "week")
    assert [m.block_id for m in p.move] == ["b1"] and "b2" in p.keep
    assert p.reasons and "Task a" in p.reasons[0]


def test_locked_and_imminent_blocks_never_move():
    blocks = [
        block("soon", "a", local(11, 9, 30), local(11, 10, 30)),
        block("lock", "b", local(11, 12), local(11, 13), locked=True),
    ]
    events = [event("e", local(11, 9, 30), local(11, 13))]
    p = plan(world(tasks=[task("a"), task("b")], blocks=blocks, events=events), NOW, "today")
    assert set(p.keep) == {"soon", "lock"} and not p.changes
    assert len(p.conflicts) == 1  # the event sits on the locked block


def test_blocks_of_finished_tasks_are_removed():
    done = task("a", status="done")
    b = block("b1", "a", local(12, 15), local(12, 16))
    p = plan(world(tasks=[done], blocks=[b]), NOW, "week")
    assert [r.id for r in p.remove] == ["b1"]


def test_hard_deadline_pushes_flexible_work_aside():
    filler = [task(f"f{i}", est=120) for i in range(4)]
    blocks = [
        block(f"b{i}", f"f{i}", local(11, 11 + 2 * i), local(11, 13 + 2 * i)) for i in range(4)
    ]
    urgent = task("u", local(11, 20), est=180, consequence_level=3, importance=5)
    w = world(tasks=[*filler, urgent], blocks=blocks)
    p = plan(w, NOW, "week")
    assert total([x.interval for x in p.add if x.task_id == "u"]) == 180
    assert p.move and all(m.task_id.startswith("f") for m in p.move)
    assert not p.unplaced


def test_promised_work_is_not_pushed_aside():
    c = Commitment("c", "x", promised_due_at=local(12, 18), task_id="f", who="Rafi")
    w = world(
        tasks=[task("f", est=120), task("u", local(11, 13), est=200, consequence_level=3)],
        blocks=[block("b", "f", local(11, 10, 30), local(11, 12, 30))],
        commitments=[c],
    )
    p = plan(w, NOW, "week")
    assert "b" in p.keep
    u = p.unplaced[0]
    assert u.task_id == "u"
    assert {o["kind"] for o in u.options} >= {"shorten", "move_other"}


def test_options_match_the_situation():
    c = Commitment("c", "x", promised_due_at=local(11, 10), task_id="p", who="Rafi")
    w = world(
        tasks=[task("p", local(11, 10), est=300), task("d", local(11, 9, 10), est=300)],
        commitments=[c],
    )
    options = {u.task_id: [o["label"] for o in u.options] for u in plan(w, NOW, "today").unplaced}
    assert "Ask Rafi for a new date" in options["p"] and "Drop it" not in options["p"]
    assert "Drop it" in options["d"]


def test_soft_deadline_may_slip_but_stays_planned():
    events = [event("e", local(11, 9), local(11, 18))]
    w = world(tasks=[task("a", local(11, 18), due_kind="soft")], events=events)
    p = plan(w, NOW, "week")
    assert p.add[0].starts_at >= local(11, 18) and not p.unplaced


def test_overdue_work_is_planned_soon():
    p = plan(world(tasks=[task("a", local(10, 18)), task("b")]), NOW, "week")
    assert p.add[0].task_id == "a" and p.add[0].starts_at == NOW


def test_not_before_is_respected():
    p = plan(world(tasks=[task("a", not_before=local(13, 15))]), NOW, "week")
    assert p.add[0].starts_at == local(13, 15)


def test_personal_things_may_use_the_weekend():
    friday = local(15, 9)
    w = world(tasks=[task("call", personal=True), task("work")])
    p = plan(w, friday, "today")
    assert [x.task_id for x in p.add] == ["call"] and p.add[0].kind == "personal"


def test_preferred_time_only_when_nothing_is_at_stake():
    night = with_prefs(preferred_part="evening")
    p = plan(world(prefs=night, tasks=[task("a")]), NOW, "week")
    assert to_local(p.add[0].starts_at, "Asia/Dhaka").hour == 17
    p = plan(world(prefs=night, tasks=[task("a", local(11, 10), est=60)]), NOW, "week")
    assert p.add[0].starts_at == NOW


def test_quiet_when_there_is_no_room_today_for_something_without_a_date():
    w = world(tasks=[task("a")], events=[event("e", local(11, 9), local(11, 21))])
    assert plan(w, NOW, "today").unplaced == ()


@pytest.mark.parametrize(
    ("left", "room", "size"),
    [
        (60, 60, 60),
        (130, 300, 105),
        (40, 30, 0),
        (300, 100, 100),
        (10, 60, 10),
        (60, 20, 0),
        (125, 122, 100),
    ],
)
def test_chunks_leave_no_crumbs(left, room, size):
    assert _chunk(left, room) == size


def test_deep_work_is_not_cut_into_scraps():
    gaps = [
        event("a", local(11, 9, 30), local(11, 11)),
        event("b", local(11, 11, 40), local(11, 13)),
        event("c", local(11, 15), local(11, 22)),
    ]
    p = plan(world(tasks=[task("logo", est=300)], events=gaps), NOW, "today")
    assert [x.starts_at for x in p.add] == [local(11, 13)], (
        "half an hour here and there is no start"
    )
    p = plan(world(tasks=[task("mail", est=30)], events=gaps), NOW, "today")
    assert p.add[0].starts_at == local(11, 9), "a small thing fits a small gap"
    promised = task("logo", local(11, 15), est=300)
    p = plan(world(tasks=[promised], events=gaps), NOW, "today")
    assert p.add[0].starts_at == local(11, 9), "unless someone is waiting and every bit counts"


def test_work_with_a_pace_is_spread_over_the_days():
    anatomy = task("anatomy", local(1, 9, month=2), est=600, daily_minutes=30, part="morning")
    p = plan(world(tasks=[anatomy], prefs=with_prefs(work_on_weekends=True)), NOW, "week")
    assert [x.interval.minutes for x in p.add] == [30] * 7
    assert len({x.starts_at.date() for x in p.add}) == 7
    assert all(to_local(x.starts_at, PREFS.tz).hour < 12 for x in p.add)
    assert not p.unplaced, "three weeks are enough, so there's nothing to warn about"


def test_what_was_done_today_counts_towards_the_pace():
    anatomy = task("anatomy", est=600, daily_minutes=60, done_today=60, done_minutes=60)
    p = plan(world(tasks=[anatomy]), NOW, "week")
    assert p.add[0].starts_at >= local(12, 0), "enough for today"
    p = plan(world(tasks=[replace(anatomy, done_today=30)]), NOW, "today")
    assert [x.interval.minutes for x in p.add] == [30]


def test_a_time_of_day_that_is_over_means_tomorrow():
    run = task("run", est=60, part="morning")
    p = plan(world(tasks=[run]), local(11, 14), "week")
    assert p.add[0].starts_at == local(12, 9)
    due = replace(run, due_at=local(11, 20), due_kind="hard")
    p = plan(world(tasks=[due]), local(11, 14), "week")
    assert p.add[0].starts_at == local(11, 14), "unless it has to be today"


def test_a_wish_for_the_morning_gives_way_when_no_morning_is_free():
    classes = frame("classes", "none", 8, 13, role="medicine")
    study = task("study", est=300, daily_minutes=30, part="morning", role="medicine")
    w = world(tasks=[study], prefs=with_prefs(frames=(classes,)))
    p = plan(w, NOW, "week")
    assert len(p.add) == 5 and all(to_local(x.starts_at, PREFS.tz).hour >= 13 for x in p.add)
    assert p.add[0].starts_at == local(11, 13, 30), "after getting out of class"
    assert not plan(apply(w, p), NOW, "week").changes
    assert not plan(w, NOW, "today").add, "one full morning isn't a reason yet"


def test_a_little_every_morning_before_the_job():
    """Nobody said how long it takes in all, so it simply goes on."""
    bank = frame("bank", "own", 9, 17)
    theory = task("theory", local(20, 12), est=None, daily_minutes=30, part="morning")
    w = world(tasks=[theory], prefs=with_prefs(frames=(bank,)))
    p = plan(w, local(11, 7), "week")
    assert [x.starts_at for x in p.add] == [local(d, 7, 45) for d in (11, 12, 13, 14, 17)]
    assert all(x.interval.minutes == 30 for x in p.add) and not p.unplaced
    assert not plan(apply(w, p), local(11, 7), "week").changes


def test_a_pace_without_a_total_is_never_late():
    theory = task("theory", local(13, 12), est=None, daily_minutes=30)
    w = world(tasks=[theory])
    assert not rank(w, NOW)["theory"].at_risk
    p = plan(w, NOW, "week")
    assert [x.interval.minutes for x in p.add] == [30, 30, 30], "no cramming before the day"
    assert not p.unplaced


def test_a_pace_that_is_too_slow_still_keeps_the_time_of_day():
    exam = task("exam", local(1, 9, month=2), est=900, daily_minutes=30, part="afternoon")
    p = plan(world(tasks=[exam]), NOW, "week")
    assert len(p.add) == 5
    assert all(12 <= to_local(x.starts_at, PREFS.tz).hour < 17 for x in p.add)


def test_a_near_deadline_beats_the_pace():
    late = task("late", local(12, 17), est=240, daily_minutes=30)
    p = plan(world(tasks=[late]), NOW, "week")
    assert total([x.interval for x in p.add]) == 240


def test_a_far_deadline_does_not_eat_the_reserve():
    book = task("book", local(30, 17), est=1500)
    many = [replace(book, id=f"b{i}") for i in range(3)]
    p = plan(world(tasks=many), NOW, "today")
    # Twelve hours of the day may be planned, less a fifth.
    assert 240 < total([x.interval for x in p.add]) <= 576


def test_scope_days():
    assert [len(scope_days(s, NOW, world())) for s in ("today", "tomorrow", "week")] == [1, 2, 7]


# ---------------------------------------------------------------- a life with several jobs
def hours(p, id):
    return [(x.starts_at, x.ends_at) for x in p.add if x.task_id == id]


def test_each_job_stays_in_its_own_hours():
    w = world(
        prefs=with_prefs(frames=WEEK),
        tasks=[task("ledger", est=90, role="bank"), task("stock", est=60, role="shop")],
    )
    p = plan(w, NOW, "week")
    assert hours(p, "ledger") == [(local(11, 9), local(11, 10, 30))]
    assert hours(p, "stock") == [(local(11, 18), local(11, 19))]


def test_work_nobody_gave_hours_waits_for_open_time():
    w = world(prefs=with_prefs(frames=WEEK), tasks=[task("novel", role="writing"), task("taxes")])
    p = plan(w, NOW, "week")
    for x in p.add:
        assert x.starts_at >= local(12, 20) and x.ends_at <= local(13, 23)
    assert {x.task_id for x in p.add} == {"novel", "taxes"}


def test_without_open_time_it_borrows_only_a_little_of_the_evening():
    office = (frame("bank", "own", 9, 17),)
    many = [task(f"t{i}", est=60, role="side") for i in range(8)]
    p = plan(world(prefs=with_prefs(frames=office), tasks=many), NOW, "today")
    # Eight hours are waiting and the evening has six. Less than half of it may go.
    assert 60 <= total([x.interval for x in p.add]) <= 144
    assert all(x.starts_at >= local(11, 17, 30) for x in p.add), "first they come home"
    assert not plan(world(prefs=with_prefs(frames=office), tasks=many), local(15, 9), "today").add


def test_pressing_work_may_use_open_time_but_never_another_job_or_the_family():
    report = task("report", local(16, 9), est=2400, role="shop", importance=5)
    p = plan(world(prefs=with_prefs(frames=WEEK), tasks=[report]), NOW, "week")
    assert any(to_local(x.starts_at, PREFS.tz).hour >= 20 for x in p.add), "open time helps"
    for x in p.add:
        when = to_local(x.starts_at, PREFS.tz)
        assert when.isoweekday() != 5 and not (9 <= when.hour < 17)
    assert p.unplaced, "and what doesn't fit is said, not squeezed in"


def test_a_changed_week_moves_work_out_of_the_new_job():
    w = world(
        prefs=with_prefs(frames=WEEK),
        tasks=[task("stock", role="shop")],
        blocks=[block("b1", "stock", local(11, 14), local(11, 15))],
    )
    p = plan(w, NOW, "week")
    assert [(x.block_id, x.to_start) for x in p.move] == [("b1", local(11, 18))]


def test_personal_things_stay_out_of_every_job():
    p = plan(world(prefs=with_prefs(frames=WEEK), tasks=[task("call", personal=True)]), NOW, "week")
    assert hours(p, "call") == [(local(11, 17), local(11, 18))]


def test_each_job_has_its_own_best_time_of_day():
    prefs = with_prefs(frames=WEEK, best_parts=(("bank", "afternoon"),))
    p = plan(world(prefs=prefs, tasks=[task("ledger", role="bank")]), NOW, "today")
    assert p.add[0].starts_at == local(11, 12)


# ---------------------------------------------------------------- properties
minutes = st.integers(0, 6 * 24 * 12).map(lambda i: NOW + timedelta(minutes=5 * i))
lengths = st.integers(1, 48).map(lambda i: timedelta(minutes=5 * i))


@st.composite
def worlds(draw):
    n = draw(st.integers(0, 9))
    tasks = []
    for i in range(n):
        due = draw(st.none() | minutes)
        deps = draw(st.sets(st.integers(0, i - 1), max_size=2)) if i else set()
        tasks.append(
            task(
                f"t{i}",
                due,
                est=draw(st.none() | st.integers(1, 100).map(lambda x: x * 5)),
                due_kind=draw(st.sampled_from(["hard", "soft"])) if due else "none",
                importance=draw(st.integers(1, 5)),
                consequence_level=draw(st.integers(0, 3)),
                personal=draw(st.booleans()),
                role=draw(st.sampled_from([None, "bank", "shop", "writing"])),
                not_before=draw(st.none() | minutes),
                depends_on=tuple(f"t{d}" for d in deps),
                done_minutes=draw(st.sampled_from([0, 0, 30])),
                done_today=draw(st.sampled_from([0, 0, 20])),
                daily_minutes=draw(st.sampled_from([None, None, 20, 45, 90])),
                part=draw(st.sampled_from([None, None, "morning", "evening"])),
            )
        )
    events = []
    for i in range(draw(st.integers(0, 6))):
        start = draw(minutes)
        events.append(event(f"e{i}", start, start + draw(lengths), has_company=draw(st.booleans())))
    blocks = []
    for i in range(draw(st.integers(0, 6)) if n else 0):
        start = draw(minutes)
        blocks.append(
            block(
                f"b{i}",
                f"t{draw(st.integers(0, n - 1))}",
                start,
                start + draw(lengths),
                locked=draw(st.sampled_from([False, False, True])),
            )
        )
    commitments = [
        Commitment(f"c{i}", "x", promised_due_at=draw(minutes), task_id=f"t{i}")
        for i in range(n)
        if draw(st.integers(0, 3)) == 0
    ]
    habits = [Habit("h", "Gym", frozenset({1, 3, 5}), time(18), 45)]
    prefs = replace(
        PREFS,
        work_on_weekends=draw(st.booleans()),
        estimate_multiplier=draw(st.sampled_from([1.0, 1.3, 2.0])),
        preferred_part=draw(st.sampled_from([None, "morning", "evening"])),
        frames=draw(st.sampled_from([(), (), WEEK, WEEK[:2], WEEK[:1]])),
    )
    return world(
        prefs=prefs,
        tasks=tasks,
        events=events,
        blocks=blocks,
        commitments=commitments,
        habits=habits,
    )


def _date(iv):
    return to_local(iv.start, PREFS.tz).date()


@settings(
    max_examples=1000, deadline=None, suppress_health_check=[HealthCheck.too_slow], derandomize=True
)
@given(worlds(), st.sampled_from(["today", "tomorrow", "week"]))
def test_scheduler_guarantees(w, scope):
    p = plan(w, NOW, scope)
    assert p == plan(w, NOW, scope), "same input, same output"

    fresh = [x.interval for x in p.add] + [Interval(m.to_start, m.to_end) for m in p.move]
    kept = [b.interval for b in w.blocks if b.id in p.keep]
    for i, a in enumerate(fresh):
        for b in fresh[i + 1 :] + kept:
            assert not a.overlaps(b), "no overlaps"

    tasks = {t.id: t for t in w.tasks}
    placed = [(x.task_id, x.interval) for x in p.add]
    placed += [(m.task_id, Interval(m.to_start, m.to_end)) for m in p.move]
    for tid, iv in placed:
        t = tasks[tid]
        day = user_day(iv.start, w.prefs)
        assert waking(day, w.prefs).contains(iv), "never in sleep"
        for f in w.prefs.frames:
            taken = frame_time(f, day, w.prefs)
            if taken and iv.overlaps(taken):
                assert f.takes != "none", "never in time that is kept free"
                if f.takes == "own":
                    assert not t.personal and t.role == f.role, "never in another job's hours"
        for e in w.events:
            assert not iv.overlaps(e.interval), "never on an event"
        for h in habit_busy(w.habits, day, w.prefs):
            assert not iv.overlaps(h), "never on protected habits"
        if t.due_kind == "hard" and t.due_at and t.due_at > NOW:
            assert iv.end <= t.due_at, "never after a hard deadline"
        if t.not_before:
            assert iv.start >= t.not_before
        if t.daily_minutes and not t.due_at:
            that_day = [x for i, x in placed if i == tid and _date(x) == _date(iv)]
            assert total(that_day) <= t.daily_minutes, "never more of it than a day may take"
        after = apply(w, p)
        for dep in t.depends_on:
            for b in after.blocks:
                if b.task_id == dep and tasks[dep].is_open and b.ends_at > NOW:
                    assert iv.start >= b.ends_at, "never before what it depends on"

    again = plan(apply(w, p), NOW, scope)
    assert not again.changes, "planning twice changes nothing"


def test_a_wish_that_never_fits_keeps_its_week_when_the_first_one_is_about_to_start():
    daily = replace(task("t"), daily_minutes=20, part="evening", role="bank", estimate_minutes=None)
    w = world(prefs=replace(PREFS, frames=WEEK), tasks=[daily])
    p = plan(w, NOW, "week")
    assert len(p.add) > 1
    assert p.add[0].starts_at < NOW + timedelta(hours=1)
    assert not plan(apply(w, p), NOW, "week").changes


def test_sixty_tasks_plan_quickly():
    tasks = [
        task(
            f"t{i:02}",
            local(12 + i % 6, 18) if i % 2 else None,
            est=30 + 15 * (i % 8),
            importance=1 + i % 5,
        )
        for i in range(60)
    ]
    events = [event(f"e{d}", local(d, 13), local(d, 14), has_company=True) for d in range(11, 18)]
    w = world(tasks=tasks, events=events)
    plan(w, NOW, "week")
    started = clock.perf_counter()
    plan(w, NOW, "week")
    assert clock.perf_counter() - started < 0.3
