"""Whether she can think right now, in words for the user."""

from __future__ import annotations

from .. import models as m
from ..ai import ledger
from ..config import get_settings
from ..engine.dates import clock_text
from . import clock


def of(tz: str) -> m.AiStatus:
    s = get_settings()
    if s.llm_mode == "down":
        return m.AiStatus(state="unavailable", message="My thinking is switched off right now.")
    if s.use_fake_llm:
        return m.AiStatus(state="demo", message="Demo brain. Real answers need a Gemini key.")
    now = clock.now()
    if any(ledger.usage(x).available for x in (s.gemini_model_main, s.gemini_model_backup)):
        return m.AiStatus(state="ready")
    reset = ledger.resets_at(now)
    return m.AiStatus(
        state="out_of_quota",
        message=f"Out of thinking time until {clock_text(reset, tz)}. "
        "Plans and reminders still work.",
        resets_at=reset,
    )
