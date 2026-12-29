"""Fits open work into real free time, changing as little as possible.

`plan` writes nothing. It returns what should stay, move, appear or go, and what doesn't fit.
"""

from __future__ import annotations

import heapq
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import UTC, date, datetime, time, timedelta

from .availability import (
    PERSONAL,
    Capacity,
    days_between,
    fixed_blocks,
    free,
    share,
    subtract,
    total,
    windows,
)
from .conflicts import Conflict, find_conflicts
from .dates import END_OF_DAY, at, minutes_text, to_local, user_day, when_text
from .effort import adjusted, estimate, goes_on, remaining
from .priority import Priority, rank
from .types import Block, Interval, Lane, PartOfDay, Scope, Task, World

MIN_CHUNK = 25
DEEP_WORK, DEEP_CHUNK = 120, 45  # work this long needs at least this much at a time
MAX_CHUNK = 120
MAX_PER_DAY = 240
GAP = timedelta(minutes=10)
FREEZE = timedelta(minutes=60)
GRID = 5
PARTS = {
    "morning": (time(5), time(12)),
    "afternoon": (time(12), time(17)),
    "evening": (time(17), time(23, 59)),
}


@dataclass(frozen=True, slots=True)
class Placement:
    task_id: str
    title: str
    starts_at: datetime
    ends_at: datetime
    kind: str = "work"

    @property
    def interval(self) -> Interval:
        return Interval(self.starts_at, self.ends_at)


@dataclass(frozen=True, slots=True)
class Move:
    block_id: str
    task_id: str
    title: str
    from_start: datetime
    from_end: datetime
    to_start: datetime
    to_end: datetime


@dataclass(frozen=True, slots=True)
class Unplaced:
    task_id: str
    title: str
    needed: int
    available: int
    reason: str
    options: tuple[dict[str, str], ...] = ()


@dataclass(frozen=True, slots=True)
class PlanProposal:
    scope: Scope
    keep: tuple[str, ...] = ()
    add: tuple[Placement, ...] = ()
    move: tuple[Move, ...] = ()
    remove: tuple[Block, ...] = ()
    unplaced: tuple[Unplaced, ...] = ()
    conflicts: tuple[Conflict, ...] = ()
    reasons: tuple[str, ...] = ()

    @property
    def changes(self) -> bool:
        return bool(self.add or self.move or self.remove)


