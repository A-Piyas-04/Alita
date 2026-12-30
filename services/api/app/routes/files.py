"""Files: handing them over, finding them again, and taking them back."""

from __future__ import annotations

from typing import Annotated, Literal
from urllib.parse import quote, unquote
from uuid import UUID

from fastapi import APIRouter, Form, Query, Response, UploadFile
from fastapi import File as Upload

from .. import models as m
from ..auth import CurrentUser
from ..db import user_tx
from ..services import files
from .common import IdempotencyKey, create_once

router = APIRouter(tags=["files"], prefix="/files")
PREVIEW = 200_000


@router.get("")
def list_files(
    user: CurrentUser,
    q: Annotated[str | None, Query(max_length=200)] = None,
    project_id: UUID | None = None,
    task_id: UUID | None = None,
    source: Literal["user", "alita"] | None = None,
) -> list[m.File]:
    with user_tx(user.id) as tx:
        found = files.listing(tx, q=q, project_id=project_id, task_id=task_id, source=source)
        return [files.model(r) for r in found]


@router.post("", status_code=201)
def add_file(
    user: CurrentUser,
    file: Annotated[UploadFile, Upload()],
    project_id: Annotated[UUID | None, Form()] = None,
    task_id: Annotated[UUID | None, Form()] = None,
    private: Annotated[bool, Form()] = False,
    glance: Annotated[bool, Form()] = False,
    idempotency_key: IdempotencyKey = None,
) -> m.File:
    """`glance`: a picture of the screen or from the camera. It is gone after a day."""
    data = file.file.read(files.MAX_BYTES + 1)
    links = {"project_id": project_id, "task_id": task_id}
    with user_tx(user.id) as tx:
        made: m.File = create_once(
            tx,
            idempotency_key,
            "file",
            lambda: files.add(
                tx,
                # Browsers escape quotes in a name, phones everything that is not plain Latin.
                unquote(file.filename or "File"),
                data,
                source="capture" if glance else "user",
                private=private,
                glance=glance,
                links={k: v for k, v in links.items() if v},
            ),
            lambda i: files.model(files.one(tx, i)),
        )
        return made


@router.get("/{file_id}")
def read_file(file_id: UUID, user: CurrentUser) -> m.File:
    with user_tx(user.id) as tx:
        return files.model(files.one(tx, file_id))


@router.get("/{file_id}/text")
def file_text(file_id: UUID, user: CurrentUser) -> m.FileText:
    """What was read from it, for a preview. The owner may see their private ones too."""
    with user_tx(user.id) as tx:
        files.one(tx, file_id)
        return m.FileText(text=files.words(tx, file_id)[:PREVIEW])


@router.get(
    "/{file_id}/content",
    response_class=Response,
    responses={200: {"content": {"application/octet-stream": {}}}},
)
def download_file(file_id: UUID, user: CurrentUser) -> Response:
    with user_tx(user.id) as tx:
        row = files.one(tx, file_id)
        data = files.content(tx, file_id)
    # Never shown by the browser itself: an uploaded page must not run on our address.
    return Response(
        data,
        media_type=row["mime"],
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(row['name'])}",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            "Cache-Control": "private, max-age=3600",
        },
    )


@router.patch("/{file_id}")
def update_file(file_id: UUID, body: m.FilePatch, user: CurrentUser) -> m.File:
    with user_tx(user.id) as tx:
        return files.model(files.change(tx, file_id, body.model_dump(exclude_unset=True)))


@router.delete("/{file_id}")
def delete_file(file_id: UUID, user: CurrentUser) -> m.Done:
    with user_tx(user.id) as tx:
        return m.Done(activity_id=files.remove(tx, file_id))
