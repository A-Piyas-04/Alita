"""A real Postgres with the real migrations, a real API, and a model that says what we tell it."""

from __future__ import annotations

import os
import re
import time
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import UUID, uuid4

ADMIN = os.environ.get("TEST_DATABASE_URL") or (
    "postgresql://postgres:postgres@127.0.0.1:54329/postgres"
)
if not re.search(r"@(localhost|127\.0\.0\.1)[:/]", ADMIN):
    raise SystemExit("TEST_DATABASE_URL has to be a local server: the tests drop databases.")
# One database per process, so parts of the suite can run side by side.
NAME = f"alita_test_{os.environ.get('PYTEST_XDIST_WORKER', 'main')}"
DATABASE = ADMIN.rsplit("/", 1)[0] + f"/{NAME}"
WORKER_SECRET = "w" * 40
os.environ.update(
    ALITA_IGNORE_ENV_FILE="1",
    DATABASE_URL=DATABASE,
    SUPABASE_URL="http://127.0.0.1:54321",
    ALLOWED_EMAILS="a@test.dev, B@test.dev",
    WORKER_SECRET=WORKER_SECRET,
    CREDENTIALS_KEY="MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=",
    LLM_MODE="fake",
    WEB_ORIGIN="http://localhost:3000",
)
for name in (
    "VERCEL",
    "GEMINI_API_KEY",
    "TAVILY_API_KEY",
    "WIKIPEDIA_CONTACT",
    "GOOGLE_OAUTH_CLIENT_ID",
):
    os.environ.pop(name, None)

import httpx  # noqa: E402
import jwt  # noqa: E402
import psycopg  # noqa: E402
import pytest  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app import auth, db  # noqa: E402
from app.ai import gateway  # noqa: E402
from app.ai.fake import FakeProvider  # noqa: E402
from app.main import app  # noqa: E402
from app.services import clock  # noqa: E402

ROOT = Path(__file__).resolve().parents[3]
KEY = ec.generate_private_key(ec.SECP256R1())
ISSUER = "http://127.0.0.1:54321/auth/v1"
# Monday 11 January 2027, 09:00 in Dhaka.
MONDAY = datetime(2027, 1, 11, 3, 0, tzinfo=UTC)
NEEDS_DATABASE = {"api", "ai", "jobs", "db"}


def pytest_collection_modifyitems(items: list[pytest.Item]) -> None:
    for item in items:
        if NEEDS_DATABASE & set(Path(item.path).parts):
            item.fixturenames.insert(0, "clean")  # type: ignore[attr-defined]


def migrations() -> list[str]:
    files = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))
    # Two extensions exist only on Supabase. Their functions are stubbed.
    skip = re.compile(r"^create extension if not exists pg_(cron|net).*$", re.MULTILINE)
    return [skip.sub("", f.read_text(encoding="utf8")) for f in files]


def build_database(name: str) -> str:
    """A fresh database with every migration in it."""
    url = ADMIN.rsplit("/", 1)[0] + f"/{name}"
    with psycopg.connect(ADMIN, autocommit=True, connect_timeout=5) as admin:
        admin.execute(f"drop database if exists {name} with (force)")  # type: ignore[arg-type]
        admin.execute(f"create database {name}")  # type: ignore[arg-type]
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute((Path(__file__).parent / "db" / "stubs.sql").read_text(encoding="utf8"))
        for migration in migrations():
            conn.execute(migration)
    return url


@pytest.fixture(scope="session")
def database() -> Iterator[None]:
    try:
        build_database(NAME)
    except psycopg.OperationalError:
        pytest.fail("Start the test database first: node scripts/test-db.mjs up", pytrace=False)
    yield
    db.close_pool()


@pytest.fixture
def sql(database: None) -> Iterator[psycopg.Connection[Any]]:
    """Straight to the database, past RLS, for arranging and checking."""
    with psycopg.connect(DATABASE, autocommit=True, row_factory=psycopg.rows.dict_row) as conn:
        yield conn


