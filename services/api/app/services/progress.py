"""What she is doing right now, for whoever is watching. Said only when it really starts."""

from __future__ import annotations

from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar

from ..models import ChatStep

Listener = Callable[[ChatStep], None]
_listener: ContextVar[Listener | None] = ContextVar("listener", default=None)


@contextmanager
def heard_by(listener: Listener) -> Iterator[None]:
    token = _listener.set(listener)
    try:
        yield
    finally:
        _listener.reset(token)


def tell(step: str, detail: str | None = None) -> None:
    listener = _listener.get()
    if listener is not None:
        listener(ChatStep(step=step, detail=detail))
