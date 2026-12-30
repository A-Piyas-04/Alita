"""The part of a turn that uses tools: first what she looks up, then what she wants done."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import TYPE_CHECKING

from .. import models as m
from ..ai.schemas import ToolUse
from ..errors import ApiError
from ..toolbox.base import Call, Tool, ToolTrouble
from . import devices, doing

if TYPE_CHECKING:
    from .apply_turn import Turn

RESEARCH = frozenset({"web", "papers", "news"})


def on(tools: Mapping[str, Tool], enabled: Mapping[str, str | None]) -> dict[str, Tool]:
    """Switching an agent off takes its tools away as well."""

    def belongs_to(tool: Tool) -> str:
        if tool.group in RESEARCH:
            return "research"
        return "" if tool.local or tool.device else "automation"

    return {n: t for n, t in tools.items() if belongs_to(t) in {"", *enabled}}


def lookups(
    uses: Sequence[ToolUse], tools: Mapping[str, Tool], chosen: Mapping[str, str], find: object
) -> tuple[list[doing.Wish], list[str]]:
    """What can be looked up right away, and what was wrong with the rest of the looking."""
    wishes, trouble = [], []
    for use in uses:
        tool = tools.get(use.tool.strip())
        if tool is not None and (tool.risk != "read" or doing.verdict(tool, chosen) != "auto"):
            continue
        try:
            wishes.append(doing.understand(use, tools, find))
        except ToolTrouble as exc:
            trouble.append(exc.message)
    return wishes, trouble


def carry_out(t: Turn, uses: Sequence[ToolUse]) -> None:
    chosen = doing.grants(t.tx) if uses else {}
    for n, use in enumerate(uses):
        try:
            wish = doing.understand(use, t.tools, t.ctx.handles.find)
            _one(t, wish, chosen, n)
        except (ToolTrouble, ApiError) as exc:
            t.note(exc.message)


def _one(t: Turn, w: doing.Wish, chosen: Mapping[str, str], n: int) -> None:
    tool = w.tool
    verdict = doing.verdict(tool, chosen, t.swayed)
    if verdict == "never":
        t.note(f"I may not use {tool.name}. You decide that in Settings.")
    elif verdict == "approval":
        _ask(t, w)
    elif tool.risk == "read":
        return  # she has already seen what it found
    elif tool.local:
        _here(t, w)
    else:
        target = devices.pick(t.tx, tool, w.args, t.device) if tool.device else None
        row = doing.plan(
            t.tx,
            tool,
            w.args,
            doing.key_of("turn", t.reply_id, n),
            message_id=t.reply_id,
            device_id=target,
        )
        if target is None:
            t.actions.append(row["id"])
        t.by("automation", w.why)
        t.did_it("automation", row["title"].lower())
        t.card("action", row["title"], entity_id=row["id"])


def _ask(t: Turn, w: doing.Wish) -> None:
    given = w.args.model_dump(mode="json", exclude_none=True)
    why = w.why or w.tool.what
    if t.swayed and w.tool.risk != "read":
        why += " This came up after I read something from outside, so please look closely."
    t.by("automation")
    t.ask(
        agent="automation",
        action_type="tool.run",
        title=doing.title(w.tool, w.args),
        why=why,
        payload={
            "tool": w.tool.name,
            "args": given,
            "lines": doing.lines(w.tool, w.args),
            "device": str(t.device) if t.device else None,
        },
    )


def _here(t: Turn, w: doing.Wish) -> None:
    """In our own data, so it is part of this turn: all of it happens, or none."""
    by = t.by("automation", w.why)
    links = {"conversation_id": t.conversation_id}
    with t.tx.conn.transaction():
        out = w.tool.run(Call(t.tx.user_id, t.now, by, links, open_tx=t.tx), w.args)
    t.did_it("automation", out.said)
    if out.file_id:
        t.card(
            "file",
            out.said,
            entity_id=out.file_id,
            actions=[m.CardAction(kind="open_file", label="Open", target=str(out.file_id))],
        )
    else:
        t.card("notice", out.said)
