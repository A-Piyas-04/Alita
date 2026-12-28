"""ALITA speaking first. Everything she says unprompted lands in the conversation, not only in a
notification that is gone after a swipe."""

from __future__ import annotations

from collections.abc import Sequence
from uuid import uuid4

from psycopg.types.json import Jsonb

from .. import models as m
from ..db import Row, Tx


def say(tx: Tx, text: str, cards: Sequence[m.Card] = ()) -> Row:
    """Goes to the most recent conversation with ALITA herself, or a new one."""
    row = tx.one(
        """select id from conversations where user_id = %(uid)s and agent is null
           and archived_at is null order by updated_at desc limit 1"""
    ) or tx.one("insert into conversations (user_id, title) values (%(uid)s, 'ALITA') returning id")
    assert row is not None
    message = tx.one(
        """insert into messages (id, user_id, conversation_id, role, content, input_mode, cards,
             created_at)
           values (%(id)s, %(uid)s, %(conv)s, 'alita', %(text)s, 'proactive', %(cards)s,
             clock_timestamp())
           returning *""",
        {
            "id": uuid4(),
            "conv": row["id"],
            "text": text,
            "cards": Jsonb([c.model_dump(mode="json") for c in cards]),
        },
    )
    assert message is not None
    tx.run(
        "update conversations set updated_at = now() where id = %(id)s and user_id = %(uid)s",
        {"id": row["id"]},
    )
    return message
