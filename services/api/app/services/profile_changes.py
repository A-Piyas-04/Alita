"""Turns 'your life changed' into a question the user can answer. Never applies it here."""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from ..ai.schemas import ProfileChange
from ..db import Tx
from . import approvals, clock, entities, runs

OWNER = {
    "goal": "goal",
    "project": "goal",
    "person": "personal_life",
    "habit": "personal_life",
    "responsibility": "memory",
    "life_area": "memory",
}
LIVE = {
    "area": "archived_at is null",
    "person": "archived_at is null",
    "habit": "active",
    "responsibility": "status <> 'archived'",
    "goal": "status in ('active','paused')",
    "project": "status in ('active','paused')",
}


class Missing(Exception):
    """The change is about something that isn't in the profile. `label` says what kind."""

    def __init__(self, label: str) -> None:
        super().__init__(label)
        self.label = label


@dataclass(frozen=True, slots=True)
class Question:
    agent: str
    title: str
    why: str
    payload: dict[str, Any]


def _day(text: str | None) -> str | None:
    found = re.match(r"\d{4}-\d{2}-\d{2}", text or "")
    if not found:
        return None
    try:
        return datetime.fromisoformat(found.group()).date().isoformat()
    except ValueError:
        return None


def find_by_name(tx: Tx, entity: str, title: str) -> str | None:
    e = entities.ENTITIES[entity]
    row = tx.one(
        f"""select id from {e.table} where user_id = %(uid)s and {LIVE[entity]}
            and lower({e.name_column}) = lower(%(title)s)""",
        {"title": title.strip()},
    )
    return str(row["id"]) if row else None


def question(tx: Tx, item: ProfileChange, row_id: str | None, why: str) -> Question | None:
    """None when there is nothing to ask: it's already there, or already being asked."""
    entity = approvals.PROFILE_KINDS[item.kind]
    e = entities.ENTITIES[entity]
    payload: dict[str, Any] = {
        "kind": item.kind,
        "change": item.change,
        "title": item.title.strip()[:300],
        "details": item.details,
        "evidence": item.evidence,
        "target_date": _day(item.target_date),
    }
    name = payload["title"]
    if item.change == "update" and not row_id and not find_by_name(tx, entity, name):
        # "Update my job to BrightSoft" when no job is known yet is simply a new entry.
        item = item.model_copy(update={"change": "add"})
        payload["change"] = "add"
    if item.change == "add":
        if not name or find_by_name(tx, entity, name):
            return None
    else:
        row_id = row_id or find_by_name(tx, entity, item.title)
        if row_id is None:
            raise Missing(e.label)
        row = entities.get(tx, entity, row_id)
        name = row[e.name_column]
        payload |= {"id": row_id, "seen": row["updated_at"].isoformat()}
    verb = {"add": "Add", "archive": "Archive", "pause": "Pause", "update": "Update"}[item.change]
    title = f"{verb} the {e.label} “{name}”"
    waiting = tx.one(
        """select 1 from approvals where user_id = %(uid)s and status = 'pending'
           and action_type = 'profile.change' and title = %(title)s and expires_at > %(now)s""",
        {"title": title, "now": clock.now()},
    )
    if waiting:
        return None
    after = {"archive": "archived", "pause": "paused"}.get(item.change, payload["title"])
    before = None if item.change == "add" else name
    payload["lines"] = [approvals.line(e.label.capitalize(), before, after)]
    return Question(OWNER[item.kind], title, why, payload)


def propose_from_review(tx: Tx, item: ProfileChange) -> bool:
    """The weekly review noticed something. Same question, same approval, no chat turn."""
    if OWNER[item.kind] not in runs.enabled_agents(tx):
        return False
    try:
        q = question(tx, item, None, f"From your week: {item.evidence.strip()}")
    except Missing:
        return False
    if q is None:
        return False
    approvals.create(
        tx,
        agent=q.agent,
        action_type="profile.change",
        title=q.title,
        rationale=q.why,
        payload=q.payload,
    )
    return True
