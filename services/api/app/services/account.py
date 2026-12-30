"""The user's own record: profile, devices, export, and leaving for good."""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from psycopg import sql
from psycopg.types.json import Jsonb

from .. import models as m
from ..db import Row, Tx, system, user_tx
from ..engine import reminders
from ..engine.dates import next_occurrence, user_day
from ..engine.nudges import FOLLOW_UPS
from ..errors import ApiError
from ..jobs import schedule
from . import audit, connections, followup, insights, questions, reminding, world

HOURS = {
    *("timezone", "briefing_time", "evening_review_time", "weekly_review_dow"),
    *("weekly_review_time", "sleep_start", "sleep_end"),
}
LABELS = {
    "display_name": "your name",
    "timezone": "your time zone",
    "work_start": "working hours",
    "work_end": "working hours",
    "sleep_start": "sleep",
    "sleep_end": "sleep",
    "weekend_days": "your weekend",
    "quiet_start": "quiet hours",
    "quiet_end": "quiet hours",
    "briefing_time": "brief times",
    "evening_review_time": "brief times",
    "weekly_review_dow": "brief times",
    "weekly_review_time": "brief times",
    "max_daily_nudges": "the daily nudge limit",
    "proactive_paused_until": "the pause",
    "autonomy": "what I may do on my own",
    "style": "how I talk to you",
    "focus_until": "focus time",
    "notification_prefs": "which nudges you get",
    "tts_enabled": "read-aloud",
    "tts_voice": "read-aloud",
    "voice_lang": "voice language",
    "follow_up": "how closely I check in",
}
EXPORTED = (
    "profiles",
    "life_areas",
    "responsibilities",
    "rhythms",
    "questions",
    "reminders",
    "people",
    "goals",
    "projects",
    "habits",
    "habit_logs",
    "conversations",
    "messages",
    "tasks",
    "task_dependencies",
    "events",
    "time_blocks",
    "commitments",
    "memories",
    "decisions",
    "agent_settings",
    "agent_runs",
    "drafts",
    "approvals",
    "activity_log",
    "research_items",
    "insights",
    "notifications",
    "reviews",
    "devices",
    "files",
    "tool_grants",
    "actions",
    "skills",
    "workflows",
    "workflow_runs",
    "workflow_steps",
)
HORIZON = timedelta(hours=48)


def model(row: Row, email: str) -> m.Profile:
    return m.Profile(**{**row, "email": email})


def update(tx: Tx, body: m.ProfilePatch, now: datetime) -> Row:
    values: dict[str, Any] = body.model_dump(
        exclude_unset=True, exclude={"privacy_acknowledged", "onboarded"}
    )
    if values.get("weekend_days") and len(set(values["weekend_days"])) > 6:
        raise ApiError("invalid", "Leave at least one working day.")
    for nested in {"autonomy", "style"} & set(values):
        values[nested] = {**world.profile(tx)[nested], **values[nested]}
    current = world.profile(tx)
    changed = {k: v for k, v in values.items() if current[k] != v}
    if body.privacy_acknowledged and current["privacy_ack_at"] is None:
        changed["privacy_ack_at"] = now
    if body.onboarded and current["onboarded_at"] is None:
        if current["privacy_ack_at"] is None and not body.privacy_acknowledged:
            raise ApiError("conflict", "Please read the privacy note first.")
        changed["onboarded_at"] = now
    if not changed:
        return current
    _write(tx, changed)
    names = list(dict.fromkeys(LABELS[k] for k in changed if k in LABELS))
    audit.record(
        tx,
        actor="user",
        action="profile.update",
        summary=f"Changed {', '.join(names)}" if names else "Changed your settings",
    )
    if "onboarded_at" in changed or HOURS & set(changed):
        schedule.restart(tx, now)
    if "onboarded_at" in changed:
        questions.hello(tx, now)
    return world.profile(tx)


def current(tx: Tx, names: list[str]) -> dict[str, Any]:
    row = world.profile(tx)
    return {k: row[k] for k in names}


def _write(tx: Tx, values: Mapping[str, Any]) -> None:
    data = {k: Jsonb(v) if isinstance(v, dict) else v for k, v in values.items()}
    tx.run(
        sql.SQL("update profiles set {} where user_id = %(uid)s").format(
            sql.SQL(", ").join(
                sql.SQL("{} = {}").format(sql.Identifier(c), sql.Placeholder(c)) for c in data
            )
        ),
        data,
    )


