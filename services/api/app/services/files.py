"""Files as things of their own: kept, linked, read, searched and made. The bytes live in Postgres.

Everything about where they live is in `_put` and `content`, so another store is one change away.
"""

from __future__ import annotations

import hashlib
import re
from collections.abc import Mapping, Sequence
from datetime import timedelta
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field

from .. import models as m
from ..ai import gateway, prompt
from ..ai.redact import redact
from ..db import Row, Tx, user_tx
from ..errors import ApiError, not_found
from ..tools import documents
from ..tools.documents import Format, Passage, Unreadable
from . import audit, clock, entities, queue
from .entities import USER, By
from .memories import vector_text

MAX_BYTES = 4_000_000  # what the host lets through in one request
MAX_TOTAL = 100_000_000  # of the 500 MB the free database has
GLANCE = timedelta(hours=24)  # a look at the screen or through the camera isn't kept
LOOKABLE = ("image", "audio", "pdf")  # a model can read these when code can't
RANK = 60  # how much the first places count when two searches are put together
LIVE = "deleted_at is null and (expires_at is null or expires_at > now())"
WAITING = "I haven't read it yet."
KEPT_SHUT = "It's private, so I haven't looked inside."


class Reading(BaseModel):
    """What a model sees or hears in a file that has no text of its own."""

    what: str = Field(description="What it is, in one short sentence")
    text: str = Field("", description="Every word in it, in order. Empty if there are none")


# ---------------------------------------------------------------- keeping
def add(
    tx: Tx,
    name: str,
    data: bytes,
    by: By = USER,
    *,
    source: str = "user",
    private: bool = False,
    glance: bool = False,
    links: Mapping[str, Any] | None = None,
    activity: bool = True,
) -> Row:
    clean = re.sub(r"[\x00-\x1f/\\:*?\"<>|]+", " ", name).rstrip(" .").strip()[-200:]
    clean = clean or "File"
    if not data:
        raise ApiError("invalid", "That file is empty.")
    if len(data) > MAX_BYTES:
        raise ApiError("invalid", "That file is too large. I can take up to 4 MB.")
    used = tx.value("select coalesce(sum(size), 0) from files where user_id = %(uid)s")
    if used + len(data) > MAX_TOTAL:
        raise ApiError("invalid", "Your file space is full. Delete some you no longer need.")
    try:
        kind, mime = documents.sniff(clean, data)
        passages = documents.read(kind, clean, data)
    except Unreadable as exc:
        raise ApiError("invalid", str(exc)) from exc
    note = None
    state = "ready" if passages else "waiting" if kind in LOOKABLE else "unreadable"
    if state == "unreadable":
        note = "There is nothing written in it."
    elif state == "waiting":
        state, note = ("unreadable", KEPT_SHUT) if private else ("waiting", None)
    row = entities.insert(
        tx,
        "file",
        {
            "name": clean,
            "kind": kind,
            "mime": mime,
            "size": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
            "source": source,
            "state": state,
            "note": note,
            "private": private,
            "expires_at": clock.now() + GLANCE if glance else None,
            **(links or {}),
        },
    )
    tx.run(
        "insert into file_contents (file_id, user_id, data) values (%(id)s, %(uid)s, %(data)s)",
        {"id": row["id"], "data": data},
    )
    _put_text(tx, row["id"], passages)
    if activity and not glance:
        made = source == "alita"
        audit.record(
            tx,
            actor=by.actor,
            action="file.create",
            summary=f'{"Made" if made else "Added"} the file "{clean}"',
            entity_type="file",
            entity_id=row["id"],
            reason=by.reason,
            before={},
            after=audit.snapshot(tx, "files", [row["id"]]),
            run_id=by.run_id,
        )
    if not private and not glance:
        read_soon(tx, row["id"])
    return one(tx, row["id"])


def _put_text(tx: Tx, file_id: UUID, passages: Sequence[Passage]) -> None:
    tx.run("delete from file_chunks where file_id = %(id)s and user_id = %(uid)s", {"id": file_id})
    chars = 0
    for n, p in enumerate(documents.chunks(passages)):
        text = redact(p.text)[0]
        chars += len(text)
        tx.run(
            """insert into file_chunks (user_id, file_id, n, place, content)
               values (%(uid)s, %(id)s, %(n)s, %(place)s, %(text)s)""",
            {"id": file_id, "n": n, "place": p.place, "text": text},
        )
    if chars:
        tx.run(
            """update files set chars = %(n)s, state = 'ready'
               where id = %(id)s and user_id = %(uid)s""",
            {"n": chars, "id": file_id},
        )


def read_soon(tx: Tx, file_id: UUID | str) -> None:
    queue.enqueue(tx, "file.read", clock.now(), {"id": str(file_id)}, f"file.read:{file_id}")


