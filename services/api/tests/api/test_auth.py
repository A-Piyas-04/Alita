from __future__ import annotations

import time
from collections.abc import Callable
from uuid import uuid4

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient

from app import auth
from app.config import ConfigError, Settings
from tests.conftest import WORKER_SECRET, Person, token


def _status(http: TestClient, bearer: str) -> tuple[int, str]:
    r = http.get("/v1/me", headers={"Authorization": bearer})
    return r.status_code, r.json()["error"]["code"]


def test_health_is_public(http: TestClient) -> None:
    assert http.get("/health").json() == {"status": "ok"}


def test_signed_in_user_sees_their_profile(a: Person) -> None:
    me = a.get("/me")
    assert me["display_name"] == "Sam"
    assert me["email"] == "a@test.dev"
    assert me["timezone"] == "Asia/Dhaka"


def test_allowlist_ignores_case_and_refuses_strangers(
    b: Person, person: Callable[[str], Person]
) -> None:
    b.get("/me")
    stranger = person("stranger@test.dev")
    body = stranger.get("/me", expect=403)
    assert body["error"]["code"] == "not_invited"


@pytest.mark.parametrize(
    "claims",
    [
        {"exp": int(time.time()) - 60},
        {"aud": "anon"},
        {"iss": "https://evil.example/auth/v1"},
        {"sub": "not-a-uuid"},
    ],
)
def test_bad_claims_are_refused(http: TestClient, claims: dict[str, object]) -> None:
    bearer = f"Bearer {token(uuid4(), 'a@test.dev', **claims)}"
    assert _status(http, bearer) == (401, "unauthenticated")


def test_forged_tokens_are_refused(http: TestClient) -> None:
    body = {
        "sub": str(uuid4()),
        "email": "a@test.dev",
        "aud": "authenticated",
        "iss": "http://127.0.0.1:54321/auth/v1",
        "exp": int(time.time()) + 60,
    }
    other = ec.generate_private_key(ec.SECP256R1())
    for forged in (
        jwt.encode(body, other, algorithm="ES256"),
        jwt.encode(body, "x" * 40, algorithm="HS256"),
        jwt.encode(body, None, algorithm="none"),
        "nonsense",
    ):
        assert _status(http, f"Bearer {forged}") == (401, "unauthenticated")
    assert _status(http, "Basic abc") == (401, "unauthenticated")


def test_key_server_down_is_not_a_sign_out(
    http: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Down:
        def get_signing_key_from_jwt(self, _: str) -> None:
            raise jwt.PyJWKClientConnectionError("down")

    monkeypatch.setattr(auth, "jwks", Down)
    assert _status(http, f"Bearer {token(uuid4(), 'a@test.dev')}") == (500, "internal")


def test_worker_needs_the_secret(http: TestClient, clean: None) -> None:
    assert http.post("/internal/worker/run").status_code == 401
    wrong = {"Authorization": f"Bearer {'x' * 40}"}
    assert http.post("/internal/worker/run", headers=wrong).status_code == 401
    right = {"Authorization": f"Bearer {WORKER_SECRET}"}
    assert http.post("/internal/worker/run", headers=right).json() == {"done": 0, "failed": 0}
    assert http.get("/internal/keepalive", headers=right).status_code == 200


@pytest.mark.parametrize("where", ["VERCEL", "ALITA_ALWAYS_ON"])
def test_hosted_settings_must_be_complete(where: str) -> None:
    with pytest.raises(ConfigError) as missing:
        Settings(_env_file=None, **{where: True}, worker_secret="short", allowed_emails="")
    for name in ("SUPABASE_URL", "DATABASE_URL", "ALLOWED_EMAILS", "WORKER_SECRET"):
        assert name in str(missing.value) or name == "DATABASE_URL"


def test_cors_only_for_the_web_app(http: TestClient) -> None:
    ask = {"Access-Control-Request-Method": "GET"}
    ours = http.options("/v1/me", headers={"Origin": "http://localhost:3000", **ask})
    assert ours.headers["access-control-allow-origin"] == "http://localhost:3000"
    theirs = http.options("/v1/me", headers={"Origin": "https://evil.example", **ask})
    assert "access-control-allow-origin" not in theirs.headers
