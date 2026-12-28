"""What the user's own history says: when work really gets done, and if a job fits its hours."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta

from .availability import Capacity
from .dates import to_local
from .effort import remaining
from .types import Lane, PartOfDay, World

ENOUGH = 5  # sittings in one part of the day before it says anything
CLEARLY = 0.25
PARTS: tuple[PartOfDay, ...] = ("morning", "afternoon", "evening")


@dataclass(frozen=True, slots=True)
class Sitting:
    """Planned work the user told her about: it happened, or it didn't."""

    starts_at: datetime
    minutes: int
    done: bool
    role: str | None = None


@dataclass(frozen=True, slots=True)
class Balance:
    """One job's open work next to the time it has."""

    role: str | None
    needed: int
    due: int  # of that, what has to be done within the days looked at
    free: int

    @property
    def short(self) -> int:
        return max(0, self.due - self.free)


def part_of(moment: datetime, tz: str) -> PartOfDay:
    hour = to_local(moment, tz).hour
    if 5 <= hour < 12:
        return "morning"
    return "afternoon" if 12 <= hour < 17 else "evening"


def _rates(history: Sequence[Sitting], tz: str) -> dict[PartOfDay, tuple[int, int]]:
    out = {}
    for part in PARTS:
        some = [s for s in history if part_of(s.starts_at, tz) == part]
        if len(some) >= ENOUGH:
            out[part] = (sum(s.done for s in some), len(some))
    return out


def _best(rates: Mapping[PartOfDay, tuple[int, int]]) -> tuple[PartOfDay, PartOfDay] | None:
    """(best, worst) when one part of the day clearly beats another."""
    if len(rates) < 2:
        return None
    ranked = sorted(rates, key=lambda p: rates[p][0] / rates[p][1])
    worst, best = ranked[0], ranked[-1]
    gap = rates[best][0] / rates[best][1] - rates[worst][0] / rates[worst][1]
    return (best, worst) if gap >= CLEARLY else None


def _groups(history: Sequence[Sitting]) -> list[tuple[str | None, list[Sitting]]]:
    """One group per job, or everything together while there is only one kind of work."""
    roles = sorted({s.role for s in history if s.role})
    if len(roles) < 2:
        return [(None, list(history))]
    return [(r, [s for s in history if s.role == r]) for r in roles]


def best_parts(history: Sequence[Sitting], tz: str) -> tuple[tuple[str | None, PartOfDay], ...]:
    out: list[tuple[str | None, PartOfDay]] = []
    for role, some in _groups(history):
        found = _best(_rates(some, tz))
        if found:
            out.append((role, found[0]))
    return tuple(out)


def insights(history: Sequence[Sitting], tz: str, names: Mapping[str, str]) -> list[str]:
    out = []
    for role, some in _groups(history):
        rates = _rates(some, tz)
        found = _best(rates)
        if not found:
            continue
        (a, of_a), (b, of_b) = rates[found[0]], rates[found[1]]
        who = names.get(role or "", "Planned work")
        out.append(
            f"{who} gets done {a} times out of {of_a} in the {found[0]}, "
            f"{b} out of {of_b} in the {found[1]}."
        )
    return out


def balance(world: World, now: datetime, days: int = 7) -> list[Balance]:
    """Needed against free, per job. The most squeezed one comes first."""
    until = now + timedelta(days=days)
    capacity = Capacity(world, now, days + 1)
    out = []
    work = [t for t in world.tasks if t.is_open and not t.personal]
    for role in sorted({t.role for t in work}, key=lambda r: r or ""):
        mine = [t for t in work if t.role == role]
        due = [t for t in mine if t.due_at and t.due_at <= until]
        out.append(
            Balance(
                role,
                sum(remaining(t, world.prefs) for t in mine),
                sum(remaining(t, world.prefs) for t in due),
                capacity.until(until, Lane(role=role)),
            )
        )
    return sorted(out, key=lambda b: (-b.short, -b.due, b.role or ""))
