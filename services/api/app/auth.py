"""Who is calling, and are they invited."""

from __future__ import annotations

import hmac
from dataclasses import dataclass
from functools import lru_cache
from typing import Annotated
from uuid import UUID

import jwt
from fastapi import Depends, Header
from jwt import PyJWKClient

from .config import get_settings
from .errors import ApiError


@dataclass(frozen=True, slots=True)
class User:
    id: UUID
    email: str


@lru_cache
def jwks() -> PyJWKClient:
    url = f"{get_settings().supabase_url}/auth/v1/.well-known/jwks.json"
    return PyJWKClient(url, cache_keys=True, lifespan=600, timeout=10)


def verify(token: str) -> User:
    settings = get_settings()
    try:
        key = jwks().get_signing_key_from_jwt(token).key
        claims = jwt.decode(
            token,
            key,
            algorithms=["ES256", "RS256"],
            audience="authenticated",
            issuer=f"{settings.supabase_url}/auth/v1",
            options={"require": ["exp", "sub", "aud", "iss"]},
            leeway=10,
        )
        user = User(UUID(claims["sub"]), str(claims.get("email") or "").lower())
    except jwt.PyJWKClientConnectionError as exc:
        raise ApiError("internal", "I can't check who you are right now. Try again.") from exc
    except (jwt.PyJWTError, ValueError) as exc:
        raise ApiError("unauthenticated", "Please sign in again.") from exc
    # Locally an empty list lets you in; config.py refuses to start without one when hosted.
    allowed = settings.allowlist
    if user.email not in allowed and (allowed or not settings.is_local):
        raise ApiError("not_invited", "This ALITA is private, and this email isn't on her list.")
    return user


def current_user(authorization: Annotated[str | None, Header()] = None) -> User:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise ApiError("unauthenticated", "Please sign in.")
    return verify(token)


def worker_only(authorization: Annotated[str | None, Header()] = None) -> None:
    secret = get_settings().worker_secret
    given = (authorization or "").removeprefix("Bearer ").encode()
    if secret is None or not hmac.compare_digest(given, secret.get_secret_value().encode()):
        raise ApiError("unauthenticated", "Not allowed.")


CurrentUser = Annotated[User, Depends(current_user)]
