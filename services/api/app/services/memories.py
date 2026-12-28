"""What ALITA knows. User edits win, private stays private, and delete really deletes."""

from __future__ import annotations

import math
import re
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb

from ..ai import gateway
from ..ai.redact import redact
from ..db import Row, Tx
from ..errors import ApiError, not_found
from . import audit, queue
from .entities import USER, By

COLUMNS = """m.id, m.user_id, m.kind, m.content, m.confidence, m.importance, m.sensitivity,
  m.status, m.superseded_by, m.person_id, m.source_message_id, m.occurred_at, m.expires_at,
  m.pinned, m.edited_by_user, m.last_confirmed_at, m.created_at, m.updated_at"""
SELECT = f"""select {COLUMNS}, s.content as source_text, s.created_at as source_at
from memories m left join messages s on s.id = m.source_message_id
where m.user_id = %(uid)s"""
SAME = 0.95
TOP = 12
HALF_LIFE_DAYS = 90
# A bad night matters for a few days. After that it's no longer who someone is.
FADES = timedelta(days=3)
FEELING = re.compile(
    r"\b(?:tired|exhausted|sleepy|stressed|overwhelmed|upset|sad|angry|frustrated|worn out|anxious"
    r"|unwell|sick|ill|slept|sleepless|(?:feels?|feeling) (?:like|down|low|bad))\b",
    re.IGNORECASE,
)
LASTING = re.compile(
    r"\b(?:always|usually|often|every|each|tends?|whenever|chronic\w*|since|regularly"
    r"|on \w+days)\b",
    re.IGNORECASE,
)


def one(tx: Tx, memory_id: UUID | str) -> Row:
    row = tx.one(SELECT + " and m.id = %(id)s", {"id": memory_id})
    if row is None:
        raise not_found("That memory")
    return row


def is_passing(content: str) -> bool:
    return bool(FEELING.search(content)) and not LASTING.search(content)


def _short(content: str) -> str:
    return content if len(content) <= 80 else content[:79].rstrip() + "…"


def create(tx: Tx, values: Mapping[str, Any], by: By = USER) -> tuple[Row, UUID | None]:
    """Saves a memory, or refreshes the identical one that is already there."""
    content, _ = redact(str(values["content"]).strip())
    if values.get("person_id"):
        _own_person(tx, values["person_id"])
    twin = tx.one(
        """select id from memories where user_id = %(uid)s and status = 'active'
           and kind = %(kind)s and lower(content) = lower(%(content)s)""",
        {"kind": values["kind"], "content": content},
    )
    if twin is not None:
        tx.run(
            "update memories set last_confirmed_at = now() where id = %(id)s and user_id = %(uid)s",
            {"id": twin["id"]},
        )
        return one(tx, twin["id"]), None
    row = tx.one(
        """insert into memories (user_id, kind, content, importance, confidence, sensitivity,
             pinned, person_id, source_message_id, expires_at, edited_by_user)
           values (%(uid)s, %(kind)s, %(content)s, %(importance)s, %(confidence)s,
             %(sensitivity)s, %(pinned)s, %(person_id)s, %(source)s, %(expires)s, %(mine)s)
           returning id""",
        {
            "kind": values["kind"],
            "content": content,
            "importance": values.get("importance", 3),
            "confidence": values.get("confidence", 1.0),
            "sensitivity": values.get("sensitivity", "normal"),
            "pinned": values.get("pinned", False),
            "person_id": values.get("person_id"),
            "source": values.get("source_message_id"),
            "expires": values.get("expires_at"),
            "mine": by.actor == "user",
        },
    )
    assert row is not None
    activity = audit.record(
        tx,
        actor=by.actor,
        action="memory.create",
        summary=_said(values.get("sensitivity"), "Remembered", content),
        entity_type="memory",
        entity_id=row["id"],
        reason=by.reason,
        before={},
        after=audit.snapshot(tx, "memories", [row["id"]]),
        undoable=True,
        run_id=by.run_id,
    )
    if values.get("sensitivity", "normal") == "normal":
        queue.embed_soon(tx)
    return one(tx, row["id"]), activity


def _said(sensitivity: object, verb: str, content: str) -> str:
    return f"{verb} something private" if sensitivity == "private" else f"{verb}: {_short(content)}"


def _own_person(tx: Tx, person_id: UUID | str) -> None:
    if not tx.one(
        "select 1 from people where id = %(id)s and user_id = %(uid)s", {"id": person_id}
    ):
        raise not_found("That person")


