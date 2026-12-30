"""The order in which the steps of a piece of work happen, and what came of it. Pure."""

from __future__ import annotations

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from datetime import datetime
from typing import Literal

Status = Literal["waiting", "running", "asking", "done", "failed", "skipped"]
OVER = frozenset({"done", "failed", "skipped"})
MOST = 10  # steps in one plan
AT_ONCE = 3
HOLE = re.compile(r"\{\{\s*S(\d{1,2})\s*\}\}")


@dataclass(frozen=True, slots=True)
class Step:
    n: int
    after: tuple[int, ...] = ()
    status: Status = "waiting"
    not_before: datetime | None = None


def in_order(wanted: Sequence[tuple[int, Sequence[int], Sequence[int]]]) -> list[tuple[int, ...]]:
    """Makes a plan sound: for each step, the earlier steps it needs.

    Each item is (its own number, the numbers it says it needs, the numbers its text refers to). A
    step can only wait for one that comes before it, so nothing can wait in a circle.
    """
    place: dict[int, int] = {}
    out = []
    for i, (number, needs, refers) in enumerate(wanted, 1):
        known = {place[x] for x in [*needs, *refers] if x in place}
        out.append(tuple(sorted(known)))
        place.setdefault(number, i)
    return out


def refers(text: str) -> list[int]:
    return [int(n) for n in HOLE.findall(text)]


def fill(text: str, results: Mapping[int, str]) -> str:
    """Puts what earlier steps found where the plan left room for it. Once, never inside it."""
    return HOLE.sub(lambda f: results.get(int(f[1]), ""), text)


def renumber(text: str, places: Mapping[int, int]) -> str:
    return HOLE.sub(lambda f: f"{{{{S{places[int(f[1])]}}}}}" if int(f[1]) in places else "", text)


def settle(steps: Sequence[Step]) -> list[Step]:
    """Those that can't happen any more: everything they needed came to nothing."""
    by_n = {s.n: s for s in steps}
    for s in sorted(steps, key=lambda s: s.n):
        needs = [by_n[a].status for a in s.after if a in by_n]
        if s.status == "waiting" and needs and all(x in ("failed", "skipped") for x in needs):
            by_n[s.n] = replace(s, status="skipped")
    return [by_n[s.n] for s in steps]


def ready(steps: Sequence[Step], now: datetime) -> list[int]:
    """What can happen now. A step waits until what it needs is over, not until it went well."""
    by_n = {s.n: s for s in steps}
    return [
        s.n
        for s in sorted(steps, key=lambda s: s.n)
        if s.status == "waiting"
        and all(by_n[a].status in OVER for a in s.after if a in by_n)
        and (s.not_before is None or s.not_before <= now)
    ]


def resumes(steps: Sequence[Step]) -> datetime | None:
    """When the next one that was put off may be tried again."""
    later = [s.not_before for s in steps if s.status == "waiting" and s.not_before]
    return min(later) if later else None


def over(steps: Sequence[Step]) -> bool:
    return all(s.status in OVER for s in steps)


def outcome(steps: Sequence[Step], complete: bool) -> Literal["done", "partly", "failed"]:
    """She may call it less than it was, never more: a step that failed can't be talked away."""
    went = [s.status == "done" for s in steps]
    if not any(went):
        return "failed"
    return "done" if all(went) and complete else "partly"
