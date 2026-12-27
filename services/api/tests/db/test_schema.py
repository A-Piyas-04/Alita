"""Runs the project's own SQL smoke test, plus the invariants the build added."""

from __future__ import annotations

from typing import Any

import psycopg
import pytest

from tests.conftest import DATABASE, ROOT


def test_smoke_sql(database: None) -> None:
    script = (ROOT / "supabase" / "tests" / "smoke.sql").read_text(encoding="utf8")
    body = "\n".join(x for x in script.splitlines() if not x.startswith("\\"))
    with psycopg.connect(DATABASE, autocommit=True) as conn:
        conn.execute(body)


def test_every_table_is_locked_down(sql: psycopg.Connection[Any]) -> None:
    open_tables = sql.execute(
        """select relname from pg_class where relnamespace = 'public'::regnamespace
           and relkind = 'r' and not relrowsecurity"""
    ).fetchall()
    assert open_tables == []
    anon = sql.execute(
        """select table_name from information_schema.role_table_grants
           where grantee = 'anon' and table_schema = 'public'"""
    ).fetchall()
    assert anon == []


@pytest.mark.parametrize(
    "table", ["integrations", "llm_usage", "llm_limits", "jobs", "oauth_states"]
)
def test_clients_cannot_touch_server_tables(sql: psycopg.Connection[Any], table: str) -> None:
    with (
        pytest.raises(psycopg.errors.InsufficientPrivilege),
        psycopg.connect(DATABASE) as conn,
    ):
        conn.execute("set role authenticated")
        conn.execute(f"select * from {table}")


def test_scheduler_only_calls_when_something_is_due(sql: psycopg.Connection[Any]) -> None:
    sql.execute("select alita_tick()")
    assert sql.execute("select count(*) as n from net.calls").fetchone() == {"n": 0}
    sql.execute("insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000c')")
    sql.execute(
        """insert into jobs (user_id, type) values
           ('00000000-0000-0000-0000-00000000000c', 'signals.scan')"""
    )
    sql.execute("select alita_tick()")
    call = sql.execute("select * from net.calls").fetchone()
    assert call is not None
    assert call["url"] == "https://api.example/internal/worker/run"
    assert call["headers"]["Authorization"] == "Bearer secret"
