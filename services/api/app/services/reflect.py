"""ALITA thinking on her own: before the day starts, and when a day falls apart.

Nobody wrote anything, so she may do less than in a conversation: rearrange, adjust, remember a
pattern, ask one thing, and speak up if it's worth it. Her specialists look first, like they do
for a hard message. Without a model none of this happens, and the plain planner carries on.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime
from typing import Any
from uuid import UUID

from ..ai import context, gateway, prompt
from ..ai.schemas import TaskUpdate, TurnResult
from ..config import get_settings
from ..db import user_tx
from ..engine.dates import to_local
from . import apply_turn, insights, runs, team, voice, world

log = logging.getLogger("alita")
WHO = ("planning", "monitoring", "personal_life", "goal")
QUIETLY = "I went over your week and changed a little."


@dataclass(frozen=True, slots=True)
class Thought:
    message_id: UUID
    conversation_id: UUID
    text: str
    cards: list[dict[str, Any]]


def think(user_id: UUID, now: datetime, why: str = "") -> Thought | None:
    """Everything it leads to happens in one transaction. None: nothing worth doing or saying."""
    if get_settings().llm_mode == "down" or not team.available():
        return None
    with user_tx(user_id) as tx:
        profile = world.profile(tx)
        enabled = runs.enabled_agents(tx)
        conversation = voice.conversation(tx)
        ctx = context.build(
            tx,
            conversation_id=conversation,
            message_id=None,
            message="",
            input_mode="text",
            vector=None,
            now=now,
        )
    name = profile["display_name"]
    ctx.message = "\n" + prompt.fill(
        "team/reflect",
        {
            "display_name": name or "The user",
            "moment": to_local(now, profile["timezone"]).strftime("%A %H:%M"),
            "why": f" {why}" if why else "",
        },
    )
    views = team.consult(
        user_id,
        ctx.text,
        [a for a in WHO if a in enabled],
        display_name=name,
        extra=enabled,
        plain=ctx.plain,
        trigger="schedule",
    )
    if not views:
        return None
    text = prompt.chat(name, prompt.fragments(enabled), ctx.heard(team.words(views)))
    try:
        result = gateway.generate("reflect", text, TurnResult)
    except (gateway.AiUnavailable, gateway.BadJson):
        return None
    with user_tx(user_id) as tx:
        message = voice.say(tx, "")
        turn = apply_turn.Turn(
            tx=tx,
            ctx=ctx,
            message="",
            message_id=None,
            reply_id=message["id"],
            now=now,
            enabled=enabled,
            autonomy=profile["autonomy"],
        )
        done = apply_turn.apply(turn, only_what_is_allowed(result))
        reply = done.reply or (QUIETLY if done.cards else "")
        if not reply:
            voice.unsay(tx, message["id"])
            return None
        done.cards.append(team.card(views).model_dump(mode="json"))
        apply_turn.save_cards(tx, message["id"], reply, done.cards)
    return Thought(message["id"], message["conversation_id"], reply, done.cards)


def only_what_is_allowed(r: TurnResult) -> TurnResult:
    """Unasked, she rearranges. She doesn't invent work, finish it, promise it or drop it."""
    return TurnResult(
        reply=r.reply,
        moves=r.moves[:4],
        tasks_update=[
            TaskUpdate(
                id=u.id,
                not_before=u.not_before,
                estimate_minutes=u.estimate_minutes,
                role=u.role,
                daily_minutes=u.daily_minutes,
                part_of_day=u.part_of_day,
                reason=u.reason,
            )
            for u in r.tasks_update[:4]
            if u.not_before or u.estimate_minutes or u.role or u.daily_minutes or u.part_of_day
        ],
        memories=[x for x in r.memories if x.kind == "behavior"][:2],
        questions=r.questions[:1],
        replan=r.replan,
    )


def out_loud(user_id: UUID, now: datetime, why: str) -> Thought | None:
    """During the day: think, and tell them now if this is a moment to be told things."""
    thought = think(user_id, now, why)
    if thought is None:
        return None
    with user_tx(user_id) as tx:
        if insights.may_notify(tx, "thought", "planning", now):
            insights.notify_thought(tx, now, thought.text, thought.conversation_id)
    return thought
