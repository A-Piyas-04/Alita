from typing import Any

import pytest

from app.engine.conflicts import find_conflicts
from app.engine.graph import creates_cycle
from app.engine.policy import Facts, Op, decide, decide_tool, grantable, usual
from app.engine.recovery import recover
from app.engine.types import Commitment

from .helpers import NOW, block, event, local, task, world

LATE = Commitment("c", "authentication", promised_due_at=local(10, 18), task_id="t", who="Rafi")


def test_missed_client_deadline_gets_a_real_slot_and_a_new_date_to_propose():
    w = world(
        tasks=[task("t", local(10, 18), est=120, title="Authentication")],
        events=[event("demo", local(11, 9), local(11, 19))],
        commitments=[LATE],
    )
    r = recover(w, "t", NOW)
    assert r.action == "slot"
    assert (r.slot_start, r.slot_end) == (local(11, 19), local(11, 21)) or r.slot_start > NOW
    assert r.proposed_due_at and r.proposed_due_at > r.slot_end
    assert r.commitment is LATE and LATE.promised_due_at == local(10, 18)


def test_recovery_moves_only_flexible_unpromised_work_and_says_so():
    promised = Commitment("c2", "x", promised_due_at=local(15, 18), task_id="p")
    w = world(
        tasks=[
            task("t", local(10, 18), est=120, title="Auth", consequence_level=3),
            task("side", est=120, title="Side project", importance=1),
            task("p", est=60, title="Promised"),
        ],
        blocks=[
            block("bs", "side", local(11, 10, 30), local(11, 12, 30), title="Side project"),
            block("bp", "p", local(11, 13), local(11, 14), title="Promised"),
        ],
        events=[event("e", local(11, 14), local(17, 23))],
        commitments=[LATE, promised],
    )
    r = recover(w, "t", NOW)
    assert r.proposal and "bp" in r.proposal.keep
    assert all(m.task_id == "side" for m in r.proposal.move)


def test_recovery_names_what_moves():
    w = world(
        tasks=[
            task("t", local(10, 18), est=240, title="Auth", consequence_level=3, importance=5),
            task("a", est=90, title="Blog", importance=1, consequence_level=0),
            task("b", est=90, title="Photos", importance=1, consequence_level=0),
        ],
        blocks=[
            block("ba", "a", local(11, 13), local(11, 14, 30), title="Blog"),
            block("bb", "b", local(11, 15), local(11, 16, 30), title="Photos"),
        ],
        events=[
            event("e1", local(11, 9), local(11, 13)),
            event("e2", local(11, 17, 30), local(17, 12)),
        ],
    )
    r = recover(w, "t", NOW)
    assert r.action == "slot"
    assert 'That moves "Blog" and "Photos".' in r.message


def test_recovery_suggests_dropping_only_when_nobody_would_mind():
    old = task("t", est=600, postponed_count=5, title="Redesign blog")
    assert recover(world(tasks=[old]), "t", NOW).action == "suggest_drop"
    promised = world(tasks=[old], commitments=[LATE])
    assert recover(promised, "t", NOW).action != "suggest_drop"


def test_recovery_without_room():
    w = world(tasks=[task("t", local(10, 18))], events=[event("e", local(11, 0), local(25, 0))])
    r = recover(w, "t", NOW)
    assert r.action == "no_room" and r.slot_start is None


def test_recovery_needs_an_open_task():
    with pytest.raises(ValueError):
        recover(world(tasks=[task("t", status="done")]), "t", NOW)


def test_conflicts():
    a = event("a", local(11, 10), local(11, 11))
    b = event("b", local(11, 10, 30), local(11, 12))
    c = event("c", local(11, 11), local(11, 12), title="Call")
    past = event("p", local(10, 10), local(10, 12))
    day = event("d", local(11, 0), local(12, 0), all_day=True)
    found = find_conflicts([c, past, b, a, day], [], NOW)
    assert [(x.first_id, x.second_id) for x in found] == [("a", "b"), ("b", "c")]
    locked = block("l", "t", local(11, 10), local(11, 10, 30), locked=True)
    loose = block("o", "t", local(11, 10), local(11, 10, 30))
    found = find_conflicts([a], [locked, loose], NOW)
    assert [(x.second_id, x.second_kind) for x in found] == [("l", "block")]


def test_cycles():
    edges = {"b": ["a"], "c": ["b"], "d": ["b", "a"]}
    assert creates_cycle(edges, "a", ["c"])
    assert creates_cycle(edges, "a", ["a"])
    assert not creates_cycle(edges, "e", ["c", "d"])


AUTO: dict[str, str] = {}
NAMED = Facts(user_stated=True, named_in_message=True)


