"""Claims due jobs and runs them. Woken by pg_cron only when something is due."""

from __future__ import annotations

import logging
import time
from datetime import datetime, timedelta

from ..db import system, user_tx
from ..services import clock
from . import schedule
from .handlers import HANDLERS, Job, Retry, give_up

log = logging.getLogger("alita")
BATCH = 5
STOP_AFTER = 45.0
BACKOFF = (1, 5, 25, 120)


def claim(limit: int, now: datetime) -> list[Job]:
    with system() as conn:
        rows = conn.execute("select * from claim_jobs(%s, %s)", (limit, now)).fetchall()
    fields = Job.__slots__
    return [Job(**{k: r[k] for k in fields}) for r in sorted(rows, key=lambda r: r["run_at"])]


def _finish(job: Job) -> None:
    with system() as conn:
        conn.execute(
            "update jobs set status = 'done', last_error = null where id = %s and attempts = %s",
            (job.id, job.attempts),
        )


def _fail(job: Job, error: str, now: datetime) -> None:
    wait = BACKOFF[min(job.attempts, len(BACKOFF)) - 1]
    with system() as conn:
        conn.execute(
            """update jobs set status = %s, run_at = %s, last_error = %s
               where id = %s and attempts = %s""",
            (
                "dead" if job.last_try else "queued",
                now + timedelta(minutes=wait),
                error[:200],
                job.id,
                job.attempts,
            ),
        )


def run_one(job: Job, now: datetime) -> bool:
    handler = HANDLERS.get(job.type)
    try:
        if job.payload.get("recurring"):
            # First of all, so a crash below can't end the chain.
            with user_tx(job.user_id) as tx:
                schedule.chain(tx, job.type, now)
        if handler is None:
            raise Retry("unknown job type")
        handler(job, now)
    except Exception as exc:
        # The type is enough to debug with. The text could quote the user's own words.
        name = str(exc) if isinstance(exc, Retry) else type(exc).__name__
        log.warning(
            "job failed: id=%s type=%s try=%s error=%s", job.id, job.type, job.attempts, name
        )
        _fail(job, name, now)
        if job.last_try:
            give_up(job)
        return False
    _finish(job)
    return True


def run_due(limit: int = 1000) -> dict[str, int]:
    started = time.monotonic()
    done = failed = 0
    while done + failed < limit and time.monotonic() - started < STOP_AFTER:
        jobs = claim(BATCH, clock.now())
        if not jobs:
            break
        for job in jobs:
            if run_one(job, clock.now()):
                done += 1
            else:
                failed += 1
    return {"done": done, "failed": failed}


def repair() -> int:
    """Daily: every user with a finished profile has a full set of recurring jobs."""
    with system() as conn:
        users = conn.execute(
            "select user_id from profiles where onboarded_at is not null order by created_at"
        ).fetchall()
    for u in users:
        with user_tx(u["user_id"]) as tx:
            schedule.ensure(tx, clock.now())
    return len(users)
