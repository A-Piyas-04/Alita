"""An ordinary week with more than one job in it, through the API."""

from __future__ import annotations

from typing import Any

from tests.conftest import Person, dhaka

SUN_TO_THU = [1, 2, 3, 4, 7]


def job(a: Person, title: str, starts: str, ends: str, days: list[int] | None = None) -> str:
    role = a.post("/responsibilities", {"title": title})["id"]
    a.post(
        "/rhythms",
        {
            "title": title,
            "responsibility_id": role,
            "days": days or SUN_TO_THU,
            "starts": starts,
            "ends": ends,
            "takes": "own",
        },
    )
    return str(role)


def planned(a: Person) -> dict[str, list[str]]:
    """Which local hours each task got."""
    proposal = a.post("/planner/replan", {"scope": "week"})
    out: dict[str, list[str]] = {}
    for x in proposal["add"]:
        out.setdefault(x["title"], []).append(x["starts_at"])
    return out


def test_two_jobs_do_not_mix(a: Person) -> None:
    bank, shop = job(a, "Bank", "09:00", "17:00"), job(a, "Shop", "18:00", "20:00", [1, 4, 6])
    a.post("/tasks", {"title": "Ledger", "responsibility_id": bank, "estimate_minutes": 60})
    a.post("/tasks", {"title": "Stock", "responsibility_id": shop, "estimate_minutes": 60})
    assert planned(a) == {"Ledger": ["2027-01-11T03:00:00Z"], "Stock": ["2027-01-11T12:00:00Z"]}
    week = a.get("/life")["rhythms"]
    assert [(r["title"], r["starts"], r["takes"], r["source"]) for r in week] == [
        ("Bank", "09:00:00", "own", "user"),
        ("Shop", "18:00:00", "own", "user"),
    ]


def test_a_task_takes_the_role_of_its_project_or_the_only_one_there_is(a: Person) -> None:
    role = job(a, "Shop", "18:00", "20:00")
    a.post("/tasks", {"title": "Stock", "estimate_minutes": 60})
    assert planned(a) == {"Stock": ["2027-01-11T12:00:00Z"]}, "one job: that's what it is for"
    job(a, "Bank", "09:00", "17:00")
    project = a.post("/projects", {"title": "Webshop", "responsibility_id": role})["id"]
    a.post("/tasks", {"title": "Photos", "project_id": project, "estimate_minutes": 60})
    assert planned(a)["Photos"][0].startswith("2027-01-11T12:"), "inside the shop's hours"


def test_leaving_a_job_gives_its_hours_back(a: Person) -> None:
    role = job(a, "Bank", "09:00", "17:00")
    a.post(
        "/rhythms",
        {"title": "Evenings", "days": SUN_TO_THU, "starts": "20:00", "ends": "22:00"},
    )
    a.post("/tasks", {"title": "Novel", "area_id": _area(a, "Personal projects")})
    a.post("/tasks", {"title": "Ledger", "responsibility_id": role, "estimate_minutes": 60})
    gone = a.call("DELETE", f"/responsibilities/{role}?forever=true")
    assert [r["title"] for r in a.get("/life")["rhythms"]] == ["Evenings"]
    a.post(f"/activity/{gone['activity_id']}/undo")
    life = a.get("/life")
    assert [r["title"] for r in life["rhythms"]] == ["Bank", "Evenings"]
    task = next(t for t in a.get("/tasks")["items"] if t["title"] == "Ledger")
    assert task["responsibility_id"] == role


def _area(a: Person, name: str) -> Any:
    return next(x["id"] for x in a.get("/areas") if x["name"].lower() == name.lower())


def test_changing_a_time_is_shown_in_words_and_can_be_undone(a: Person) -> None:
    job(a, "Bank", "09:00", "17:00")
    rhythm = a.get("/rhythms")[0]["id"]
    a.patch(f"/rhythms/{rhythm}", {"starts": "10:00", "days": [1, 2, 3]})
    entry = a.get("/activity")["items"][0]
    assert entry["changes"] == [
        {"label": "Days", "before": "Sun to Thu", "after": "Mon to Wed"},
        {"label": "From", "before": "09:00", "after": "10:00"},
    ]
    a.post(f"/activity/{entry['id']}/undo")
    assert a.get("/rhythms")[0]["starts"] == "09:00:00"


def test_hours_can_name_their_job_and_a_new_job_is_added(a: Person) -> None:
    base = {"days": [1], "starts": "09:00", "ends": "10:00", "takes": "own"}
    first = a.post("/rhythms", {**base, "title": "Mornings", "role": "Bakery"})
    second = a.post("/rhythms", {**base, "title": "Evenings", "role": "bakery", "starts": "08:00"})
    [role] = a.get("/life")["responsibilities"]
    assert role["title"] == "Bakery"
    assert first["responsibility_id"] == second["responsibility_id"] == role["id"]
    free = a.patch(f"/rhythms/{first['id']}", {"takes": "none"})
    assert free["responsibility_id"] is None, "free time belongs to no job"
    moved = a.patch(f"/rhythms/{second['id']}", {"role": "Shop"})
    assert moved["responsibility_id"] not in (None, role["id"])


def test_what_cannot_be_a_week_is_refused_in_words(a: Person, b: Person) -> None:
    base = {"title": "x", "days": [1], "starts": "09:00", "ends": "10:00"}
    same = a.post("/rhythms", {**base, "ends": "09:00"}, expect=422)
    assert "different time" in same["error"]["message"]
    no_role = a.post("/rhythms", {**base, "takes": "own"}, expect=422)
    assert "Say which job" in no_role["error"]["message"]
    role = b.post("/responsibilities", {"title": "Theirs"})["id"]
    a.post("/rhythms", {**base, "takes": "own", "responsibility_id": role}, expect=404)
    a.post("/rhythms", {**base, "days": [8]}, expect=422)
    kept = a.post("/rhythms", {**base, "takes": "none"})["id"]
    b.patch(f"/rhythms/{kept}", {"title": "y"}, expect=404)
    b.delete(f"/rhythms/{kept}", expect=404)
    assert b.get("/rhythms") == []


def test_she_sees_the_week_and_knows_when_she_does_not(a: Person, fake: Any) -> None:
    a.say("Hi")
    assert "Not known yet" in fake.prompts[-1]
    job(a, "Bank", "09:00", "17:00")
    a.post(
        "/rhythms",
        {"title": "Family", "days": [5], "starts": "10:00", "ends": "22:00"} | {"takes": "none"},
    )
    a.say("Hi again")
    assert "K1 | Sun to Thu 09:00-17:00 | Bank | only for R1" in fake.prompts[-1]
    assert "Fri 10:00-22:00 | Family | kept free, never planned" in fake.prompts[-1]
    assert dhaka(11, 9)[:10] in fake.prompts[-1]
