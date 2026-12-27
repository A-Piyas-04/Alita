"""Patterns computed from what really happened, each saved with its sample size."""

from __future__ import annotations

from collections import Counter
from datetime import timedelta
from typing import Any

from ..db import Tx
from ..engine.dates import to_local
from ..engine.effort import MIN_SAMPLES, learn_multiplier
from . import audit, clock, memories, world
from .briefs import estimate_samples
from .entities import By

LEARNED = By("memory", "Worked out from your finished work")
PARTS = ((5, 12, "in the morning"), (12, 17, "in the afternoon"), (17, 24, "in the evening"))


def run(tx: Tx) -> None:
    _estimates(tx)
    _productive_hours(tx)
    _slipping(tx)


def _estimates(tx: Tx) -> None:
    multiplier, size = learn_multiplier(estimate_samples(tx))
    if size < MIN_SAMPLES:
        return
    before = float(world.profile(tx)["estimate_multiplier"])
    if abs(before - multiplier) >= 0.05:
        tx.run(
            "update profiles set estimate_multiplier = %(x)s where user_id = %(uid)s",
            {"x": multiplier},
        )
        audit.record(
            tx,
            actor="planning",
            action="profile.learn",
            summary=f"Planning now allows {round((multiplier - 1) * 100)}% extra time for work",
            reason=f"Based on your last {size} finished tasks",
        )
    extra = round((multiplier - 1) * 100)
    if extra >= 10:
        _remember(tx, "Work takes about", f"{extra}% longer than the first guess", size, "tasks")


def _productive_hours(tx: Tx) -> None:
    tz = world.profile(tx)["timezone"]
    rows = tx.all(
        """select completed_at from tasks where user_id = %(uid)s and status = 'done'
           and completed_at > %(since)s""",
        {"since": clock.now() - timedelta(days=60)},
    )
    hours = [to_local(r["completed_at"], tz).hour for r in rows]
    if len(hours) < 10:
        return
    counts = Counter(name for h in hours for lo, hi, name in PARTS if lo <= h < hi)
    if not counts:
        return
    name, top = counts.most_common(1)[0]
    if top / len(hours) >= 0.5:
        _remember(tx, "Finishes most tasks", name, len(hours), "tasks")


def _slipping(tx: Tx) -> None:
    rows = tx.all(
        """select a.name, avg(t.postponed_count) as slips, count(*)::int as n from tasks t
           join life_areas a on a.id = t.area_id
           where t.user_id = %(uid)s and t.created_at > %(since)s
           group by a.name having count(*) >= 5 order by slips desc limit 1""",
        {"since": clock.now() - timedelta(days=60)},
    )
    if rows and rows[0]["slips"] >= 1:
        _remember(tx, "Tends to postpone work in", rows[0]["name"], rows[0]["n"], "tasks")


def _remember(tx: Tx, topic: str, finding: str, size: int, unit: str) -> None:
    """One memory per topic. Anything the user edited or pinned is theirs now."""
    old = tx.one(
        """select id, content, pinned, edited_by_user from memories
           where user_id = %(uid)s and status = 'active' and kind = 'behavior'
             and starts_with(content, %(topic)s) limit 1""",
        {"topic": topic},
    )
    if old and (old["pinned"] or old["edited_by_user"]):
        return
    values: dict[str, Any] = {
        "kind": "behavior",
        "content": f"{topic} {finding} (seen in {size} {unit}).",
        "importance": 3,
        "confidence": min(0.95, 0.5 + size / 50),
    }
    if old is None:
        memories.create(tx, values, LEARNED)
    elif old["content"] != values["content"]:
        memories.supersede(tx, old["id"], values, LEARNED)