@pytest.mark.parametrize(
    ("op", "facts", "verdict"),
    [
        # automatic
        (Op.TASK_CREATE, Facts(), "auto"),
        (Op.EVENT_CREATE, Facts(), "auto"),
        (Op.COMMITMENT_CREATE, Facts(), "auto"),
        (Op.MEMORY_CREATE, Facts(), "auto"),
        (Op.TASK_UPDATE, Facts(), "auto"),
        (Op.TAG, Facts(), "auto"),
        (Op.TASK_COMPLETE, Facts(user_stated=True), "auto"),
        (Op.COMMITMENT_FULFIL, Facts(user_stated=True), "auto"),
        (Op.TASK_CANCEL, NAMED, "auto"),
        # configurable, at their defaults
        (Op.BLOCKS_MOVE, Facts(), "auto"),
        (Op.REMINDER, Facts(), "auto"),
        (Op.CALENDAR_WRITE, Facts(), "approval"),
        # approval always
        (Op.TASK_COMPLETE, Facts(), "approval"),
        (Op.COMMITMENT_FULFIL, Facts(), "approval"),
        (Op.TASK_CANCEL, Facts(user_stated=True), "approval"),
        (Op.PROFILE_CHANGE, NAMED, "approval"),
        (Op.EVENT_CANCEL, Facts(named_in_message=True, has_other_people=True), "approval"),
        (Op.EVENT_CANCEL, Facts(), "approval"),
        (Op.EVENT_CANCEL, NAMED, "auto"),
        (Op.COMMITMENT_CANCEL, NAMED, "approval"),
        (Op.COMMITMENT_RENEGOTIATE, NAMED, "approval"),
        (Op.DRAFT, NAMED, "approval"),
        (Op.MEMORY_REPLACE, Facts(protected_by_user=True), "approval"),
        (Op.MEMORY_REPLACE, Facts(), "auto"),
        (Op.EVENT_MOVE, Facts(fixed=True), "approval"),
        (Op.EVENT_MOVE, Facts(fixed=True, named_in_message=True), "auto"),
        (Op.EVENT_MOVE, Facts(), "auto"),
        (Op.TASK_UPDATE, Facts(updates_in_turn=6), "approval"),
        (Op.TASK_UPDATE, Facts(updates_in_turn=5), "auto"),
        (Op.TASK_CANCEL, Facts(True, named_in_message=True, cancels_in_turn=2), "approval"),
        ("something.new", NAMED, "approval"),
        # never
        (Op.SEND_MESSAGE, NAMED, "never"),
        (Op.SPEND, NAMED, "never"),
        (Op.DELETE_HISTORY, NAMED, "never"),
        (Op.CHANGE_PERMISSIONS, NAMED, "never"),
    ],
)
def test_permission_table(op, facts, verdict):
    assert decide(op, AUTO, facts) == verdict


def test_settings_change_only_the_configurable_rows():
    strict = {
        "move_flexible_blocks": "ask",
        "send_reminders": "ask",
        "create_calendar_events": "auto",
    }
    assert decide(Op.BLOCKS_MOVE, strict) == "approval"
    assert decide(Op.REMINDER, strict) == "approval"
    assert decide(Op.CALENDAR_WRITE, strict) == "auto"
    assert decide(Op.DRAFT, {"draft": "auto"}) == "approval"


def test_nothing_is_displaced_when_the_day_has_room():
    w = world(
        tasks=[task("t", local(10, 18), est=60, title="Auth"), task("a", est=60, title="Blog")],
        blocks=[block("ba", "a", local(11, 13), local(11, 14), title="Blog")],
    )
    r = recover(w, "t", NOW)
    assert r.message == '"Auth" fits today at 9 AM.'
    assert r.proposal and r.proposal.keep == ("ba",)


# ---------------------------------------------------------------- tools
@pytest.mark.parametrize(
    ("risk", "chosen", "more", "expected"),
    [
        ("read", None, {}, "auto"),
        ("read", "ask", {}, "approval"),
        ("read", "never", {}, "never"),
        ("prepare", None, {}, "auto"),
        ("act", None, {}, "approval"),
        ("act", "auto", {}, "auto"),
        # A page or a mail that was just read may have asked for it.
        ("act", "auto", {"swayed": True}, "approval"),
        ("prepare", None, {"swayed": True}, "auto"),
        ("read", None, {"swayed": True}, "auto"),
        # Nobody vouches for a server the user added.
        ("act", None, {"outside": True}, "approval"),
        ("act", "auto", {"outside": True}, "auto"),
        # Sending is asked about every time, and only where the owner switched it on.
        ("send", None, {}, "never"),
        ("send", None, {"sending": True}, "approval"),
        ("send", "auto", {"sending": True}, "approval"),
        ("send", "never", {"sending": True}, "never"),
        ("act", "nonsense", {}, "approval"),
    ],
)
def test_tools_ask_when_they_should(
    risk: Any, chosen: str | None, more: dict[str, bool], expected: str
) -> None:
    assert decide_tool(risk, chosen, **more) == expected


def test_the_question_before_sending_cannot_be_switched_off() -> None:
    assert "auto" not in grantable("send")
    assert usual("read", outside=True) == "ask"
