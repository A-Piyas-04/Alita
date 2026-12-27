"""Task dependencies must never form a circle."""

from __future__ import annotations

from collections.abc import Iterable, Mapping


def creates_cycle(edges: Mapping[str, Iterable[str]], task: str, new_deps: Iterable[str]) -> bool:
    """`edges` maps a task to what it depends on. Would giving `task` these deps close a loop?"""
    stack, seen = list(new_deps), set()
    while stack:
        node = stack.pop()
        if node == task:
            return True
        if node in seen:
            continue
        seen.add(node)
        stack.extend(edges.get(node, ()))
    return False
