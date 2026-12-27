"""One error shape for every failure, with a message written for the user."""

from __future__ import annotations

import logging
from typing import Any

import psycopg
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

log = logging.getLogger("alita")

STATUS = {
    "unauthenticated": 401,
    "not_invited": 403,
    "not_found": 404,
    "invalid": 422,
    "conflict": 409,
    "ai_unavailable": 503,
    "rate_limited": 429,
    "internal": 500,
}


class ApiError(Exception):
    def __init__(self, code: str, message: str, **extra: Any) -> None:
        super().__init__(message)
        self.code, self.message, self.extra = code, message, extra


def not_found(what: str = "That") -> ApiError:
    return ApiError("not_found", f"{what} isn't here any more.")


def _body(code: str, message: str, **extra: Any) -> JSONResponse:
    content = {"error": {"code": code, "message": message, **extra}}
    return JSONResponse(content, status_code=STATUS.get(code, 500))


def _where(error: dict[str, Any]) -> str:
    return ".".join(str(p) for p in error["loc"] if p not in ("body", "query", "path"))


def install(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    def api_error(_: Request, exc: ApiError) -> JSONResponse:
        return _body(exc.code, exc.message, **exc.extra)

    @app.exception_handler(RequestValidationError)
    def invalid(_: Request, exc: RequestValidationError) -> JSONResponse:
        first = exc.errors()[0]
        message = str(first["msg"]).removeprefix("Value error, ")
        return _body("invalid", f"Check {_where(first) or 'the request'}: {message}.")

    @app.exception_handler(HTTPException)
    def http(_: Request, exc: HTTPException) -> JSONResponse:
        code = {401: "unauthenticated", 404: "not_found", 405: "not_found"}.get(
            exc.status_code, "invalid"
        )
        return _body(code, str(exc.detail))

    @app.exception_handler(psycopg.errors.CheckViolation)
    def check(_: Request, exc: psycopg.errors.CheckViolation) -> JSONResponse:
        if "promised_due_at" in str(exc):
            return _body(
                "conflict",
                "A promised date only changes after the other person agrees. "
                "Use “They agreed” once they have.",
            )
        return _body("invalid", "One of those values isn't allowed.")

    @app.exception_handler(psycopg.errors.NotNullViolation)
    def required(_: Request, exc: psycopg.errors.NotNullViolation) -> JSONResponse:
        return _body("invalid", f"{exc.diag.column_name or 'A value'} can't be empty.")

    @app.exception_handler(psycopg.errors.ForeignKeyViolation)
    def gone(_: Request, exc: psycopg.errors.ForeignKeyViolation) -> JSONResponse:
        return _body("not_found", "Something this refers to isn't here any more.")

    @app.exception_handler(psycopg.OperationalError)
    def database_down(_: Request, exc: psycopg.OperationalError) -> JSONResponse:
        log.error("database unavailable: %s", type(exc).__name__)
        return _body("internal", "I can't reach my memory right now. Try again in a moment.")

    @app.exception_handler(Exception)
    def unexpected(_: Request, exc: Exception) -> JSONResponse:
        log.error("unhandled %s", type(exc).__name__, exc_info=exc if _is_safe(exc) else None)
        return _body("internal", "Something went wrong on my side. Nothing was changed.")


def _is_safe(exc: Exception) -> bool:
    # Database and validation errors can quote the user's own words. Keep those out of the logs.
    return not isinstance(exc, psycopg.Error | ValueError)
