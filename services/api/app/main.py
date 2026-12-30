"""ALITA's API. Routes only translate HTTP; the work happens in `services`."""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from . import db, errors, log
from .config import get_settings
from .routes import (
    chat,
    connect,
    devices,
    files,
    life,
    me,
    mind,
    planner,
    proactive,
    reminders,
    system,
    trust,
    work,
)

LOCAL = r"^http://(localhost|127\.0\.0\.1)(:\d+)?$"


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    yield
    db.close_pool()


def create_app() -> FastAPI:
    log.setup()
    settings = get_settings()
    app = FastAPI(
        title="ALITA",
        version="1.0.0",
        lifespan=lifespan,
        docs_url=None if settings.vercel else "/docs",
        redoc_url=None,
        openapi_url=None if settings.vercel else "/openapi.json",
        generate_unique_id_function=lambda route: route.name,
    )
    errors.install(app)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[o.strip().rstrip("/") for o in settings.web_origin.split(",") if o.strip()],
        allow_origin_regex=None if settings.vercel else LOCAL,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
        expose_headers=["X-Request-Id"],
        max_age=600,
    )
    app.add_middleware(log.RequestLog)
    app.include_router(system.public)
    app.include_router(system.internal)
    modules = (
        me,
        chat,
        planner,
        reminders,
        life,
        mind,
        trust,
        proactive,
        connect,
        devices,
        files,
        work,
    )
    for module in modules:
        app.include_router(module.router, prefix="/v1")
    return app


app = create_app()
