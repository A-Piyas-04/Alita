"""Encryption for the few secrets that have to be stored: calendar links and refresh tokens."""

from __future__ import annotations

from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings
from .errors import ApiError


def _fernet() -> Fernet:
    key = get_settings().credentials_key
    if key is None:
        raise ApiError("conflict", "Calendar connections need CREDENTIALS_KEY to be set first.")
    try:
        return Fernet(key.get_secret_value().encode())
    except ValueError as exc:
        raise ApiError("internal", "CREDENTIALS_KEY isn't valid. Generate it again.") from exc


def seal(text: str) -> bytes:
    return _fernet().encrypt(text.encode())


def unseal(data: bytes) -> str:
    try:
        return _fernet().decrypt(bytes(data)).decode()
    except InvalidToken as exc:
        raise ApiError("conflict", "That connection can't be read any more. Reconnect it.") from exc
