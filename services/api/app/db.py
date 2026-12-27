"""Database access. `user_tx` is bound by RLS; `service_tx` is for the worker only."""

from __future__ import annotations

import json
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import Any
from uuid import UUID

from psycopg import Connection, sql
from psycopg.rows import DictRow, dict_row
from psycopg_pool import ConnectionPool

from .config import get_settings

Params = Mapping[str, Any] | Sequence[Any]
Row = dict[str, Any]

_pool: ConnectionPool[Connection[DictRow]] | None = None


def pool() -> ConnectionPool[Connection[DictRow]]:
    global _pool
    if _pool is None:
        _pool = ConnectionPool(
            get_settings().database_url.get_secret_value(),
            min_size=0,
            max_size=8,
            max_idle=60,
            timeout=10,
            open=True,
            # Supabase's pooler runs in transaction mode, where prepared statements don't survive.
            kwargs={"prepare_threshold": None, "row_factory": dict_row, "connect_timeout": 10},
            check=ConnectionPool.check_connection,
        )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


class Tx:
    """One open transaction on behalf of one user. Every query still names the user itself."""

    def __init__(self, conn: Connection[DictRow], user_id: UUID, bound: bool) -> None:
        self.conn, self.user_id, self._bound = conn, user_id, bound

    def all(self, query: str | sql.Composed, params: Params | None = None) -> list[Row]:
        return self.conn.execute(query, self._with_user(params)).fetchall()

    def one(self, query: str | sql.Composed, params: Params | None = None) -> Row | None:
        return self.conn.execute(query, self._with_user(params)).fetchone()

    def value(self, query: str | sql.Composed, params: Params | None = None) -> Any:
        row = self.one(query, params)
        return next(iter(row.values())) if row else None

    def run(self, query: str | sql.Composed, params: Params | None = None) -> int:
        return self.conn.execute(query, self._with_user(params)).rowcount

    def _with_user(self, params: Params | None) -> Mapping[str, Any]:
        """Named parameters only, with `uid` always available."""
        if params is None:
            return {"uid": self.user_id}
        if not isinstance(params, Mapping):
            raise TypeError("use named parameters")
        return {"uid": self.user_id, **params}

    @contextmanager
    def elevated(self) -> Iterator[None]:
        """Step outside RLS for tables clients must never see (jobs, integrations, llm_*).

        Same transaction, so a job is enqueued only if the change it belongs to is committed.
        """
        if not self._bound:
            yield
            return
        self.conn.execute("reset role")
        yield
        self.conn.execute("set local role authenticated")


def _claims(user_id: UUID) -> str:
    return json.dumps({"sub": str(user_id), "role": "authenticated"})


@contextmanager
def user_tx(user_id: UUID) -> Iterator[Tx]:
    with pool().connection() as conn, conn.transaction():
        conn.execute("set local role authenticated")
        conn.execute("select set_config('request.jwt.claims', %s, true)", (_claims(user_id),))
        yield Tx(conn, user_id, bound=True)


@contextmanager
def service_tx(user_id: UUID) -> Iterator[Tx]:
    """Worker only. No RLS, so every query filters by user_id."""
    with pool().connection() as conn, conn.transaction():
        yield Tx(conn, user_id, bound=False)


@contextmanager
def system() -> Iterator[Connection[DictRow]]:
    """For work that belongs to no single user: claiming jobs, the quota ledger, health checks."""
    with pool().connection() as conn, conn.transaction():
        yield conn
