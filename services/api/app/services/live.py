"""A turn as a stream: each step when it starts, then the answer.

The turn runs in its own thread, so it is finished and saved even if nobody is listening any more.
"""

from __future__ import annotations

import logging
from collections.abc import Callable, Iterator
from contextvars import copy_context
from queue import Empty, SimpleQueue
from threading import Thread

from ..errors import ApiError
from ..models import ChatEvent, ChatOut, Trouble
from . import progress

log = logging.getLogger("alita")
BEAT = 10.0  # seconds of silence before a sign of life, so nothing in between hangs up


def events(turn: Callable[[], ChatOut]) -> Iterator[str]:
    line: SimpleQueue[ChatEvent] = SimpleQueue()

    def work() -> None:
        try:
            with progress.heard_by(lambda step: line.put(ChatEvent(step=step))):
                line.put(ChatEvent(done=turn()))
        except ApiError as exc:
            line.put(ChatEvent(error=Trouble(code=exc.code, message=exc.message)))
        except Exception:
            log.exception("a streamed turn failed")
            line.put(ChatEvent(error=Trouble(code="internal", message=WRONG)))

    Thread(target=copy_context().run, args=(work,), daemon=True).start()
    while True:
        try:
            event = line.get(timeout=BEAT)
        except Empty:
            yield ": still here\n\n"
            continue
        yield f"data: {event.model_dump_json()}\n\n"
        if event.step is None:
            return


WRONG = "Something went wrong on my side. Your message is saved."
