"""Settings from the environment. Locally they come from the repository's .env."""

from __future__ import annotations

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ENV_FILE = Path(__file__).resolve().parents[3] / ".env"
LOCAL_SUPABASE = "http://127.0.0.1:54321"
LOCAL_DATABASE = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"


class ConfigError(RuntimeError):
    pass


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, env_ignore_empty=True, extra="ignore")

    vercel: bool = Field(False, validation_alias="VERCEL")
    # Set in the Docker image: reachable from outside, so just as strict as on Vercel.
    always_on: bool = Field(False, validation_alias="ALITA_ALWAYS_ON")

    gemini_api_key: SecretStr | None = None
    gemini_model_main: str = "gemini-3.5-flash-lite"
    gemini_model_backup: str = "gemini-3.1-flash-lite"
    gemini_model_smart: str = "gemini-3.8-flash"
    # The specialists. A model of their own, so thinking hard doesn't use up the conversation.
    gemini_model_team: str = "gemini-3.1-flash-lite"
    gemini_model_embed: str = "gemini-embedding-2"
    gemini_model_transcribe: str = "gemini-3.5-flash-lite"
    # Only ears and mouth for a live conversation. What it hears still goes through a normal turn.
    gemini_model_live: str = "gemini-4-live"
    gemini_model_live_backup: str = "gemini-3.8-live"
    live_voice: bool = True
    llm_daily_live: int = 150  # conversations opened a day, both models together
    llm_daily_main: int = 500
    llm_daily_backup: int = 500
    llm_daily_smart: int = 20
    llm_per_minute: int = 10
    llm_mode: Literal["auto", "live", "fake", "down"] = "auto"

    supabase_url: str = LOCAL_SUPABASE
    supabase_publishable_key: str = ""
    database_url: SecretStr = SecretStr(LOCAL_DATABASE)

    allowed_emails: str = ""
    worker_secret: SecretStr | None = None
    credentials_key: SecretStr | None = None
    web_origin: str = "http://localhost:3000"
    api_url: str = "http://localhost:8000"

    google_oauth_client_id: str = ""
    google_oauth_client_secret: SecretStr | None = None
    tavily_api_key: SecretStr | None = None
    # Wikipedia turns away programs that don't say how to reach whoever runs them.
    wikipedia_contact: str = ""
    # Off: she prepares email and the user sends it. On: she sends what they approved, each time.
    email_sending: bool = False

    @property
    def is_local(self) -> bool:
        return "127.0.0.1" in self.supabase_url or "localhost" in self.supabase_url

    @property
    def allowlist(self) -> frozenset[str]:
        return frozenset(e.strip().lower() for e in self.allowed_emails.split(",") if e.strip())

    @property
    def use_fake_llm(self) -> bool:
        return self.llm_mode == "fake" or (self.llm_mode == "auto" and self.gemini_api_key is None)

    @property
    def google_enabled(self) -> bool:
        return bool(self.google_oauth_client_id and self.google_oauth_client_secret)

    @model_validator(mode="after")
    def _complete_when_hosted(self) -> Settings:
        self.supabase_url = self.supabase_url.rstrip("/")
        self.api_url = self.api_url.rstrip("/")
        if not (self.vercel or self.always_on):
            return self
        missing = [
            name
            for name, ok in {
                "SUPABASE_URL": not self.is_local,
                "DATABASE_URL": self.database_url.get_secret_value() != LOCAL_DATABASE,
                "ALLOWED_EMAILS": bool(self.allowlist),
                "WORKER_SECRET": self.worker_secret is not None
                and len(self.worker_secret.get_secret_value()) >= 32,
                "CREDENTIALS_KEY": self.credentials_key is not None,
            }.items()
            if not ok
        ]
        if missing:
            raise ConfigError(f"Set these before starting ALITA: {', '.join(missing)}")
        return self


@lru_cache
def get_settings() -> Settings:
    if os.environ.get("ALITA_IGNORE_ENV_FILE"):
        return Settings(_env_file=None)
    return Settings()