@dataclass
class _Board:
    """The calendar while we fill it in."""

    world: World
    now: datetime
    days: list[date]
    movable: dict[str, Block]
    until: datetime
    placed: list[Placement] = field(default_factory=list)
    base: dict[tuple[date, Lane], list[Interval]] = field(default_factory=dict)
    usable: dict[tuple[date, Lane], list[Interval]] = field(default_factory=dict)
    fixed: list[Block] = field(default_factory=list)

    def open_slots(self, day: date, lane: Lane) -> list[Interval]:
        key = (day, lane)
        if key not in self.base:
            start = _ceil(self.now)
            self.base[key] = free(day, self.world, start, self.fixed, lane)
        return self.base[key]

    def taken(self) -> list[Interval]:
        return [b.interval for b in self.movable.values()] + [p.interval for p in self.placed]

    def budget_left(self, day: date, lane: Lane) -> int:
        """Planned work may fill 80% of free time. Frozen work counts as planned, not as busy."""
        key = (day, lane)
        if key not in self.usable:
            self.usable[key] = free(
                day, self.world, _ceil(self.now), fixed_blocks(self.fixed), lane
            )
        slots = self.usable[key]
        if not slots:
            return 0
        lo, hi = slots[0].start, slots[-1].end
        mine = windows(day, self.world.prefs, lane)
        frozen = [b.interval for b in self.fixed if b.task_id and not b.locked]
        most = self.world.prefs.rules.most_a_day
        used = sum(
            iv.minutes
            for iv in [*frozen, *self.taken()]
            if lo <= iv.start < hi and any(w.start <= iv.start < w.end for w in mine)
        )
        left = int(total(slots) * share(self.world.prefs, lane)) - used
        return left if most is None or lane.personal else min(left, most - self.worked(day))

    def worked(self, day: date) -> int:
        """All planned work on `day`, whichever job it is for."""
        spans = [b.interval for b in [*self.fixed, *self.movable.values()] if b.task_id]
        spans += [p.interval for p in self.placed]
        return sum(iv.minutes for iv in spans if user_day(iv.start, self.world.prefs) == day)

    def minutes_on(self, task_id: str, day: date) -> int:
        tz = self.world.prefs.tz
        blocks = [b for b in self.fixed if b.task_id == task_id]
        blocks += [b for b in self.movable.values() if b.task_id == task_id]
        spans = [b.interval for b in blocks] + [
            p.interval for p in self.placed if p.task_id == task_id
        ]
        return sum(iv.minutes for iv in spans if to_local(iv.start, tz).date() == day)

    def due_within(self, task: Task) -> bool:
        latest = _latest(task, self.now)
        return latest is not None and latest < self.until

    def room_for(self, task: Task, day: date, hurry: bool) -> int:
        """How much more of `task` fits `day`. Its own pace counts, until a deadline is close."""
        paced = task.daily_minutes and not (hurry and self.due_within(task))
        most = task.daily_minutes if paced and task.daily_minutes else MAX_PER_DAY
        done = task.done_today if day == user_day(self.now, self.world.prefs) else 0
        return most - done - self.minutes_on(task.id, day)

    def ends_for(self, task_id: str) -> list[datetime]:
        ends = [b.ends_at for b in self.fixed if b.task_id == task_id]
        ends += [b.ends_at for b in self.movable.values() if b.task_id == task_id]
        return ends + [p.ends_at for p in self.placed if p.task_id == task_id]

    def spans(self, task_id: str) -> list[Interval]:
        spans = [b.interval for b in self.fixed if b.task_id == task_id]
        spans += [b.interval for b in self.movable.values() if b.task_id == task_id]
        return spans + [p.interval for p in self.placed if p.task_id == task_id]

    def scheduled(self, task_id: str) -> int:
        return sum(iv.minutes for iv in self.spans(task_id))

    def has_at(self, task_id: str, part: PartOfDay) -> bool:
        prefs = self.world.prefs
        return any(
            _cut([iv], self.world, user_day(iv.start, prefs), part, only=True)
            for iv in self.spans(task_id)
        )


def _ceil(moment: datetime) -> datetime:
    moment = moment.astimezone(UTC)
    base = moment.replace(second=0, microsecond=0)
    if base < moment:
        base += timedelta(minutes=1)
    extra = -base.minute % GRID
    return base + timedelta(minutes=extra)


def scope_days(scope: Scope, now: datetime, world: World) -> list[date]:
    today = user_day(now, world.prefs)
    span = {"today": 0, "tomorrow": 1, "week": 6}[scope]
    return days_between(today, today + timedelta(days=span))


def _latest(task: Task, now: datetime) -> datetime | None:
    """No block may end after this. An overdue date can't be met, so it no longer limits."""
    if task.due_at is None or task.due_at <= now:
        return None
    return task.due_at


def order(tasks: Sequence[Task], ranks: dict[str, Priority]) -> list[Task]:
    """Dependencies first, then hard deadlines at risk, then by score. Fully deterministic.

    What something important is waiting for is just as important, so it goes in with it.
    """
    by_id = {t.id: t for t in tasks}
    waits = {t.id: {d for d in t.depends_on if d in by_id} for t in tasks}
    unlocks: dict[str, list[str]] = {}
    for tid, deps in waits.items():
        for d in deps:
            unlocks.setdefault(d, []).append(tid)

    def own(tid: str) -> tuple[bool, float, float]:
        t, r = by_id[tid], ranks[tid]
        return (not r.at_risk, -r.score, t.due_at.timestamp() if t.due_at else float("inf"))

    pull = {tid: own(tid) for tid in by_id}
    for tid in by_id:
        for before in _ancestors(by_id, tid):
            pull[before] = min(pull[before], own(tid))

    def key(tid: str) -> tuple[tuple[bool, float, float], str]:
        return (pull[tid], tid)

    ready = [key(t) for t, deps in waits.items() if not deps]
    heapq.heapify(ready)
    out: list[Task] = []
    while ready:
        tid = heapq.heappop(ready)[-1]
        out.append(by_id[tid])
        for nxt in unlocks.get(tid, []):
            waits[nxt].discard(tid)
            if not waits[nxt]:
                heapq.heappush(ready, key(nxt))
    return out