@pytest.fixture
def clean(sql: psycopg.Connection[Any]) -> Iterator[None]:
    sql.execute("truncate auth.users, llm_usage, llm_limits, net.calls cascade")
    clock.freeze(MONDAY)
    yield
    clock.freeze(None)


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> FakeProvider:
    brain = FakeProvider()
    monkeypatch.setattr(gateway, "provider", lambda: brain)
    return brain


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(gateway.time, "sleep", lambda _: None)


@pytest.fixture(autouse=True)
def no_network(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse(*_: Any, **__: Any) -> Any:
        raise AssertionError("tests must not use the network")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", refuse)


class Keys:
    def get_signing_key_from_jwt(self, token: str) -> Any:
        jwt.get_unverified_header(token)

        class Found:
            key = KEY.public_key()

        return Found


@pytest.fixture(autouse=True)
def keys(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth, "jwks", lambda: Keys())


def token(user_id: UUID, email: str, **claims: Any) -> str:
    now = int(time.time())
    body = {
        "sub": str(user_id),
        "email": email,
        "aud": "authenticated",
        "iss": ISSUER,
        "iat": now,
        "exp": now + 3600,
        **claims,
    }
    return jwt.encode(body, KEY, algorithm="ES256")


@dataclass
class Person:
    """A signed-in user with a short way to call the API."""

    id: UUID
    email: str
    http: TestClient

    def call(self, method: str, path: str, expect: int | None = None, **kwargs: Any) -> Any:
        headers = {"Authorization": f"Bearer {token(self.id, self.email)}"}
        headers |= kwargs.pop("headers", {})
        url = path if path.startswith("/health") else f"/v1{path}"
        r = self.http.request(method, url, headers=headers, **kwargs)
        if expect is None:
            assert r.status_code < 300, (r.status_code, r.text)
        else:
            assert r.status_code == expect, (r.status_code, r.text)
        return r.json() if r.content else None

    def get(self, path: str, **kwargs: Any) -> Any:
        return self.call("GET", path, **kwargs)

    def post(self, path: str, json: Any = None, **kwargs: Any) -> Any:
        return self.call("POST", path, json=json if json is not None else {}, **kwargs)

    def patch(self, path: str, json: Any, **kwargs: Any) -> Any:
        return self.call("PATCH", path, json=json, **kwargs)

    def delete(self, path: str, **kwargs: Any) -> Any:
        return self.call("DELETE", path, **kwargs)

    def say(self, text: str, **extra: Any) -> Any:
        return self.post("/chat", {"text": text, "client_message_id": str(uuid4()), **extra})


@pytest.fixture(scope="session")
def http() -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as client:
        yield client


@pytest.fixture
def person(sql: psycopg.Connection[Any], clean: None, http: TestClient) -> Callable[[str], Person]:
    def make(email: str) -> Person:
        user_id = uuid4()
        sql.execute(
            "insert into auth.users (id, email, raw_user_meta_data) values (%s, %s, %s)",
            (user_id, email, '{"display_name": "Sam"}'),
        )
        return Person(user_id, email, http)

    return make


@pytest.fixture
def a(person: Callable[[str], Person]) -> Person:
    return person("a@test.dev")


@pytest.fixture
def b(person: Callable[[str], Person]) -> Person:
    return person("b@test.dev")


@pytest.fixture
def at() -> Callable[..., datetime]:
    """Set the clock: `at(hours=3)` is three hours after Monday 09:00 in Dhaka."""

    def move(**delta: float) -> datetime:
        moment = MONDAY + timedelta(**delta)
        clock.freeze(moment)
        return moment

    return move


def dhaka(day: int, hour: int, minute: int = 0, month: int = 1) -> str:
    """An ISO time in Dhaka, January 2027."""
    return f"2027-{month:02d}-{day:02d}T{hour:02d}:{minute:02d}:00+06:00"
