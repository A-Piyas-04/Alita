"""Hands on a phone or computer: only what is allowed there, only while it's there, only once."""

from __future__ import annotations

import threading
import time
from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest

from app.ai.fake import FakeProvider
from app.jobs import worker
from app.services import clock, devices
from tests.api.test_doing import use
from tests.conftest import MONDAY, Person

PHONE, PC = str(uuid4()), str(uuid4())


def phone(p: Person, *can: str) -> None:
    p.call(
        "PUT", f"/devices/{PHONE}/hands", json={"platform": "android", "name": "Pixel", "can": can}
    )


def pc(p: Person, *can: str) -> None:
    offers = {"apps": ["VS Code"], "folders": ["Thesis"], "scripts": ["Backup"]}
    body = {"platform": "desktop", "name": "Study PC", "can": can, "offers": offers}
    p.call("PUT", f"/devices/{PC}/hands", json=body)


def say(p: Person, text: str, on: str = PHONE, **more: Any) -> Any:
    where = {"device": "android" if on == PHONE else "desktop", "device_id": on}
    return p.say(text, where=where, **more)


def take(p: Person, on: str = PHONE) -> Any:
    return p.post(f"/devices/{on}/take", {})


def last(p: Person) -> Any:
    return p.get("/actions")[0]


def test_done_on_the_device_once_and_the_card_tells_how_it_went(
    a: Person, fake: FakeProvider
) -> None:
    phone(a, "device.open_app", "device.alarm", "made.up")
    fake.script({"reply": "Opening Spotify.", "use": [use("device.open_app", app="Spotify")]})
    out = say(a, "open Spotify")
    assert "device.open_app(app" in fake.prompts[0]
    assert "Pixel (android, the one" in fake.prompts[0]
    assert "device.timer" not in fake.prompts[0]  # not switched on there
    card = out["reply"]["cards"][0]
    assert (card["type"], card["title"], card["state"]) == ("action", "Open Spotify", "working")
    [job] = take(a)
    assert (job["tool"], job["args"]) == ("device.open_app", {"app": "Spotify"})
    assert take(a) == []
    done = {"id": job["id"], "ok": True, "words": "Opened Spotify"}
    a.post(f"/devices/{PHONE}/report", done)
    assert (last(a)["status"], last(a)["result"]) == ("done", "Opened Spotify")
    a.call("POST", f"/devices/{PHONE}/report", 404, json=done)


def test_a_device_that_is_away_is_not_offered_and_too_late_is_too_late(
    a: Person, fake: FakeProvider
) -> None:
    phone(a, "device.alarm")
    fake.script({"reply": "Setting it.", "use": [use("device.alarm", time="07:00")]})
    say(a, "wake me at seven")
    clock.freeze(MONDAY + timedelta(minutes=3))
    worker.run_due()
    assert last(a)["status"] == "failed" and "Open ALITA there" in last(a)["result"]
    assert take(a) == []
    clock.freeze(MONDAY + timedelta(minutes=30))
    fake.script({"reply": "None of your devices is there."})
    a.say("wake me at seven")
    assert "device.alarm" not in fake.prompts[-1]


def test_a_permission_taken_back_in_between_counts(a: Person, fake: FakeProvider) -> None:
    phone(a, "device.open_app")
    fake.script({"reply": "Opening it.", "use": [use("device.open_app", app="Maps")]})
    say(a, "open maps")
    a.call("PUT", "/tools/device.open_app", json={"level": "never"})
    assert take(a) == []
    assert last(a)["status"] == "failed"


def test_a_script_waits_for_a_tap(a: Person, fake: FakeProvider) -> None:
    pc(a, "computer.run")
    fake.script({"reply": "Shall I?", "use": [use("computer.run", script="Backup")]})
    chat = say(a, "run the backup", PC)["conversation_id"]
    assert "scripts: Backup" in fake.prompts[0] and take(a, PC) == []
    fake.script({"reply": "unused"})
    assert (
        "tapped it yourself" in say(a, "yes, do it", PC, conversation_id=chat)["reply"]["content"]
    )
    [asked] = a.get("/approvals?status=pending")["items"]
    a.post(f"/approvals/{asked['id']}/approve", {})
    [job] = take(a, PC)
    assert job["args"] == {"script": "Backup"}


def test_the_other_device_is_reached_by_name_or_kind(a: Person, fake: FakeProvider) -> None:
    phone(a, "device.continue")
    pc(a, "device.continue", "device.open_link")
    fake.script({"reply": "It's on your computer.", "use": [use("device.continue", on="computer")]})
    out = say(a, "let's go on at the computer")
    [job] = take(a, PC)
    assert job["args"]["conversation"] == out["conversation_id"]
    fake.script({"reply": "Hm.", "use": [use("device.open_link", url="file:///etc/passwd")]})
    say(a, "open that", PC)
    assert take(a, PC) == []


def test_looking_on_the_computer_while_she_thinks(
    a: Person, fake: FakeProvider, monkeypatch: pytest.MonkeyPatch
) -> None:
    pc(a, "computer.find")
    monkeypatch.setattr(devices, "LOOK_EVERY", 0.05)

    def computer() -> None:
        for _ in range(100):
            for job in take(a, PC):
                words = "Thesis/chapter-2.docx, changed yesterday"
                a.post(f"/devices/{PC}/report", {"id": job["id"], "ok": True, "words": words})
                return
            time.sleep(0.05)

    fake.script(
        {"reply": "Let me look.", "use": [use("computer.find", words="chapter")]},
        {"reply": "Chapter 2 is in Thesis."},
    )
    helper = threading.Thread(target=computer)
    helper.start()
    out = say(a, "where is my chapter two?", PC)
    helper.join()
    assert out["reply"]["content"] == "Chapter 2 is in Thesis."
    assert "chapter-2.docx" in fake.prompts[1]


def test_a_computer_that_does_not_answer(
    a: Person, fake: FakeProvider, monkeypatch: pytest.MonkeyPatch
) -> None:
    pc(a, "computer.find")
    monkeypatch.setattr(devices, "ANSWER_WITHIN", 0.2)
    fake.script(
        {"reply": "Let me look.", "use": [use("computer.find", words="chapter")]},
        {"reply": "Your computer didn't answer."},
    )
    say(a, "where is my chapter two?", PC)
    assert "didn't work" in fake.prompts[1]
    assert take(a, PC) == []


def test_somebody_else_has_no_say(a: Person, b: Person, fake: FakeProvider) -> None:
    phone(a, "device.open_app")
    fake.script({"reply": "Opening it.", "use": [use("device.open_app", app="Maps")]})
    say(a, "open maps")
    assert take(b) == [] and b.get("/devices") == []
    # Whoever signs in on the phone next takes it over, without what was meant for the other.
    phone(b, "device.open_app")
    assert take(b) == [] and a.get("/devices") == []