# ---------------------------------------------------------------- devices
def save_device(tx: Tx, device_id: UUID, body: m.DeviceIn, now: datetime) -> Row:
    """A phone uses push or its own alarms, never both."""
    if body.push_mode == "remote" and not body.expo_push_token:
        raise ApiError("invalid", "Push needs a token.")
    token = body.expo_push_token if body.push_mode == "remote" else None
    if token:
        with tx.elevated():
            # The same phone with a different account: the token follows the phone.
            tx.run(
                "update devices set expo_push_token = null, push_mode = 'none' "
                "where expo_push_token = %(token)s and id <> %(id)s",
                {"token": token, "id": device_id},
            )
            owner = tx.one("select user_id from devices where id = %(id)s", {"id": device_id})
            if owner and owner["user_id"] != tx.user_id:
                tx.run("delete from devices where id = %(id)s", {"id": device_id})
    row = tx.one(
        """insert into devices (id, user_id, platform, expo_push_token, push_mode, last_seen_at)
           values (%(id)s, %(uid)s, %(platform)s, %(token)s, %(mode)s, %(now)s)
           on conflict (id) do update set platform = excluded.platform,
             expo_push_token = excluded.expo_push_token, push_mode = excluded.push_mode,
             last_seen_at = excluded.last_seen_at
           where devices.user_id = %(uid)s returning *""",
        {
            "id": device_id,
            "platform": body.platform,
            "token": token,
            "mode": body.push_mode,
            "now": now,
        },
    )
    if row is None:
        raise ApiError("conflict", "That device belongs to someone else.")
    return row


def drop_device(tx: Tx, device_id: UUID) -> None:
    tx.run("delete from devices where id = %(id)s and user_id = %(uid)s", {"id": device_id})


def upcoming(tx: Tx, now: datetime) -> m.Reminders:
    """The next 48 hours for a phone that schedules its own alarms."""
    profile = world.profile(tx)
    w = world.load(tx, now)
    prefs = insights.nudge_prefs(tx, profile)
    times = reminders.BriefTimes(
        next_occurrence(profile["briefing_time"], w.prefs.tz, now),
        next_occurrence(profile["evening_review_time"], w.prefs.tz, now),
        next_occurrence(
            profile["weekly_review_time"], w.prefs.tz, now, profile["weekly_review_dow"]
        ),
    )
    found = [r for r in followup.upcoming(tx, w, now, HORIZON) if r.at > now]
    found += reminders.of_briefs(w.prefs, times, now, HORIZON)
    found += reminding.ahead(tx, now, HORIZON, w.prefs)
    fired = tx.all(
        """select * from notifications where user_id = %(uid)s and status = 'sent'
             and read_at is null and created_at > %(since)s
             and coalesce(data->>'kind', '') <> all(%(own)s) order by created_at""",
        {
            "since": now - timedelta(hours=12),
            # These are in the list already, at their own time.
            "own": ["reminder", "event_reminder", *FOLLOW_UPS, *insights.BRIEFS],
        },
    )
    kept = reminders.allowed(found, prefs, len(fired), str(user_day(now, w.prefs)))
    items = [
        m.Reminder(
            key=f"notification:{n['id']}",
            title=n["title"],
            body=n["body"],
            at=now,
            route=n["data"].get("route") or "/today",
            urgent=n["urgent"],
            task_id=n["data"].get("task_id"),
        )
        for n in fired
    ]
    items += [
        m.Reminder(
            key=r.key,
            title=r.title,
            body=r.body,
            at=r.at,
            route=r.route,
            urgent=r.urgent,
            task_id=r.task_id,
            check_in=UUID(r.entity_id) if r.kind == "check_in" and r.entity_id else None,
        )
        for r in kept
    ]
    if not profile["lock_screen_detail"]:
        for i in items:
            i.title, i.body = "ALITA", "ALITA has an update."
    return m.Reminders(items=items, generated_at=now)


# ---------------------------------------------------------------- the user's data is theirs
def export(tx: Tx, email: str, now: datetime) -> dict[str, Any]:
    out: dict[str, Any] = {"exported_at": now.isoformat(), "email": email}
    for table in EXPORTED:
        rows = tx.all(
            sql.SQL(
                "select to_jsonb(t) - 'embedding' as row from {} t where user_id = %(uid)s"
            ).format(sql.Identifier(table))
        )
        out[table] = [r["row"] for r in rows]
    return out


def leave(user_id: UUID) -> None:
    """Deletes the sign-in, and everything else goes with it. Calendar access is revoked first."""
    for provider in ("google_calendar", "ics"):
        connections.disconnect(user_id, provider)
    with user_tx(user_id) as tx:
        tx.run("delete from devices where user_id = %(uid)s")
    with system() as conn:
        conn.execute("delete from auth.users where id = %s", (user_id,))