def make(
    tx: Tx,
    title: str,
    form: Format,
    content: str,
    by: By,
    links: Mapping[str, Any] | None = None,
) -> Row:
    """A document of her own. Never shown a private file, so it can't hold what is in one."""
    if not content.strip():
        raise ApiError("invalid", "There's nothing to put in that file yet.")
    base = re.sub(rf"\.{form}$", "", title.strip(), flags=re.IGNORECASE) or "Document"
    data = documents.write(form, base, content)
    return add(tx, f"{base[:190]}.{form}", data, by, source="alita", links=links)


# ---------------------------------------------------------------- finding
def one(tx: Tx, file_id: UUID | str) -> Row:
    row = tx.one(
        f"select * from files where id = %(id)s and user_id = %(uid)s and {LIVE}", {"id": file_id}
    )
    if row is None:
        raise not_found("That file")
    return row


def content(tx: Tx, file_id: UUID | str) -> bytes:
    data = tx.value(
        "select data from file_contents where file_id = %(id)s and user_id = %(uid)s",
        {"id": file_id},
    )
    if data is None:
        raise not_found("That file")
    return bytes(data)


def listing(
    tx: Tx,
    *,
    q: str | None = None,
    project_id: UUID | None = None,
    task_id: UUID | None = None,
    source: str | None = None,
    limit: int = 100,
) -> list[Row]:
    query = f"select * from files where user_id = %(uid)s and {LIVE} and source <> 'capture'"
    params: dict[str, Any] = {"limit": limit}
    for column, value in {"project_id": project_id, "task_id": task_id, "source": source}.items():
        if value:
            query += f" and {column} = %({column})s"
            params[column] = value
    if q:
        like = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        query += """ and (name ilike %(like)s or note ilike %(like)s or id in (
            select file_id from file_chunks where user_id = %(uid)s
              and words @@ websearch_to_tsquery('simple', %(q)s)))"""
        params |= {"like": f"%{like}%", "q": q}
    return tx.all(query + " order by created_at desc limit %(limit)s", params)


def model(row: Row) -> m.File:
    return m.File(**row)


def of(tx: Tx, ids: Sequence[UUID]) -> dict[UUID, m.File]:
    if not ids:
        return {}
    rows = tx.all(
        f"select * from files where user_id = %(uid)s and id = any(%(ids)s) and {LIVE}",
        {"ids": list(ids)},
    )
    return {r["id"]: model(r) for r in rows}


def search(
    tx: Tx,
    query: str,
    vector: Sequence[float] | None,
    limit: int = 8,
    file_ids: Sequence[UUID | str] | None = None,
) -> list[Row]:
    """Passages that match by meaning or by words, the ones that do both first. Never private."""
    base = f"""select c.id, c.file_id, c.n, c.place, c.content, f.name from file_chunks c
        join files f on f.id = c.file_id where c.user_id = %(uid)s and not f.private
        and f.deleted_at is null and (f.expires_at is null or f.expires_at > now())
        {"and c.file_id = any(%(files)s::uuid[])" if file_ids else ""}"""
    params: dict[str, Any] = {"q": query, "files": [str(i) for i in file_ids or []]}
    # Any of the words will do: the ranking puts those with most of them first.
    words = " or ".join(dict.fromkeys(re.findall(r"\w{3,}", query.lower())))[:600]
    found = tx.all(
        f"""{base} and c.words @@ websearch_to_tsquery('simple', %(words)s)
            order by ts_rank(c.words, websearch_to_tsquery('simple', %(words)s)) desc, c.n
            limit 30""",
        {**params, "words": words},
    )
    lists = [found]
    if vector is not None:
        floor = gateway.provider().likeness[0]
        near = "c.embedding operator(extensions.<=>) %(v)s::extensions.vector"
        lists.append(
            tx.all(
                f"""{base} and c.embedding is not null
                    and 1 - ({near}) > %(floor)s order by {near} limit 30""",
                {**params, "v": vector_text(vector), "floor": floor},
            )
        )
    score: dict[UUID, float] = {}
    rows: dict[UUID, Row] = {}
    for ranked in lists:
        for place, r in enumerate(ranked):
            score[r["id"]] = score.get(r["id"], 0) + 1 / (RANK + place)
            rows[r["id"]] = r
    return [rows[i] for i in sorted(score, key=lambda i: -score[i])[:limit]]


def text(tx: Tx, file_id: UUID | str, limit: int, about: str = "") -> str:
    """The whole of it if it fits, otherwise how it starts and the parts that matter here."""
    row = one(tx, file_id)
    if row["private"]:
        return KEPT_SHUT
    rows = _chunks(tx, file_id)
    if not rows:
        return row["note"] or WAITING
    if row["chars"] > limit:
        keep, size = set(), 0
        best = [r["n"] for r in search(tx, about, None, 30, [file_id])] if about else []
        for n in [0, 1, *best, *range(2, len(rows))]:
            if n < len(rows) and n not in keep:
                size += len(rows[n]["content"])
                if size > limit:
                    break
                keep.add(n)
        rows = [r for r in rows if r["n"] in keep]
    return _joined(rows)