def _chunk(left: int, room: int, least: int = MIN_CHUNK, most: int = MAX_CHUNK) -> int:
    """How much of `left` minutes to put into `room` without leaving a useless crumb."""
    if left <= room and left <= most:
        return left
    size = min(left, room, most)
    if 0 < left - size < least:
        size = left - least
    size -= size % GRID
    return size if size >= least else 0


def _cut(
    slots: Iterable[Interval], world: World, day: date, part: PartOfDay | None, only: bool = False
) -> list[Interval]:
    """Split a day's slots so the preferred part of the day comes first, or is all there is."""
    if part is None:
        return list(slots)
    lo, hi = (at(day, c, world.prefs.tz) for c in PARTS[part])
    liked: list[Interval] = []
    rest: list[Interval] = []
    for s in slots:
        for piece in (
            Interval(s.start, min(s.end, lo)),
            Interval(max(s.start, lo), min(s.end, hi)),
            Interval(max(s.start, hi), s.end),
        ):
            if piece.end > piece.start:
                (liked if piece.start >= lo and piece.end <= hi else rest).append(piece)
    return liked if only else liked + rest


def _place(
    board: _Board,
    task: Task,
    minutes: int,
    earliest: datetime,
    latest: datetime | None,
    use_reserve: bool,
    part: PartOfDay | None = None,
    only: bool = False,
) -> list[Placement]:
    """Put up to `minutes` of `task` on the board, earliest first. Returns what was placed.

    Only pressing work uses the reserve, and only that may leave its own hours. `part` of the day
    comes first, or is `only` where it may go.
    """
    lane = task.lane(stretch=use_reserve)
    deep = remaining(task, board.world.prefs) >= DEEP_WORK and not use_reserve
    pace = task.daily_minutes
    least = min(MIN_CHUNK, pace) if pace else DEEP_CHUNK if deep else MIN_CHUNK
    rules = board.world.prefs.rules
    most = rules.longest or MAX_CHUNK
    least = min(least, most)
    gap = timedelta(minutes=rules.gap) if rules.gap else GAP
    done: list[Placement] = []
    left = minutes
    for day in board.days:
        if left <= 0:
            break
        room_today = board.room_for(task, day, use_reserve)
        if not use_reserve:
            room_today = min(room_today, board.budget_left(day, lane))
        while left > 0 and room_today >= min(least, left):
            work = board.taken() + [b.interval for b in board.fixed if b.task_id]
            busy = [Interval(iv.start - gap, iv.end + gap) for iv in work]
            slots = subtract(board.open_slots(day, lane), busy)
            slots = _cut(slots, board.world, day, part, only)
            spot = None
            for s in slots:
                start = _ceil(max(s.start, earliest))
                end = min(s.end, latest) if latest else s.end
                room = min(int((end - start).total_seconds() // 60), room_today)
                size = _chunk(left, room, least, most)
                if size > 0:
                    spot = Placement(
                        task.id,
                        task.title,
                        start,
                        start + timedelta(minutes=size),
                        "personal" if task.personal else "work",
                    )
                    break
            if spot is None:
                break
            board.placed.append(spot)
            done.append(spot)
            left -= spot.interval.minutes
            room_today -= spot.interval.minutes
    return done


def _still_works(board: _Board, block: Block, task: Task, earliest: datetime) -> bool:
    if block.starts_at < earliest:
        return False
    latest = _latest(task, board.now)
    if latest is not None and task.due_kind == "hard" and block.ends_at > latest:
        return False
    if any(block.interval.overlaps(iv) for iv in board.taken()):
        return False
    day = user_day(block.starts_at, board.world.prefs)
    if task.daily_minutes and block.interval.minutes > board.room_for(task, day, hurry=True):
        return False
    if task.part and not board.due_within(task):
        mine = _cut([block.interval], board.world, day, task.part, only=True)
        if mine != [block.interval]:
            return False
    lanes = [task.lane(), task.lane(stretch=True)]
    if not board.world.prefs.frames:
        # Work that landed in the evening is fine; work inside an event or sleep isn't.
        lanes += [PERSONAL, Lane()]
    for lane in dict.fromkeys(lanes):
        if any(s.contains(block.interval) for s in board.open_slots(day, lane)):
            return True
    return False


def plan(
    world: World,
    now: datetime,
    scope: Scope = "week",
    *,
    ranks: dict[str, Priority] | None = None,
    urgent: str | None = None,
) -> PlanProposal:
    """`urgent` names one task that goes first and may push aside flexible, unpromised work."""
    ranks = ranks or rank(world, now, Capacity(world, now))
    days = scope_days(scope, now, world)
    window_end = at(
        days[-1] + timedelta(days=1), min(world.prefs.sleep_end, time(4)), world.prefs.tz
    )
    open_tasks = {t.id: t for t in world.tasks if t.is_open}

    planned = [b for b in world.blocks if b.status == "planned" and b.ends_at > now]
    untouchable = {b.id for b in fixed_blocks(planned)}
    frozen: list[Block] = []
    candidates: list[Block] = []
    dropped: list[Block] = []
    for b in sorted(planned, key=lambda b: (b.starts_at, b.id)):
        if b.id in untouchable or b.starts_at < now + FREEZE or b.starts_at >= window_end:
            frozen.append(b)
        elif b.task_id not in open_tasks:
            dropped.append(b)
        else:
            candidates.append(b)

    board = _Board(world, now, days, movable={}, until=window_end, fixed=frozen)
    queue = order(list(open_tasks.values()), ranks)
    if urgent in open_tasks:
        needs = _ancestors(open_tasks, urgent)
        queue.sort(key=lambda t: t.id not in needs)

    def ready_at(task: Task) -> datetime | None:
        """When its dependencies are finished, or None while one of them has no full slot."""
        earliest = max(now, task.not_before or now)
        for d in task.depends_on:
            dep = open_tasks.get(d)
            if dep is None:
                continue
            if board.scheduled(d) < remaining(dep, world.prefs):
                return None
            earliest = max([earliest, *board.ends_for(d)])
        return earliest

    position = {t.id: i for i, t in enumerate(queue)}

    # Pass 1: whatever still works stays exactly where it is.
    by_task: dict[str, list[Block]] = {}
    for b in candidates:
        by_task.setdefault(str(b.task_id), []).append(b)
    broken: dict[str, list[Block]] = {}
    for task in queue:
        for b in by_task.get(task.id, []):
            earliest = ready_at(task)
            enough = board.scheduled(task.id) >= remaining(task, world.prefs)
            if earliest is not None and not enough and _still_works(board, b, task, earliest):
                board.movable[b.id] = b
            else:
                broken.setdefault(task.id, []).append(b)

    # Pass 2: place the rest, letting work with a real deadline push aside work without one.
    unplaced: dict[str, Unplaced] = {}
    pending = list(queue)
    revisits = 0
    while pending:
        task = pending.pop(0)
        needed = remaining(task, world.prefs)
        left = needed - board.scheduled(task.id)
        if left <= 0:
            unplaced.pop(task.id, None)
            continue
        earliest = ready_at(task)
        if earliest is None:
            blocker = next(
                open_tasks[d].title
                for d in task.depends_on
                if d in open_tasks and board.scheduled(d) < remaining(open_tasks[d], world.prefs)
            )
            unplaced[task.id] = Unplaced(
                task.id, task.title, left, 0, f'"{blocker}" has to be finished first'
            )
            continue
        latest = _latest(task, now)
        relaxed = not ranks[task.id].at_risk and task.id != urgent
        close = board.due_within(task)
        wish = task.part if relaxed or not close else None  # theirs, for this very task
        likes = world.prefs.part_for(task.lane().role) if relaxed else None  # suits the job
        left -= _sum(
            _place(board, task, left, earliest, latest, False, wish or likes, wish is not None)
        )
        # One at another time, about to start, doesn't mean that their time has room.
        never = scope == "week" and not (wish and board.has_at(task.id, wish))
        if left > 0 and wish and (close or never):
            # If no morning has room for it, another time beats no time.
            left -= _sum(_place(board, task, left, earliest, latest, False))
        # What is due next month has other days. It doesn't need this week's evenings.
        pressing = not goes_on(task) and (
            task.id == urgent
            or (
                _matters(world, task) and (close or (latest is not None and ranks[task.id].at_risk))
            )
        )
        if left > 0 and pressing:
            left -= _sum(_place(board, task, left, earliest, latest, True))
        if left > 0 and latest is not None and task.due_kind == "soft":
            left -= _sum(
                _place(board, task, left, max(earliest, latest), None, False, wish or likes)
            )
        if left > 0 and pressing and revisits < 200:
            pushed = _displace(board, task, left, earliest, latest, open_tasks, position)
            if pushed is not None:
                gone, gained = pushed
                left -= gained
                for b in gone:
                    broken.setdefault(str(b.task_id), []).append(b)
                    other = open_tasks[str(b.task_id)]
                    if other not in pending:
                        pending.append(other)
                        revisits += 1
        if left > 0 and not goes_on(task):
            unplaced[task.id] = _explain_unplaced(board, task, left, needed, latest)
        else:
            unplaced.pop(task.id, None)

    return _result(world, now, scope, board, broken, dropped, unplaced, queue, window_end, ranks)


def _sum(placements: Iterable[Placement]) -> int:
    return sum(p.interval.minutes for p in placements)


def _ancestors(tasks: dict[str, Task], task_id: str) -> set[str]:
    out, stack = set(), [task_id]
    while stack:
        tid = stack.pop()
        if tid in out or tid not in tasks:
            continue
        out.add(tid)
        stack.extend(tasks[tid].depends_on)
    return out


def _matters(world: World, task: Task) -> bool:
    return task.due_kind == "hard" or world.promise_for(task.id) is not None


def _displaceable(world: World, block: Block, tasks: dict[str, Task]) -> bool:
    task = tasks[str(block.task_id)]
    return task.due_kind != "hard" and world.promise_for(task.id) is None


def _displace(
    board: _Board,
    task: Task,
    left: int,
    earliest: datetime,
    latest: datetime | None,
    tasks: dict[str, Task],
    position: dict[str, int],
) -> tuple[list[Block], int] | None:
    """Free the fewest less important blocks that let more of `task` fit, or return None."""
    victims = [
        b
        for b in board.movable.values()
        if b.task_id != task.id
        and _displaceable(board.world, b, tasks)
        and position[str(b.task_id)] > position[task.id]
        and b.ends_at > earliest
        and (latest is None or b.starts_at < latest)
        and not _feeds(tasks, str(b.task_id), task.id)
    ]
    victims.sort(key=lambda b: (-position[str(b.task_id)], b.starts_at, b.id))
    own = [p for p in board.placed if p.task_id == task.id]
    others = [p for p in board.placed if p.task_id != task.id]
    want = left + _sum(own)
    best: tuple[int, list[Block], list[Placement]] | None = None
    # Take them away one at a time and start over each time, so the gaps they leave can join up.
    for count in range(1, len(victims) + 1):
        out = victims[:count]
        for v in out:
            board.movable.pop(v.id, None)
        board.placed = list(others)
        got = _place(board, task, want, earliest, latest, True)
        if _sum(got) > (best[0] if best else _sum(own)):
            best = (_sum(got), out, got)
        if _sum(got) >= want:
            break
    board.movable.update({v.id: v for v in victims})
    if best is None:
        board.placed = others + own
        return None
    size, out, got = best
    board.placed = others + got
    pushed = [v for v in out if any(v.interval.overlaps(p.interval) for p in got)]
    for v in pushed:
        del board.movable[v.id]
    return pushed, size - _sum(own)


def _feeds(tasks: dict[str, Task], maybe_dep: str, task_id: str) -> bool:
    return maybe_dep in _ancestors(tasks, task_id)


def _explain_unplaced(
    board: _Board, task: Task, left: int, needed: int, latest: datetime | None
) -> Unplaced:
    prefs = board.world.prefs
    available = needed - left
    if latest is not None and latest <= at(board.days[-1], time(23, 59), prefs.tz):
        when = when_text(latest, board.now, prefs)
        whole_day = to_local(latest, prefs.tz).time() == END_OF_DAY
        limit = f"by the end of {when}" if whole_day else f"before {when}"
        reason = (
            f"It needs {minutes_text(needed)}, and only {minutes_text(available)} fits {limit}."
        )
    else:
        reason = f"There's no room for {minutes_text(left)} of it in this stretch."
    options: list[dict[str, str]] = []
    if available >= MIN_CHUNK:
        options.append({"kind": "shorten", "label": f"Do a {minutes_text(available)} version"})
    rival = next(
        (
            b
            for b in sorted(board.movable.values(), key=lambda b: b.starts_at)
            if b.task_id != task.id and (latest is None or b.starts_at < latest)
        ),
        None,
    )
    if rival is not None:
        options.append({"kind": "move_other", "label": f'Move "{rival.title}"'})
    promise = board.world.promise_for(task.id)
    if promise is not None:
        who = promise.who or "them"
        options.append({"kind": "renegotiate", "label": f"Ask {who} for a new date"})
    if promise is None and task.consequence_level <= 1:
        options.append({"kind": "drop", "label": "Drop it"})
    return Unplaced(task.id, task.title, needed, available, reason, tuple(options))


def _result(
    world: World,
    now: datetime,
    scope: Scope,
    board: _Board,
    broken: dict[str, list[Block]],
    dropped: list[Block],
    unplaced: dict[str, Unplaced],
    queue: list[Task],
    window_end: datetime,
    ranks: dict[str, Priority],
) -> PlanProposal:
    add: list[Placement] = []
    moves: list[Move] = []
    removed = list(dropped)
    kept = [b.id for b in board.fixed] + list(board.movable)
    new_by_task: dict[str, list[Placement]] = {}
    for p in sorted(board.placed, key=lambda p: p.starts_at):
        new_by_task.setdefault(p.task_id, []).append(p)
    for tid in sorted(set(new_by_task) | set(broken)):
        fresh = new_by_task.get(tid, [])
        old = sorted(broken.get(tid, []), key=lambda b: (b.starts_at, b.id))
        for b in list(old):
            same = next((p for p in fresh if p.interval == b.interval), None)
            if same is not None:
                kept.append(b.id)
                fresh.remove(same)
                old.remove(b)
        for b, p in zip(old, fresh, strict=False):
            moves.append(Move(b.id, tid, p.title, b.starts_at, b.ends_at, p.starts_at, p.ends_at))
        add += fresh[len(old) :]
        removed += old[len(fresh) :]

    # A task without a deadline that finds no room today simply waits. That's not a problem.
    def worth_raising(u: Unplaced) -> bool:
        task = next(t for t in queue if t.id == u.task_id)
        latest = _latest(task, now)
        if latest is not None:
            return latest < window_end
        return scope == "week" and (task.due_at is not None or ranks[task.id].parts["promise"] > 0)

    position = {t.id: i for i, t in enumerate(queue)}
    raised = sorted(
        (u for u in unplaced.values() if worth_raising(u)), key=lambda u: position[u.task_id]
    )
    reasons = [
        f'"{m.title}" moves from {when_text(m.from_start, now, world.prefs)} '
        f"to {when_text(m.to_start, now, world.prefs)}."
        for m in moves
    ]
    return PlanProposal(
        scope=scope,
        keep=tuple(sorted(kept)),
        add=tuple(sorted(add, key=lambda p: (p.starts_at, p.task_id))),
        move=tuple(sorted(moves, key=lambda m: (m.to_start, m.block_id))),
        remove=tuple(sorted(removed, key=lambda b: (b.starts_at, b.id))),
        unplaced=tuple(raised),
        conflicts=tuple(
            c for c in find_conflicts(world.events, world.blocks, now) if c.starts_at < window_end
        ),
        reasons=tuple(reasons),
    )


def apply(world: World, proposal: PlanProposal) -> World:
    """The world as it would look after the proposal. Used by tests and previews."""
    gone = {b.id for b in proposal.remove}
    moved = {m.block_id: m for m in proposal.move}
    blocks = []
    for b in world.blocks:
        if b.id in gone:
            continue
        if b.id in moved:
            m = moved[b.id]
            b = replace(b, starts_at=m.to_start, ends_at=m.to_end)
        blocks.append(b)
    for i, p in enumerate(proposal.add):
        blocks.append(
            Block(f"new-{p.task_id}-{i}", p.title, p.starts_at, p.ends_at, p.task_id, kind=p.kind)
        )
    return replace(world, blocks=tuple(blocks))


__all__ = ["Move", "Placement", "PlanProposal", "Unplaced", "adjusted", "apply", "estimate", "plan"]
