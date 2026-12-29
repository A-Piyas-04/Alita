"""Opens a live conversation: a one-time key for the device, so its voice goes straight to the
model that hears and speaks, and every sentence comes back here as an ordinary turn."""

from __future__ import annotations

from uuid import UUID

from .. import models as m
from ..ai import gateway, prompt
from ..db import user_tx
from ..errors import ApiError
from . import world

PATIENCE = {"quick": 500, "live": 700, "dump": 2500}  # milliseconds of silence that end a turn
NAMES = 40
DUMP = (
    "Right now they are emptying their head. Never say anything before calling ask_alita: "
    "only call it, and let them go on."
)
URL = (
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha."
    "GenerativeService.BidiGenerateContentConstrained"
)


def open_one(user_id: UUID, body: m.VoiceSessionIn) -> m.VoiceSession:
    with user_tx(user_id) as tx:
        profile = world.profile(tx)
        names = [
            r["name"]
            for r in tx.all(
                """select name from people where user_id = %(uid)s and archived_at is null
                   order by last_contact_at desc nulls last, name limit %(n)s""",
                {"n": NAMES},
            )
        ]
    style = m.Style(**profile["style"])
    known = f"Names they may say: {', '.join(names)}." if names else ""
    words = gateway.LiveWords(
        instructions=prompt.fill(
            "live",
            {
                "display_name": profile["display_name"] or "the user",
                "mode": DUMP if body.mode == "dump" else "",
                "names": known,
            },
        ),
        voice=style.voice,
        patience_ms=PATIENCE[body.mode],
    )
    found = gateway.open_live(words) if style.live else None
    if found is None:
        raise ApiError("ai_unavailable", "The live voice isn't available right now.")
    return m.VoiceSession(
        url=URL, token=found.token, model=found.model, expires_at=found.expires_at
    )