def words(tx: Tx, file_id: UUID | str) -> str:
    """All of it, for the owner's own eyes."""
    return _joined(_chunks(tx, file_id))


def _chunks(tx: Tx, file_id: UUID | str) -> list[Row]:
    return tx.all(
        """select n, place, content from file_chunks
           where file_id = %(id)s and user_id = %(uid)s order by n""",
        {"id": file_id},
    )


def _joined(rows: Sequence[Row]) -> str:
    out: list[str] = []
    place, last = "", -1
    for r in rows:
        if r["n"] != last + 1:
            out.append("[…]")
        if r["place"] and r["place"] != place:
            out.append(f"[{r['place']}]")
        place, last = r["place"], r["n"]
        out.append(r["content"])
    return "\n".join(out)


# ---------------------------------------------------------------- changing
def change(tx: Tx, file_id: UUID | str, values: Mapping[str, Any], by: By = USER) -> Row:
    row = one(tx, file_id)
    values = dict(values)
    if values.get("name"):
        # The ending says what it is, so it stays.
        ending = re.search(r"\.\w{1,8}$", row["name"])
        if ending and not values["name"].lower().endswith(ending[0].lower()):
            values["name"] += ending[0]
    entities.update(tx, "file", file_id, values, by)
    if values.get("private") is False and row["private"]:
        if row["state"] == "unreadable" and row["kind"] in LOOKABLE:
            tx.run(
                """update files set state = 'waiting', note = null
                   where id = %(id)s and user_id = %(uid)s""",
                {"id": file_id},
            )
        read_soon(tx, file_id)
    return one(tx, file_id)


def remove(tx: Tx, file_id: UUID | str, by: By = USER) -> UUID | None:
    row = one(tx, file_id)
    summary = f'Deleted the file "{row["name"]}"'
    return entities.update(
        tx, "file", file_id, {"deleted_at": clock.now()}, by, summary, action="delete"
    )[1]


# ---------------------------------------------------------------- in the background
def media(tx: Tx, row: Row) -> gateway.Media:
    if row["private"]:
        raise ApiError("conflict", KEPT_SHUT)
    return gateway.Media(content(tx, row["id"]), row["mime"])


def look(user_id: UUID, file_id: str) -> bool:
    """Reads what code couldn't, and makes it findable by meaning. False: try again later."""
    with user_tx(user_id) as tx:
        try:
            row = one(tx, file_id)
        except ApiError:
            return True
        if row["private"]:
            return True
        seen = media(tx, row) if row["state"] == "waiting" else None
    if seen is not None and not _look_inside(user_id, row, seen):
        return False
    return _embed(user_id, file_id)


def _look_inside(user_id: UUID, row: Row, seen: gateway.Media) -> bool:
    try:
        out = gateway.generate(
            "read_file", prompt.fill("read_file", {"name": row["name"]}), Reading, media=[seen]
        )
    except gateway.AiUnavailable:
        return False
    except gateway.BadJson:
        out = Reading(what="")
    what = redact(out.what.strip())[0][:300]
    with user_tx(user_id) as tx:
        _put_text(tx, row["id"], [Passage("", t) for t in (what, out.text.strip()) if t])
        tx.run(
            """update files set note = %(note)s, state = %(state)s
               where id = %(id)s and user_id = %(uid)s""",
            {
                "note": what or "I couldn't make out what is in it.",
                "state": "ready" if what else "unreadable",
                "id": row["id"],
            },
        )
    return True


def _embed(user_id: UUID, file_id: str) -> bool:
    while True:
        with user_tx(user_id) as tx:
            rows = tx.all(
                """select c.id, c.content, f.name from file_chunks c
                   join files f on f.id = c.file_id
                   where c.file_id = %(id)s and c.user_id = %(uid)s and c.embedding is null
                     and not f.private order by c.n limit 50""",
                {"id": file_id},
            )
        if not rows:
            return True
        vectors = gateway.embed_documents([(r["name"], r["content"]) for r in rows])
        if vectors is None:
            return False
        with user_tx(user_id) as tx:
            # It may have become private while the model was thinking.
            tx.run("select 1 from files where id = %(id)s for update", {"id": file_id})
            for r, v in zip(rows, vectors, strict=True):
                tx.run(
                    """update file_chunks set embedding = %(v)s::extensions.vector
                       where id = %(id)s and user_id = %(uid)s and not exists
                         (select 1 from files where id = file_id and private)""",
                    {"v": vector_text(v), "id": r["id"]},
                )
