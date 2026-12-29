"""A worker that never sleeps, for a server of your own: `python -m app.jobs.serve`.

Hosted on Vercel the database calls the API when something is due, and this isn't needed. Both at
once do no harm: a job is claimed by one of them.
"""

from __future__ import annotations

import logging
import signal
from datetime import timedelta
from threading import Event

from ..log import setup
from ..services import clock
from . import worker

log = logging.getLogger("alita")
EVERY = 10.0  # seconds between looks
REPAIR_EVERY = timedelta(hours=6)
LONGEST_REST = 300.0


def run(stop: Event) -> None:
    repaired = None
    trouble = 0
    while not stop.is_set():
        try:
            now = clock.now()
            if repaired is None or now - repaired > REPAIR_EVERY:
                worker.repair()
                repaired = now
            worker.run_due()
            trouble = 0
        except Exception as exc:
            # The database may be restarting. Whatever it is, the next look comes anyway.
            trouble += 1
            log.warning("worker couldn't look: %s", type(exc).__name__)
        stop.wait(min(EVERY * 2**trouble, LONGEST_REST))


def main() -> None:
    setup()
    stop = Event()
    for name in ("SIGINT", "SIGTERM"):
        signal.signal(getattr(signal, name), lambda *_: stop.set())
    log.info("worker started")
    run(stop)


if __name__ == "__main__":
    main()
