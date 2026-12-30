"""Files: kept, found, talked about, private when they are, and gone when deleted."""

from __future__ import annotations

from typing import Any

import psycopg

from app.ai import gateway
from app.ai.fake import FakeProvider
from app.jobs import worker
from app.tools import documents
from tests.conftest import Person

PNG = b"\x89PNG\r\n\x1a\n" + b"0" * 50
PLAN = b"The launch is on 4 March. Rafi brings the banner. The hall costs 300 taka."


def up(p: Person, name: str, data: bytes, expect: int | None = None, **form: Any) -> Any:
    return p.call("POST", "/files", expect, files={"file": (name, data)}, data=form)


def test_uploaded_read_and_found_again(a: Person, fake: FakeProvider) -> None:
    project = a.post("/projects", {"title": "Launch"})["id"]
    made = up(a, "plan.txt", PLAN, project_id=project)
    assert (made["state"], made["kind"], made["project_id"]) == ("ready", "text", project)
    assert "banner" in a.get(f"/files/{made['id']}/text")["text"]
    assert [f["id"] for f in a.get("/files?q=banner")] == [made["id"]]
    assert a.get("/files?q=nothinglikeit") == []
    got = a.http.get(
        f"/v1/files/{made['id']}/content",
        headers={"Authorization": a_token(a)},
    )
    assert got.content == PLAN
    assert got.headers["content-disposition"].startswith("attachment")
    assert got.headers["x-content-type-options"] == "nosniff"


def a_token(p: Person) -> str:
    from tests.conftest import token

    return f"Bearer {token(p.id, p.email)}"


def test_a_name_a_phone_has_encoded_is_read(a: Person) -> None:
    assert up(a, "biology%20notes.txt", PLAN)["name"] == "biology notes.txt"


def test_the_same_upload_twice_is_one_file(a: Person) -> None:
    key = {"Idempotency-Key": "upload-number-1"}
    for _ in range(2):
        a.call("POST", "/files", files={"file": ("a.txt", b"hello")}, headers=key)
    assert len(a.get("/files")) == 1


def test_what_cannot_be_read_is_said(a: Person) -> None:
    assert "keys" in up(a, ".env", b"SECRET=1", 422)["error"]["message"]
    assert "4 MB" in up(a, "big.txt", b"x" * 4_000_001, 422)["error"]["message"]
    up(a, "empty.txt", b"", 422)


def test_attached_words_reach_the_model_and_secrets_do_not(a: Person, fake: FakeProvider) -> None:
    made = up(a, "plan.txt", PLAN + b" The wifi password is hunter2abc.")
    fake.script({"reply": "The launch is on 4 March."})
    out = a.say("When is it?", file_ids=[made["id"]])
    assert "Rafi brings the banner" in fake.prompts[-1]
    assert "WHAT THEY ATTACHED" in fake.prompts[-1]
    assert "hunter2abc" not in fake.prompts[-1]
    assert [f["name"] for f in out["user_message"]["files"]] == ["plan.txt"]
    # Later it's known by name, and no longer sent in full.
    fake.script({"reply": "Yes."})
    a.say("do you still have that file somewhere?")
    assert "F1 plan.txt (theirs" in fake.prompts[-1]
    assert "banner" not in fake.prompts[-1]


def test_a_picture_is_shown_and_read_once_for_later(
    a: Person, fake: FakeProvider, sql: psycopg.Connection[Any]
) -> None:
    made = up(a, "board.png", PNG)
    assert made["state"] == "waiting"
    fake.script({"reply": "A circuit board."})
    a.say("What component is this?", file_ids=[made["id"]])
    assert [x.mime for x in fake.media] == ["image/png"]
    fake.script({"what": "A circuit board with a relay", "text": "SRD-05VDC"})
    worker.run_due()
    now = a.get(f"/files/{made['id']}")
    assert (now["state"], now["note"]) == ("ready", "A circuit board with a relay")
    assert a.get("/files?q=SRD-05VDC")[0]["id"] == made["id"]
    left = sql.execute("select count(*) as n from file_chunks where embedding is null").fetchone()
    assert left and left["n"] == 0


def test_a_private_file_stays_with_its_owner(
    a: Person, fake: FakeProvider, sql: psycopg.Connection[Any]
) -> None:
    made = up(a, "diary.txt", b"I told nobody about the llama.", private="true")
    fake.script({"reply": "It's private, so I didn't look."})
    a.say("What does it say?", file_ids=[made["id"]])
    worker.run_due()
    assert not any("llama" in x for x in [*fake.prompts, *fake.embedded])
    assert "llama" in a.get(f"/files/{made['id']}/text")["text"]
    # Making one private takes back what was worked out about it.
    other = up(a, "plan.txt", PLAN)
    worker.run_due()
    a.patch(f"/files/{other['id']}", {"private": True})
    row = sql.execute(
        "select count(embedding) as n from file_chunks where file_id = %s", (other["id"],)
    ).fetchone()
    assert row and row["n"] == 0


def test_when_nobody_can_look_it_is_tried_later(a: Person, fake: FakeProvider) -> None:
    made = up(a, "board.png", PNG)
    fake.script(*[gateway.TemporaryError("down")] * 8)
    assert worker.run_due()["failed"] >= 1
    assert a.get(f"/files/{made['id']}")["state"] == "waiting"


def test_deleted_can_come_back_and_a_glance_leaves_by_itself(
    a: Person, sql: psycopg.Connection[Any]
) -> None:
    made = up(a, "plan.txt", PLAN)
    gone = a.delete(f"/files/{made['id']}")
    a.get(f"/files/{made['id']}", expect=404)
    a.post(f"/activity/{gone['activity_id']}/undo")
    assert a.get(f"/files/{made['id']}")["name"] == "plan.txt"
    look = up(a, "screen.png", PNG, glance="true")
    assert look["expires_at"] and look["source"] == "capture"
    assert [f["name"] for f in a.get("/files")] == ["plan.txt"]


def test_a_stranger_gets_nothing(a: Person, b: Person) -> None:
    made = up(a, "plan.txt", PLAN)["id"]
    for path in ("", "/text", "/content"):
        b.get(f"/files/{made}{path}", expect=404)
    b.patch(f"/files/{made}", {"name": "x"}, expect=404)
    b.delete(f"/files/{made}", expect=404)
    b.call(
        "POST",
        "/chat",
        404,
        json={
            "text": "read it",
            "client_message_id": "6f1c0a52-5b0f-4c39-9f0c-0d7b8a1f2c11",
            "file_ids": [made],
        },
    )
    project = a.post("/projects", {"title": "Launch"})["id"]
    up(b, "x.txt", b"x", 404, project_id=project)


def test_a_renamed_file_keeps_its_ending(a: Person) -> None:
    made = up(a, "plan.docx", documents.write("docx", "plan", "Hello"))
    assert a.patch(f"/files/{made['id']}", {"name": "Launch plan"})["name"] == "Launch plan.docx"
