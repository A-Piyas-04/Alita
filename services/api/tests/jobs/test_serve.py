"""The worker of a server that is always on."""

from __future__ import annotations

from threading import Event

import pytest

from app.jobs import serve, worker


def test_it_goes_on_after_trouble_and_stops_when_told(monkeypatch: pytest.MonkeyPatch) -> None:
    looks: list[str] = []
    stop = Event()

    def run_due() -> dict[str, int]:
        looks.append("look")
        if len(looks) == 1:
            raise ConnectionError("the database is restarting")
        stop.set()
        return {}

    monkeypatch.setattr(serve, "EVERY", 0.0)
    monkeypatch.setattr(worker, "repair", lambda: looks.append("repair") or 0)
    monkeypatch.setattr(worker, "run_due", run_due)
    looks.clear()
    serve.run(stop)
    assert looks.count("repair") == 1 and looks.count("look") >= 1
    assert stop.is_set()
