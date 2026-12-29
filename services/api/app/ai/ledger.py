"""Counts every request against the free quota, across all function instances."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, time, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from ..config import get_settings
from ..db import system
from ..services import clock

PACIFIC = ZoneInfo("America/Los_Angeles")
BACKGROUND_SHARE = 0.2
Bucket = Literal["interactive", "background"]


@dataclass(frozen=True, slots=True)
class Gate:
    allowed: bool
    reason: Literal["ok", "daily", "minute", "reserved"] = "ok"
    wait_seconds: float = 0


def resets_at(now: datetime) -> datetime:
    """Daily quotas start again at midnight Pacific."""
    tomorrow = now.astimezone(PACIFIC).date() + timedelta(days=1)
    return datetime.combine(tomorrow, time(0), PACIFIC).astimezone(now.tzinfo)


def configured_limit(model: str) -> int:
    s = get_settings()
    return {
        s.gemini_model_main: s.llm_daily_main,
        s.gemini_model_backup: s.llm_daily_backup,
        s.gemini_model_smart: s.llm_daily_smart,
        s.gemini_model_live: s.llm_daily_live,
        s.gemini_model_live_backup: s.llm_daily_live,
    }.get(model, 1000)


def reserve(model: str, bucket: Bucket) -> Gate:
    """Take one request from the quota, or say why not. Counted before the call, on purpose."""
    now = clock.now()
    day = now.astimezone(PACIFIC).date()
    per_minute = get_settings().llm_per_minute
    with system() as conn:
        conn.execute(
            "insert into llm_limits (model) values (%s) on conflict (model) do nothing", (model,)
        )
        row = conn.execute(
            "select * from llm_limits where model = %s for update", (model,)
        ).fetchone()
        assert row is not None
        if row["exhausted_until"] and row["exhausted_until"] > now:
            return Gate(False, "daily")
        limit = min(configured_limit(model), row["daily_limit"] or 10**9)
        used = conn.execute(
            """select coalesce(sum(requests), 0)::int as total,
                 coalesce(sum(requests) filter (where bucket = 'background'), 0)::int as background
               from llm_usage where day_pacific = %s and model = %s""",
            (day, model),
        ).fetchone()
        assert used is not None
        if used["total"] >= limit:
            return Gate(False, "daily")
        if bucket == "background" and used["background"] >= max(1, int(limit * BACKGROUND_SHARE)):
            return Gate(False, "reserved")
        start = row["minute_start"]
        fresh = start is None or now - start >= timedelta(seconds=60)
        if not fresh and row["minute_count"] >= per_minute:
            return Gate(False, "minute", 60 - (now - start).total_seconds())
        conn.execute(
            """update llm_limits set minute_start = %s, minute_count = %s where model = %s""",
            (now if fresh else start, 1 if fresh else row["minute_count"] + 1, model),
        )
        conn.execute(
            """insert into llm_usage (day_pacific, model, bucket, requests)
               values (%s, %s, %s, 1) on conflict (day_pacific, model, bucket)
               do update set requests = llm_usage.requests + 1""",
            (day, model, bucket),
        )
    return Gate(True)


def add_tokens(model: str, bucket: Bucket, tokens_in: int, tokens_out: int) -> None:
    day = clock.now().astimezone(PACIFIC).date()
    with system() as conn:
        conn.execute(
            """update llm_usage set input_tokens = input_tokens + %s,
                 output_tokens = output_tokens + %s
               where day_pacific = %s and model = %s and bucket = %s""",
            (tokens_in, tokens_out, day, model, bucket),
        )


def quota_hit(model: str, bucket: Bucket, daily: bool, quota_value: int | None) -> None:
    """A 429. A daily one closes the model until the reset, and teaches us the real limit."""
    now = clock.now()
    day = now.astimezone(PACIFIC).date()
    with system() as conn:
        conn.execute(
            """update llm_usage set quota_hits = quota_hits + 1
               where day_pacific = %s and model = %s and bucket = %s""",
            (day, model, bucket),
        )
        if daily:
            lower = quota_value if quota_value and quota_value < configured_limit(model) else None
            conn.execute(
                """update llm_limits set exhausted_until = %s,
                     daily_limit = coalesce(%s, daily_limit) where model = %s""",
                (resets_at(now), lower, model),
            )


@dataclass(frozen=True, slots=True)
class Usage:
    model: str
    used: int
    limit: int
    available: bool


def usage(model: str) -> Usage:
    now = clock.now()
    with system() as conn:
        row = conn.execute(
            """select l.daily_limit, l.exhausted_until, coalesce((
                 select sum(requests) from llm_usage
                 where model = %(m)s and day_pacific = %(d)s), 0)::int as used
               from (select 1) one left join llm_limits l on l.model = %(m)s""",
            {"m": model, "d": now.astimezone(PACIFIC).date()},
        ).fetchone()
    assert row is not None
    limit = min(configured_limit(model), row["daily_limit"] or 10**9)
    closed = row["exhausted_until"] is not None and row["exhausted_until"] > now
    return Usage(model, row["used"], limit, not closed and row["used"] < limit)