def edit(tx: Tx, memory_id: UUID, values: Mapping[str, Any]) -> tuple[Row, UUID | None]:
    current = one(tx, memory_id)
    changed = {k: v for k, v in values.items() if current.get(k) != v}
    if not changed:
        return current, None
    if changed.get("person_id"):
        _own_person(tx, changed["person_id"])
    before = audit.snapshot(tx, "memories", [memory_id])
    allowed = ("kind", "content", "importance", "sensitivity", "pinned", "person_id")
    names = [k for k in changed if k in allowed]
    sets = [f"{n} = %({n})s" for n in names]
    if {"content", "kind", "sensitivity"} & set(names):
        sets += ["embedding = null", "embedding_model = null"]
    if "content" in names:
        sets += ["edited_by_user = true", "confidence = 1", "last_confirmed_at = now()"]
    tx.run(
        f"update memories set {', '.join(sets)} where id = %(_id)s and user_id = %(uid)s",
        {**{n: changed[n] for n in names}, "_id": memory_id},
    )
    row = one(tx, memory_id)
    activity = audit.record(
        tx,
        actor="user",
        action="memory.update",
        summary=_said(row["sensitivity"], "Changed the memory", row["content"]),
        entity_type="memory",
        entity_id=memory_id,
        before=before,
        after=audit.snapshot(tx, "memories", [memory_id]),
        undoable=True,
    )
    if row["sensitivity"] == "normal":
        queue.embed_soon(tx)
    return row, activity


def is_protected(tx: Tx, memory_id: UUID | str) -> bool:
    row = one(tx, memory_id)
    return bool(row["pinned"] or row["edited_by_user"])


def supersede(
    tx: Tx, old_id: UUID | str, values: Mapping[str, Any], by: By
) -> tuple[Row, UUID | None]:
    """The old one stays in history, linked to what replaced it."""
    old = one(tx, old_id)
    row, _ = create(tx, {**values, "person_id": values.get("person_id") or old["person_id"]}, by)
    if row["id"] == old["id"]:
        return row, None
    before = audit.snapshot(tx, "memories", [old_id])
    tx.run(
        """update memories set status = 'superseded', superseded_by = %(new)s
           where id = %(id)s and user_id = %(uid)s""",
        {"new": row["id"], "id": old_id},
    )
    activity = audit.record(
        tx,
        actor=by.actor,
        action="memory.replace",
        summary=f"Corrected a memory: {_short(row['content'])}",
        entity_type="memory",
        entity_id=row["id"],
        reason=by.reason,
        before=before,
        after=audit.snapshot(tx, "memories", [old_id, row["id"]]),
        undoable=True,
        run_id=by.run_id,
    )
    return row, activity


def delete(tx: Tx, memory_id: UUID) -> UUID:
    """Permanent. The text must not live on in the activity log, cards or old proposals."""
    row = one(tx, memory_id)
    tx.run(
        """update activity_log set before = null, after = null, undoable = false,
             summary = 'A memory you deleted', reason = null
           where user_id = %(uid)s and (entity_id = %(id)s
             or before->'memories' @> %(ref)s or after->'memories' @> %(ref)s)""",
        {"id": memory_id, "ref": Jsonb([{"id": str(memory_id)}])},
    )
    tx.run(
        """update messages set cards = (
             select jsonb_agg(case when c->>'entity_id' = %(id)s
               then jsonb_build_object('type', 'notice', 'title', 'You deleted this memory')
               else c end) from jsonb_array_elements(cards) c)
           where user_id = %(uid)s and cards @> %(ref)s""",
        {"id": str(memory_id), "ref": Jsonb([{"entity_id": str(memory_id)}])},
    )
    tx.run(
        """update approvals set payload = '{}', title = 'A memory you deleted',
             rationale = '', status = case when status = 'pending' then 'expired' else status end
           where user_id = %(uid)s and action_type = 'memory.replace'
             and payload->>'id' = %(id)s""",
        {"id": str(memory_id)},
    )
    tx.run("delete from memories where id = %(id)s and user_id = %(uid)s", {"id": memory_id})
    return audit.record(
        tx,
        actor="user",
        action="memory.delete",
        summary=f"Deleted a {row['kind']} memory for good",
        entity_type="memory",
        entity_id=memory_id,
    )


def listing(
    tx: Tx, kind: str | None = None, q: str | None = None, ids: Sequence[UUID] | None = None
) -> list[Row]:
    """`ids` are vector matches, shown first; `q` also matches words."""
    query = SELECT + " and m.status = 'active'"
    params: dict[str, Any] = {}
    if kind:
        query += " and m.kind = %(kind)s"
        params["kind"] = kind
    if q:
        query += " and (m.content ilike %(like)s or m.id = any(%(ids)s))"
        params["like"] = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        params["ids"] = list(ids or [])
    query += " order by m.pinned desc, m.last_confirmed_at desc limit 200"
    rows = tx.all(query, params)
    if ids:
        place = {i: n for n, i in enumerate(ids)}
        rows.sort(key=lambda r: place.get(r["id"], len(place)))
    return rows


