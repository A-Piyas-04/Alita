"""How long things take, and what the user's own history says about their estimates."""

from __future__ import annotations

import re
from collections.abc import Sequence
from statistics import median

from .types import Prefs, Task

CREATIVE = re.compile(
    r"\b(write|build|prepare|implement|study|develop|design|draft|create|finish|integrat\w*"
    r"|refactor|research|report|presentation|slides)\b",
    re.IGNORECASE,
)
MIN_SAMPLES = 5
MAX_SAMPLES = 20


def default_estimate(title: str) -> int:
    return 60 if CREATIVE.search(title) else 30


def goes_on(task: Task) -> bool:
    """A pace and no total: a little every day, until they say it's enough."""
    return bool(task.daily_minutes and not task.estimate_minutes)


def estimate(task: Task) -> int:
    return task.estimate_minutes or default_estimate(task.title)


def adjusted(task: Task, prefs: Prefs) -> int:
    return round(estimate(task) * prefs.estimate_multiplier)


def remaining(task: Task, prefs: Prefs) -> int:
    """Minutes of work still ahead. A task that isn't done always needs at least a little."""
    if task.daily_minutes and goes_on(task):
        return 7 * task.daily_minutes  # there is always another week of it
    return max(adjusted(task, prefs) - task.done_minutes, min(15, adjusted(task, prefs)))


def sitting(task: Task, prefs: Prefs) -> int:
    """What it needs on one day."""
    left = remaining(task, prefs)
    return min(left, task.daily_minutes) if task.daily_minutes else left


def learn_multiplier(samples: Sequence[tuple[int, int]]) -> tuple[float, int]:
    """(estimate, actual) pairs, newest first -> (multiplier, sample size)."""
    usable = [(e, a) for e, a in samples if e > 0 and a > 0][:MAX_SAMPLES]
    if len(usable) < MIN_SAMPLES:
        return 1.0, len(usable)
    ratio = median(a / e for e, a in usable)
    return round(min(2.0, max(1.0, ratio)), 2), len(usable)
