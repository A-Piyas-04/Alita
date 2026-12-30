"""Skills: how a kind of work is done well. Some come with ALITA, the rest are the user's own."""

from __future__ import annotations

import re
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

from .. import models as m
from ..ai.redact import redact
from ..db import Row, Tx
from ..errors import ApiError, not_found
from . import audit

FOLDER = Path(__file__).parent.parent / "skills"
OUTPUTS = ("message", "docx", "xlsx", "md")
MOST = 40
HEAD = re.compile(r"\A\s*---\s*\n(.*?)\n---\s*\n?(.*)\Z", re.DOTALL)


@dataclass(frozen=True, slots=True)
class Skill:
    slug: str
    name: str
    what: str
    instructions: str
    tools: tuple[str, ...] = ()
    output: str = "message"
    enabled: bool = True
    built_in: bool = False

    def may_use(self, tool: str) -> bool:
        """'github' stands for every tool of GitHub."""
        return not self.tools or tool in self.tools or tool.rsplit(".", 1)[0] in self.tools


def slug_of(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60]


def parse(text: str, slug: str = "", *, built_in: bool = False) -> Skill:
    """A SKILL.md: a few lines about it between dashes, then how it is done."""
    found = HEAD.match(text.replace("\r\n", "\n"))
    if found is None:
        raise ApiError("invalid", "A skill starts with its name and description between two ---.")
    about: dict[str, str] = {}
    key = ""
    for line in found[1].split("\n"):
        item = re.match(r"^\s+-\s*(.+)$", line)
        pair = re.match(r"^([\w-]+):\s*(.*)$", line)
        if pair:
            key = pair[1].lower()
            about[key] = pair[2].strip().strip("\"'")
        elif item and key:
            about[key] = f"{about[key]}, {item[1].strip()}".strip(", ")
    name = about.get("name", "")
    body = found[2].strip()
    if not name or not body:
        raise ApiError("invalid", "A skill needs a name, and instructions below it.")
    wanted = about.get("tools") or about.get("allowed-tools") or ""
    output = about.get("output", "message")
    return Skill(
        slug or slug_of(name),
        name[:80],
        about.get("description", "")[:400],
        body[:20_000],
        tuple(t for t in re.split(r"[,\s\[\]]+", wanted) if t),
        output if output in OUTPUTS else "message",
        built_in=built_in,
    )


@lru_cache
def built_in() -> Mapping[str, Skill]:
    files = sorted(FOLDER.glob("*.md"))
    return {f.stem: parse(f.read_text(encoding="utf-8"), f.stem, built_in=True) for f in files}


def _own(row: Row) -> Skill:
    return Skill(
        row["slug"],
        row["name"],
        row["what"],
        row["instructions"],
        tuple(row["tools"]),
        row["output"],
        row["enabled"],
    )


def every(tx: Tx) -> dict[str, Skill]:
    """The user's own win over a built-in one with the same name."""
    out = dict(built_in())
    for row in tx.all("select * from skills where user_id = %(uid)s order by name"):
        given = out.get(row["slug"])
        if row["instructions"]:
            out[row["slug"]] = _own(row)
        elif given:
            out[row["slug"]] = Skill(
                given.slug,
                given.name,
                given.what,
                given.instructions,
                given.tools,
                given.output,
                row["enabled"],
                built_in=True,
            )
    return out


def ready(tx: Tx) -> dict[str, Skill]:
    return {k: s for k, s in every(tx).items() if s.enabled}


def one(tx: Tx, slug: str) -> Skill:
    found = every(tx).get(slug)
    if found is None:
        raise not_found("That skill")
    return found


def model(s: Skill) -> m.Skill:
    return m.Skill(
        slug=s.slug,
        name=s.name,
        what=s.what,
        instructions=s.instructions,
        tools=list(s.tools),
        output=s.output,
        enabled=s.enabled,
        built_in=s.built_in,
    )


def _write(tx: Tx, slug: str, values: Mapping[str, Any]) -> None:
    tx.run(
        """insert into skills (user_id, slug, name, what, instructions, tools, output, enabled)
           values (%(uid)s, %(slug)s, %(name)s, %(what)s, %(instructions)s, %(tools)s,
                   %(output)s, %(enabled)s)
           on conflict (user_id, slug) do update set name = excluded.name, what = excluded.what,
             instructions = excluded.instructions, tools = excluded.tools,
             output = excluded.output, enabled = excluded.enabled""",
        {"slug": slug, **values},
    )


def save(tx: Tx, text: str, known: Collection[str], slug: str | None = None) -> Skill:
    """Adds one, or replaces the user's own `slug`. Tools that don't exist are named, not kept."""
    s = parse(redact(text)[0])
    slug = slug or s.slug
    if len(slug) < 2:
        raise ApiError("invalid", "Give the skill a name with letters in it.")
    groups = {t.rsplit(".", 1)[0] for t in known}
    odd = [t for t in s.tools if t not in known and t not in groups]
    if odd:
        raise ApiError("invalid", f"I don't have a tool called {odd[0][:60]}.")
    if slug in built_in():
        raise ApiError("conflict", "One of my own skills has that name. Give yours another one.")
    mine = tx.value("select count(*) from skills where user_id = %(uid)s")
    if mine >= MOST:
        raise ApiError("conflict", f"{MOST} skills is the most I can keep apart.")
    _write(
        tx,
        slug,
        {
            "name": s.name,
            "what": s.what,
            "instructions": s.instructions,
            "tools": list(s.tools),
            "output": s.output,
            "enabled": True,
        },
    )
    audit.record(tx, actor="user", action="skill.save", summary=f"Taught me: {s.name}")
    return one(tx, slug)


def switch(tx: Tx, slug: str, enabled: bool) -> Skill:
    s = one(tx, slug)
    _write(
        tx,
        slug,
        {
            "name": s.name,
            "what": s.what,
            "instructions": None if s.built_in else s.instructions,
            "tools": [] if s.built_in else list(s.tools),
            "output": s.output,
            "enabled": enabled,
        },
    )
    word = "on" if enabled else "off"
    audit.record(tx, actor="user", action="skill.switch", summary=f"Switched {s.name} {word}")
    return one(tx, slug)


def remove(tx: Tx, slug: str) -> None:
    s = one(tx, slug)
    if s.built_in:
        raise ApiError("conflict", "That one is mine. You can switch it off.")
    tx.run("delete from skills where user_id = %(uid)s and slug = %(slug)s", {"slug": slug})
    audit.record(tx, actor="user", action="skill.remove", summary=f"Forgot the skill {s.name}")


def menu(tx: Tx) -> str:
    return "\n".join(f"- {s.slug}: {s.what}" for s in ready(tx).values())