def vector_text(values: Sequence[float]) -> str:
    return "[" + ",".join(f"{v:.7g}" for v in values) + "]"


def similar(
    tx: Tx, vector: Sequence[float], limit: int = 40, *, clearly: bool = False
) -> list[Row]:
    floor = gateway.provider().likeness[clearly]
    return tx.all(
        """select * from match_memories(%(uid)s, %(q)s::extensions.vector, %(limit)s, %(floor)s)""",
        {"q": vector_text(vector), "limit": limit, "floor": floor},
    )


def score(similarity: float, importance: int, confidence: float, age: timedelta) -> float:
    recency = math.pow(0.5, max(0.0, age.total_seconds()) / (HALF_LIFE_DAYS * 86400))
    return 0.70 * similarity + 0.15 * importance / 5 + 0.10 * recency + 0.05 * confidence


def relevant(
    tx: Tx, vector: Sequence[float] | None, message: str, now: datetime, top: int = TOP
) -> list[Row]:
    """What belongs in the prompt: pinned, about people named, then the best matches.

    Never private: every query here says so, and private rows have no embedding to match.
    """
    always = tx.all(
        f"""select {COLUMNS} from memories m left join people p on p.id = m.person_id
            where m.user_id = %(uid)s and m.status = 'active' and m.sensitivity = 'normal'
              and (m.expires_at is null or m.expires_at > %(now)s)
              and (m.pinned or (p.id is not null and (
                    position(lower(p.name) in lower(%(text)s)) > 0
                    or exists (select 1 from unnest(p.aliases) a
                               where position(lower(a) in lower(%(text)s)) > 0))))
            order by m.pinned desc, m.importance desc limit 12""",
        {"now": now, "text": message},
    )
    if vector is not None:
        found = [
            {
                **r,
                "rank": score(
                    r["similarity"], r["importance"], float(r["confidence"]), now - r["created_at"]
                ),
            }
            for r in similar(tx, vector)
        ]
        found.sort(key=lambda r: -r["rank"])
    else:
        found = tx.all(
            f"""select {COLUMNS} from memories m
                where m.user_id = %(uid)s and m.status = 'active' and m.sensitivity = 'normal'
                  and (m.expires_at is null or m.expires_at > %(now)s)
                order by m.importance desc, m.last_confirmed_at desc limit %(top)s""",
            {"now": now, "top": top},
        )
    out, seen = list(always), {r["id"] for r in always}
    for r in found:
        if len(out) >= max(top, len(always)):
            break
        if r["id"] not in seen:
            seen.add(r["id"])
            out.append(r)
    return out


def pending_embeddings(tx: Tx, limit: int = 50) -> list[Row]:
    return tx.all(
        """select id, kind, content from memories
           where user_id = %(uid)s and status = 'active' and sensitivity = 'normal'
             and embedding is null order by created_at limit %(limit)s""",
        {"limit": limit},
    )


def store_embedding(tx: Tx, memory_id: UUID, vector: Sequence[float], model: str) -> bool:
    """Saves the vector. If an older memory says the same thing, refreshes that one instead."""
    row = tx.one(
        """select id, kind, content, sensitivity, pinned, edited_by_user, created_at from memories
           where id = %(id)s and user_id = %(uid)s and status = 'active' for update""",
        {"id": memory_id},
    )
    if row is None or row["sensitivity"] != "normal":
        return False
    twin = tx.one(
        """select m.id from match_memories(%(uid)s, %(q)s::extensions.vector, 5, %(same)s) m
           where m.kind = %(kind)s and m.id <> %(id)s limit 1""",
        {"q": vector_text(vector), "same": SAME, "kind": row["kind"], "id": memory_id},
    )
    if twin is not None and not row["pinned"] and not row["edited_by_user"]:
        tx.run(
            "update memories set last_confirmed_at = now() where id = %(id)s and user_id = %(uid)s",
            {"id": twin["id"]},
        )
        tx.run(
            """update memories set status = 'superseded', superseded_by = %(twin)s
               where id = %(id)s and user_id = %(uid)s""",
            {"twin": twin["id"], "id": memory_id},
        )
        return False
    tx.run(
        """update memories set embedding = %(q)s::extensions.vector, embedding_model = %(model)s
           where id = %(id)s and user_id = %(uid)s and content = %(content)s""",
        {
            "q": vector_text(vector),
            "model": model,
            "id": memory_id,
            "content": row["content"],
        },
    )
    return True


def require_not_empty(text: str) -> str:
    if not text.strip():
        raise ApiError("invalid", "A memory needs some words.")
    return text
