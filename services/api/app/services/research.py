"""Background look-ups. Every claim has to point at a source that was really read."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from datetime import timedelta
from typing import Any
from uuid import UUID

from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

from .. import models as m
from ..ai import gateway, prompt
from ..ai.redact import redact
from ..db import Row, Tx, user_tx
from ..errors import not_found
from ..tools import search
from . import audit, clock, queue, runs
from .entities import USER, By

log = logging.getLogger("alita")
QUESTION_CHARS = 2000


@dataclass(frozen=True, slots=True)
class Depth:
    """How much reading a question gets. It is one model call either way."""

    pages: int
    chars: int  # of each page
    findings: int
    words: int  # of the summary


SHORT = Depth(5, 5_000, 6, 120)
THOROUGH = Depth(10, 9_000, 14, 300)
WIDE = re.compile(
    r"\b(compar\w*|versus|vs|difference|pros and cons|trade-?offs?|options|alternatives"
    r"|thorough\w*|in depth|detail\w*|deep(?:er)?|comprehensive\w*|everything|overview"
    r"|history|state of|research)\b",
    re.I,
)


def depth(question: str) -> Depth:
    """A comparison or a big question reads more than a fact does."""
    wide = WIDE.search(question) or question.count("?") > 1 or len(question.split()) > 40
    return THOROUGH if wide else SHORT


class Found(BaseModel):
    claim: str
    source_ids: list[str] = Field(default_factory=list)


class Synthesis(BaseModel):
    summary: str
    findings: list[Found] = Field(default_factory=list)
    unknowns: list[str] = Field(default_factory=list)


def ask(tx: Tx, question: str, by: By = USER) -> Row:
    text = redact(question.strip()[:QUESTION_CHARS])[0]
    row = tx.one(
        "insert into research_items (user_id, question) values (%(uid)s, %(q)s) returning *",
        {"q": text},
    )
    assert row is not None
    audit.record(
        tx,
        actor=by.actor,
        action="research.create",
        summary=f"Looking into: {text[:200]}",
        entity_type="research",
        entity_id=row["id"],
        reason=by.reason,
        run_id=by.run_id,
    )
    queue.enqueue(tx, "research.run", clock.now(), {"id": str(row["id"])}, f"research:{row['id']}")
    return row


def one(tx: Tx, item_id: UUID | str) -> Row:
    row = tx.one(
        "select * from research_items where id = %(id)s and user_id = %(uid)s", {"id": item_id}
    )
    if row is None:
        raise not_found("That look-up")
    return row


def listing(tx: Tx) -> list[Row]:
    return tx.all(
        """select * from research_items where user_id = %(uid)s
           order by created_at desc limit 50"""
    )


def model(row: Row) -> m.Research:
    sources = [m.Source(**{k: s[k] for k in ("id", "title", "url")}) for s in row["sources"]]
    limited = any(s.get("limited") for s in row["sources"]) or not row["sources"]
    return m.Research(**{**row, "sources": sources, "limited": limited})


def _save(tx: Tx, item_id: Any, **values: Any) -> None:
    sets = ", ".join(f"{k} = %({k})s" for k in values)
    tx.run(
        f"update research_items set {sets} where id = %(id)s and user_id = %(uid)s",
        {**{k: Jsonb(v) if isinstance(v, list) else v for k, v in values.items()}, "id": item_id},
    )


def run(user_id: UUID, item_id: str) -> str | None:
    """Search, read, summarise. Returns the headline for the user, or None if already done."""
    with user_tx(user_id) as tx:
        row = one(tx, item_id)
        if row["status"] == "done":
            return None
        _save(tx, item_id, status="running")
    question = row["question"]
    much = depth(question)
    pages = search.gather(question, much.pages)
    sources = [
        {"id": f"S{i}", "title": p.title, "url": p.url, "limited": p.limited}
        for i, p in enumerate(pages, 1)
    ]
    if not pages:
        text = "I couldn't find a source I trust for this, so I'd rather not guess."
        return _finish(user_id, item_id, question, text, [], [], 0)
    blocks = "\n\n".join(
        f"[{s['id']}] {p.title} ({p.url})\n{p.text[: much.chars]}"
        for s, p in zip(sources, pages, strict=True)
    )
    try:
        out = gateway.generate(
            "research",
            prompt.fill(
                "research",
                {
                    "question": question,
                    "sources": blocks,
                    "words": str(much.words),
                    "findings": str(much.findings),
                },
            ),
            Synthesis,
        )
    except gateway.AiUnavailable as exc:
        with user_tx(user_id) as tx:
            # Not lost, only later: the sources are kept and shown meanwhile.
            _save(tx, item_id, status="queued", sources=sources)
            wait = timedelta(hours=6) if exc.out_of_quota else timedelta(minutes=20)
            queue.enqueue(
                tx, "research.run", clock.now() + wait, {"id": item_id}, f"research:{item_id}:later"
            )
        return None
    except gateway.BadJson:
        text = "I found sources but couldn't summarise them well. The links are below."
        return _finish(user_id, item_id, question, text, [], sources, 1)
    known = {s["id"] for s in sources}
    findings = [
        {"claim": f.claim, "source_ids": [i for i in f.source_ids if i in known]}
        for f in out.findings[: much.findings]
    ]
    backed = [f for f in findings if f["source_ids"]]
    summary = out.summary
    if out.unknowns:
        summary += " Still open: " + "; ".join(u.rstrip(".") for u in out.unknowns[:3]) + "."
    return _finish(user_id, item_id, question, summary, backed, sources, 1)


def _finish(
    user_id: UUID,
    item_id: str,
    question: str,
    summary: str,
    findings: list[dict[str, Any]],
    sources: list[dict[str, Any]],
    calls: int,
) -> str:
    with user_tx(user_id) as tx:
        _save(tx, item_id, status="done", summary=summary, findings=findings, sources=sources)
        runs.record(
            tx,
            "research",
            "event",
            f"Looked up “{question[:120]}” in {len(sources)} sources",
            llm_calls=calls,
        )
    return question


def fail(user_id: UUID, item_id: str) -> None:
    with user_tx(user_id) as tx:
        _save(tx, item_id, status="failed", summary="The look-up didn't work. Try again later.")
