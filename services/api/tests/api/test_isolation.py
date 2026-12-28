"""Two users, one database. Neither may see, change or even point at the other's rows."""

from __future__ import annotations

from typing import Any

import psycopg
import pytest

from tests.conftest import Person, dhaka

THINGS: list[tuple[str, dict[str, Any], dict[str, Any]]] = [
    ("/areas", {"name": "Chess"}, {"name": "x"}),
    ("/responsibilities", {"title": "Intern"}, {"title": "x"}),
    ("/rhythms", {"title": "Evenings"}, {"title": "x"}),
    ("/goals", {"title": "Run 10k"}, {"title": "x"}),
    ("/projects", {"title": "Thesis"}, {"title": "x"}),
    ("/people", {"name": "Rafi"}, {"name": "x"}),
    ("/habits", {"title": "Read"}, {"title": "x"}),
    ("/tasks", {"title": "Backend"}, {"title": "x"}),
    (
        "/events",
        {"title": "Demo", "starts_at": dhaka(12, 10), "ends_at": dhaka(12, 11)},
        {"title": "x"},
    ),
    ("/commitments", {"title": "Feature"}, {"title": "x"}),
    ("/decisions", {"title": "Which job"}, {"title": "x"}),
    ("/memories", {"content": "Likes tea"}, {"content": "x"}),
]


def _list(p: Person, path: str) -> list[Any]:
    query = f"?from={dhaka(1, 0)}&to={dhaka(30, 0)}".replace("+", "%2B")
    out = p.get(path + query if path == "/events" else path)
    return list(out["items"] if isinstance(out, dict) else out)


@pytest.mark.parametrize(("path", "body", "patch"), THINGS, ids=[t[0] for t in THINGS])
def test_a_stranger_finds_nothing(
    a: Person, b: Person, path: str, body: dict[str, Any], patch: dict[str, Any]
) -> None:
    mine = a.post(path, body)["id"]
    assert mine in [x["id"] for x in _list(a, path)]
    assert mine not in [x["id"] for x in _list(b, path)]
    b.patch(f"{path}/{mine}", patch, expect=404)
    if path in ("/tasks", "/events", "/memories"):
        assert a.get(f"{path}/{mine}")["id"] == mine
        b.get(f"{path}/{mine}", expect=404)
    if path not in ("/commitments", "/decisions"):
        b.delete(f"{path}/{mine}", expect=404)
    assert mine in [x["id"] for x in _list(a, path)]


def test_ids_in_a_body_must_be_yours(a: Person, b: Person) -> None:
    area = next(x for x in a.get("/areas"))["id"]
    task = a.post("/tasks", {"title": "Mine"})["id"]
    person = a.post("/people", {"name": "Rafi"})["id"]
    b.post("/tasks", {"title": "Hack", "area_id": area}, expect=404)
    own = b.post("/tasks", {"title": "Own"})["id"]
    b.patch(f"/tasks/{own}", {"area_id": area}, expect=404)
    b.call("PUT", f"/tasks/{own}/dependencies", expect=404, json={"depends_on": [task]})
    b.post("/commitments", {"title": "x", "person_id": person}, expect=404)
    event = {"title": "x", "starts_at": dhaka(12, 10), "ends_at": dhaka(12, 11)}
    b.post("/events", {**event, "person_ids": [person]}, expect=404)
    b.post("/memories", {"content": "x", "person_id": person}, expect=404)
    b.post("/blocks", {"task_id": task, "starts_at": dhaka(12, 10)}, expect=404)


def test_everything_else_is_closed_too(a: Person, b: Person) -> None:
    task = a.post("/tasks", {"title": "Mine"})["id"]
    activity = a.get("/activity")["items"][0]["id"]
    b.post(f"/activity/{activity}/undo", expect=404)
    for action in ("complete", "recover"):
        b.post(f"/tasks/{task}/{action}", expect=404)
    b.get(f"/tasks/{task}", expect=404)
    assert b.get("/activity")["items"] == []
    assert b.get("/export")["tasks"] == []


def test_leaving_takes_everything(a: Person, b: Person, sql: psycopg.Connection[Any]) -> None:
    a.post("/tasks", {"title": "Mine"})
    kept = b.post("/tasks", {"title": "Theirs"})["id"]
    a.delete("/me", expect=422)
    a.delete("/me?confirm=delete%20everything")
    a.get("/today", expect=401)
    left = sql.execute("select id::text from tasks").fetchall()
    assert left == [{"id": kept}]
    gone = sql.execute("select count(*) as n from auth.users where id = %s", (a.id,)).fetchone()
    assert gone == {"n": 0}
