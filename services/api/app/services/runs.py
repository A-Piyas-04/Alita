"""The honest record behind the Agents screen: what each agent's code really did."""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from ..db import Tx

Trigger = Literal["chat", "schedule", "event", "user"]


def record(
    tx: Tx,
    agent: str,
    trigger: Trigger,
    summary: str,
    *,
    status: Literal["done", "failed", "skipped"] = "done",
    message_id: UUID | str | None = None,
    llm_calls: int = 0,
    error: str | None = None,
) -> UUID:
    row = tx.one(
        """insert into agent_runs
             (user_id, agent, trigger, status, summary, message_id, llm_calls, error, finished_at)
           values (%(uid)s, %(agent)s, %(trigger)s, %(status)s, %(summary)s, %(message)s,
                   %(calls)s, %(error)s, now()) returning id""",
        {
            "agent": agent,
            "trigger": trigger,
            "status": status,
            "summary": summary[:300],
            "message": message_id,
            "calls": llm_calls,
            "error": error,
        },
    )
    assert row is not None
    return UUID(str(row["id"]))


def begin(tx: Tx, agent: str, trigger: Trigger, message_id: UUID | str | None = None) -> UUID:
    """Under way: clients can show who is thinking right now."""
    row = tx.one(
        """insert into agent_runs (user_id, agent, trigger, status, message_id)
           values (%(uid)s, %(agent)s, %(trigger)s, 'running', %(message)s) returning id""",
        {"agent": agent, "trigger": trigger, "message": message_id},
    )
    assert row is not None
    return UUID(str(row["id"]))


def finish(tx: Tx, run_id: UUID, status: Literal["done", "failed"], summary: str) -> None:
    tx.run(
        """update agent_runs set status = %(status)s, summary = %(summary)s, llm_calls = 1,
             finished_at = now() where id = %(id)s and user_id = %(uid)s""",
        {"id": run_id, "status": status, "summary": summary[:300]},
    )


def enabled_agents(tx: Tx) -> dict[str, str | None]:
    """Agents that are switched on, with the user's extra instructions."""
    rows = tx.all(
        """select agent, extra_instructions from agent_settings
           where user_id = %(uid)s and enabled order by agent"""
    )
    return {r["agent"]: r["extra_instructions"] for r in rows}
