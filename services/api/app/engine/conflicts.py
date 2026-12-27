"""Two things in the same place in time."""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime

from .types import Block, Event


@dataclass(frozen=True, slots=True)
class Conflict:
    first_id: str
    first_title: str
    second_id: str
    second_title: str
    second_kind: str  # event or block
    starts_at: datetime
    ends_at: datetime


def find_conflicts(
    events: Iterable[Event], blocks: Iterable[Block], now: datetime
) -> list[Conflict]:
    """Overlapping events, and events that landed on time the user locked."""
    live = sorted(
        (e for e in events if not e.all_day and e.ends_at > now),
        key=lambda e: (e.starts_at, e.id),
    )
    out: list[Conflict] = []
    for i, a in enumerate(live):
        for b in live[i + 1 :]:
            if b.starts_at >= a.ends_at:
                break
            out.append(
                Conflict(
                    *(a.id, a.title, b.id, b.title, "event"),
                    starts_at=b.starts_at,
                    ends_at=min(a.ends_at, b.ends_at),
                )
            )
    for block in blocks:
        if not block.locked or block.status != "planned" or block.ends_at <= now:
            continue
        for e in live:
            if e.interval.overlaps(block.interval):
                out.append(
                    Conflict(
                        *(e.id, e.title, block.id, block.title, "block"),
                        starts_at=max(e.starts_at, block.starts_at),
                        ends_at=min(e.ends_at, block.ends_at),
                    )
                )
    return sorted(out, key=lambda c: (c.starts_at, c.first_id, c.second_id))
