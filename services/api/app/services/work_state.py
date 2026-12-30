"""Everything about one run of a piece of work, and writing down how far it is."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any, Literal
from uuid import UUID

from ..ai import gateway
from ..ai.redact import redact
from ..db import Row, Tx, user_tx
from ..engine import steps as order
from ..engine.dates import to_local
from ..toolbox.base import Tool, clip
from . import clock, doing, runs, skills, turn_tools, work, world

FOUND = 60_000  # characters of earlier results one step gets to see
OUTPUTS = {
    "message": "a message to them. Nothing to keep unless they asked for it",
    "docx": "a Word document",
    "xlsx": "a spreadsheet, so its content is one Markdown table for each sheet",
    "md": "a Markdown document",
}
Next = Literal["go", "wait", "over"]


@dataclass
class Go:
    user_id: UUID
    run_id: str
    used: gateway.Meter

    def tx(self) -> Any:
        return user_tx(self.user_id)


@dataclass(frozen=True, slots=True)
class Now:
    """Everything about it at this moment, read in one go."""

    work: Row
    run: Row
    steps: list[Row]
    tools: dict[str, Tool]
    chosen: dict[str, str]
    skill: skills.Skill | None
    name: str
    tz: str

    @property
    def swayed(self) -> bool:
        return bool(self.run["data"]) or any(s["foreign_text"] for s in self.steps)

    @property
    def done(self) -> dict[int, Row]:
        return {s["n"]: s for s in self.steps if s["status"] == "done"}


def lock(tx: Tx, run_id: Any) -> Row | None:
    return tx.one(
        "select * from workflow_runs where id = %(id)s and user_id = %(uid)s for update",
        {"id": run_id},
    )


def look(tx: Tx, run_id: Any) -> Now:
    run = lock(tx, run_id)
    assert run is not None
    row = work.one(tx, run["workflow_id"])
    skill = skills.every(tx).get(row["skill"] or "")
    tools = turn_tools.on(doing.allowed(tx), runs.enabled_agents(tx))
    if skill:
        tools = {n: t for n, t in tools.items() if skill.may_use(n)}
    profile = world.profile(tx)
    return Now(
        row,
        run,
        work.steps_of(tx, [run["id"]]).get(run["id"], []),
        tools,
        doing.grants(tx),
        skill,
        profile["display_name"] or "the user",
        profile["timezone"],
    )


def save_run(tx: Tx, run_id: Any, **values: Any) -> None:
    sets = ", ".join(f"{k} = %({k})s" for k in values)
    tx.run(
        f"update workflow_runs set {sets} where id = %(id)s and user_id = %(uid)s",
        {**values, "id": run_id},
    )


def save_step(tx: Tx, step: Row, status: order.Status, said: str, **values: Any) -> None:
    ended = clock.now() if status in order.OVER else None
    changes = {
        "status": status,
        "said": redact(clip(" ".join(said.split()), 400))[0],
        "finished_at": ended,
        **values,
    }
    sets = ", ".join(f"{k} = %({k})s" for k in changes)
    tx.run(
        f"update workflow_steps set {sets} where id = %(id)s and user_id = %(uid)s",
        {**changes, "id": step["id"]},
    )


def as_steps(steps: Sequence[Row]) -> list[order.Step]:
    return [order.Step(s["n"], tuple(s["after"]), s["status"], s["not_before"]) for s in steps]


def left(go: Go, at: Now) -> int:
    return int(at.work["max_calls"]) - int(at.run["calls"]) - go.used.calls


def found(at: Now, wanted: Sequence[int], limit: int = FOUND) -> str:
    """What came out of the steps before, each with a fair share of the room."""
    some = [s for s in at.steps if s["n"] in wanted]
    if not some:
        return "(nothing)"
    each = limit // len(some)
    parts = []
    for s in some:
        text = s["result"] if s["status"] == "done" else f"It didn't work: {s['said']}"
        parts.append(f"## S{s['n']} {s['title']}\n{clip(text or s['said'] or '', each)}")
    return "\n\n".join(parts)


def moment(at: Now) -> str:
    return f"{to_local(clock.now(), at.tz):%A %Y-%m-%d %H:%M}"


def method(at: Now) -> str:
    s = at.skill
    return f"\n## How this kind of work is done well\n{s.instructions}" if s else ""


def last_time(tx: Tx, at: Now) -> str:
    """What came out last time, so a repeated job says what is new."""
    last = tx.one(
        """select headline, result, finished_at from workflow_runs
           where user_id = %(uid)s and workflow_id = %(id)s and status in ('done', 'partly')
           order by finished_at desc limit 1""",
        {"id": at.work["id"]},
    )
    if last is None:
        return ""
    day = to_local(last["finished_at"], at.tz)
    came = f"{last['headline']}\n{clip(last['result'] or '', 4000)}"
    return f"## Last time, {day:%a %d %b %H:%M}\n{came}"
