"""Tells a piece of work that what it was waiting for has happened. Small on purpose: approvals and
actions use it, and the work itself uses them."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from ..ai.redact import redact
from ..db import Tx
from . import clock, queue

RESULT = 40_000  # of what one step found, kept for the steps after it


def keep(tx: Tx, step_id: UUID, text: str, foreign: bool) -> None:
    """All of the answer. The action itself only has room for a line."""
    tx.run(
        """update workflow_steps set result = %(text)s,
             foreign_text = foreign_text or %(foreign)s
           where id = %(id)s and user_id = %(uid)s""",
        {"id": step_id, "text": redact(text)[0][:RESULT], "foreign": foreign},
    )


def wake(tx: Tx, step_id: Any) -> None:
    run = tx.one(
        """select r.id, r.slices from workflow_steps s join workflow_runs r on r.id = s.run_id
           where s.id = %(id)s and s.user_id = %(uid)s and s.status = 'asking'""",
        {"id": step_id},
    )
    if run is not None:
        key = f"work:{run['id']}:{run['slices']}:{step_id}"
        queue.enqueue(tx, "work.advance", clock.now(), {"id": str(run["id"])}, key)
