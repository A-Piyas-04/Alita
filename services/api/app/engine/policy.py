"""What ALITA may do on her own. The model can't see or change this table."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Literal

Verdict = Literal["auto", "approval", "never"]


class Op(StrEnum):
    TASK_CREATE = "task.create"
    TASK_UPDATE = "task.update"
    TASK_COMPLETE = "task.complete"
    TASK_CANCEL = "task.cancel"
    EVENT_CREATE = "event.create"
    EVENT_MOVE = "event.move"
    EVENT_CANCEL = "event.cancel"
    COMMITMENT_CREATE = "commitment.create"
    COMMITMENT_FULFIL = "commitment.fulfil"
    COMMITMENT_RENEGOTIATE = "commitment.renegotiate"
    COMMITMENT_CANCEL = "commitment.cancel"
    MEMORY_CREATE = "memory.create"
    MEMORY_REPLACE = "memory.replace"
    PROFILE_CHANGE = "profile.change"
    WEEK_CHANGE = "week.change"
    DRAFT = "draft"
    BLOCKS_MOVE = "blocks.move"
    REMINDER = "reminder"
    CALENDAR_WRITE = "calendar.write"
    TAG = "tag"
    SEND_MESSAGE = "message.send"
    SPEND = "money.spend"
    DELETE_HISTORY = "history.delete"
    CHANGE_PERMISSIONS = "permissions.change"


ALWAYS_AUTO = {
    Op.TASK_CREATE,
    Op.TASK_UPDATE,
    Op.EVENT_CREATE,
    Op.COMMITMENT_CREATE,
    Op.MEMORY_CREATE,
    Op.TAG,
}
CONFIGURABLE = {
    Op.BLOCKS_MOVE: ("move_flexible_blocks", "auto"),
    Op.REMINDER: ("send_reminders", "auto"),
    Op.CALENDAR_WRITE: ("create_calendar_events", "ask"),
}
NEVER = {Op.SEND_MESSAGE, Op.SPEND, Op.DELETE_HISTORY, Op.CHANGE_PERMISSIONS}
MAX_UPDATES_PER_TURN = 5


@dataclass(frozen=True, slots=True)
class Facts:
    """What code, not the model, established about the thing being changed."""

    user_stated: bool = False  # the user said it is done, in this message
    has_other_people: bool = False
    fixed: bool = False
    named_in_message: bool = False
    protected_by_user: bool = False  # pinned or edited memory
    adds: bool = False  # something new next to what is there, not a change to it
    updates_in_turn: int = 0
    cancels_in_turn: int = 0


def decide(op: Op | str, autonomy: Mapping[str, str], facts: Facts | None = None) -> Verdict:
    f = facts or Facts()
    try:
        op = Op(op)
    except ValueError:
        return "approval"
    if op in NEVER:
        return "never"
    if f.updates_in_turn > MAX_UPDATES_PER_TURN or f.cancels_in_turn > 1:
        return "approval"
    if op in ALWAYS_AUTO:
        return "auto"
    if op in CONFIGURABLE:
        key, default = CONFIGURABLE[op]
        return "auto" if autonomy.get(key, default) == "auto" else "approval"
    match op:
        case Op.TASK_COMPLETE | Op.COMMITMENT_FULFIL:
            return "auto" if f.user_stated else "approval"
        case Op.PROFILE_CHANGE | Op.WEEK_CHANGE:
            # Someone describing their own life doesn't need to confirm it a second time.
            return "auto" if f.user_stated and (f.adds or op is Op.WEEK_CHANGE) else "approval"
        case Op.TASK_CANCEL:
            return "auto" if f.user_stated and f.named_in_message else "approval"
        case Op.MEMORY_REPLACE:
            return "approval" if f.protected_by_user else "auto"
        case Op.EVENT_CANCEL:
            safe = f.named_in_message and not f.has_other_people
            return "auto" if safe else "approval"
        case Op.EVENT_MOVE:
            return "approval" if f.fixed and not f.named_in_message else "auto"
    return "approval"  # drafts, renegotiating or cancelling a promise


# ---------------------------------------------------------------- tools
Risk = Literal["read", "prepare", "act", "send"]
"""read: looks. prepare: makes something only the user has. act: changes something elsewhere that
can be changed back. send: reaches other people and can't be taken back."""
Level = Literal["never", "ask", "auto"]
STANDARD: dict[Risk, Level] = {"read": "auto", "prepare": "auto", "act": "ask", "send": "ask"}


def usual(risk: Risk, *, outside: bool = False) -> Level:
    """Without a choice of the user. What a server says about its own tools isn't believed."""
    return "ask" if outside else STANDARD[risk]


def decide_tool(
    risk: Risk,
    chosen: str | None,
    *,
    outside: bool = False,
    swayed: bool = False,
    sending: bool = False,
) -> Verdict:
    """`swayed`: this comes after reading something a stranger wrote, which may have asked for it.
    `sending`: the owner of this installation has allowed sending at all."""
    level = chosen if chosen in ("never", "ask", "auto") else usual(risk, outside=outside)
    if level == "never" or (risk == "send" and not sending):
        return "never"
    if risk == "send":
        return "approval"  # word for word, every time
    if swayed and risk != "read" and (risk == "act" or outside):
        return "approval"
    return "auto" if level == "auto" else "approval"


def grantable(risk: Risk) -> tuple[Level, ...]:
    """What the user can choose from. Nobody can switch off the question before sending."""
    return ("never", "ask") if risk == "send" else ("never", "ask", "auto")
