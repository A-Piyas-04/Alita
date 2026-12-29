"""Talking with ALITA."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import StreamingResponse

from .. import models as m
from ..ai import gateway
from ..auth import CurrentUser
from ..db import user_tx
from ..errors import ApiError, not_found
from ..services import chat, clock, live, live_voice, questions
from .common import Cursor, Limit, decode_cursor, next_cursor

router = APIRouter(tags=["chat"])
MAX_AUDIO = 4_000_000
AUDIO = {
    *("audio/webm", "audio/ogg", "audio/mp4", "audio/mpeg", "audio/wav", "audio/x-wav"),
    *("audio/aac", "audio/x-m4a", "audio/m4a", "video/webm"),
}


@router.post("/chat")
def send(body: m.ChatIn, user: CurrentUser) -> m.ChatOut:
    return chat.send(user.id, body)


@router.post(
    "/chat/stream",
    response_class=StreamingResponse,
    responses={200: {"model": m.ChatEvent, "description": "Server-sent events"}},
)
def send_and_watch(body: m.ChatIn, user: CurrentUser) -> StreamingResponse:
    """The same as /chat, and says on the way what she is doing."""
    return StreamingResponse(
        live.events(lambda: chat.send(user.id, body)),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


@router.get("/conversations")
def conversations(
    user: CurrentUser, agent: m.AgentSlug | None = None, cursor: Cursor = None, limit: Limit = 50
) -> m.Page[m.Conversation]:
    before = decode_cursor(cursor)
    with user_tx(user.id) as tx:
        rows = tx.all(
            """select c.*, l.created_at as last_message_at, left(l.content, 140) as preview
               from conversations c left join lateral (select created_at, content from messages
                 where conversation_id = c.id order by created_at desc limit 1) l on true
               where c.user_id = %(uid)s and c.archived_at is null
                 and (%(agent)s::text is null or c.agent = %(agent)s)
                 and (%(at)s::timestamptz is null or (c.updated_at, c.id) < (%(at)s, %(id)s))
               order by c.updated_at desc, c.id desc limit %(limit)s""",
            {
                "agent": agent,
                "limit": limit,
                "at": before[0] if before else None,
                "id": before[1] if before else None,
            },
        )
    items = [m.Conversation(**r) for r in rows]
    return m.Page(items=items, next_cursor=next_cursor(rows, limit, "updated_at"))


@router.get("/conversations/{conversation_id}/messages")
def messages(
    conversation_id: UUID, user: CurrentUser, before: Cursor = None, limit: Limit = 50
) -> m.Page[m.Message]:
    """Newest page first, and inside a page oldest first, the way a chat is read."""
    point = decode_cursor(before)
    with user_tx(user.id) as tx:
        if not tx.one(
            "select 1 from conversations where id = %(id)s and user_id = %(uid)s",
            {"id": conversation_id},
        ):
            raise not_found("That conversation")
        rows = tx.all(
            """select * from messages where user_id = %(uid)s and conversation_id = %(conv)s
                 and (%(at)s::timestamptz is null or (created_at, id) < (%(at)s, %(id)s))
               order by created_at desc, id desc limit %(limit)s""",
            {
                "conv": conversation_id,
                "limit": limit,
                "at": point[0] if point else None,
                "id": point[1] if point else None,
            },
        )
        items = chat.message_models(tx, rows[::-1])
    return m.Page(items=items, next_cursor=next_cursor(rows, limit))


@router.get("/questions")
def open_questions(user: CurrentUser) -> list[m.Question]:
    with user_tx(user.id) as tx:
        return questions.listing(tx, clock.now(), limit=12)


@router.post("/questions/{question_id}/skip")
def skip_question(question_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        questions.skip(tx, question_id, clock.now())
        return m.Done()


@router.post("/voice/session")
def open_voice_session(body: m.VoiceSessionIn, user: CurrentUser) -> m.VoiceSession:
    return live_voice.open_one(user.id, body)


@router.post("/voice/transcribe")
def transcribe(
    user: CurrentUser,
    audio: Annotated[UploadFile, File()],
    language: Annotated[str, Form(max_length=20, pattern=r"^[A-Za-z-]+$")] = "en-US",
) -> m.Transcript:
    kind = (audio.content_type or "").split(";")[0].lower()
    if kind not in AUDIO:
        raise ApiError("invalid", "I can't read that kind of recording.")
    data = audio.file.read(MAX_AUDIO + 1)
    if len(data) > MAX_AUDIO:
        raise ApiError("invalid", "That recording is too long. Keep it under a minute.")
    if len(data) < 200:
        raise ApiError("invalid", "I didn't hear anything.")
    try:
        text = gateway.transcribe(data, kind.replace("video/", "audio/"), language)
    except gateway.AiUnavailable as exc:
        raise ApiError(
            "ai_unavailable", "I can't listen to recordings right now. Typing still works."
        ) from exc
    return m.Transcript(text=text[: m.MESSAGE_CHARS])
