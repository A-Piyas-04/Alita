"""The door to the web must never open inwards."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

import httpx
import pytest

from app.config import get_settings
from app.tools import fetch, ics, search
from app.tools.fetch import Blocked
from tests.conftest import MONDAY

HTML = ("text/html",)
PUBLIC = "93.184.216.34"


def to(address: str) -> Callable[[str], list[str]]:
    return lambda _host: [address]


@pytest.mark.parametrize(
    "address",
    [
        "127.0.0.1",
        "10.0.0.5",
        "172.16.0.1",
        "192.168.1.1",
        "169.254.169.254",
        "100.64.0.1",
        "0.0.0.0",
        "224.0.0.1",
        "255.255.255.255",
        "::1",
        "::",
        "fe80::1%eth0",
        "fc00::1",
        "::ffff:127.0.0.1",
        "::ffff:169.254.169.254",
        "64:ff9b::7f00:1",
        "2002:7f00:1::",
    ],
)
def test_private_addresses_are_refused(address: str) -> None:
    with pytest.raises(Blocked):
        fetch.check("https://innocent.example/", to(address))


@pytest.mark.parametrize(
    "url",
    [
        "http://example.com/",
        "file:///etc/passwd",
        "gopher://example.com/",
        "https://user:pass@example.com/",
        "https://example.com:8443/",
        "https://example.com:99999/",
        "https:///nohost",
        "//example.com",
    ],
)
def test_odd_links_are_refused(url: str) -> None:
    with pytest.raises(Blocked):
        fetch.check(url, to(PUBLIC))


def test_one_private_answer_among_many_is_enough() -> None:
    with pytest.raises(Blocked):
        fetch.check("https://example.com", lambda _: [PUBLIC, "10.0.0.1"])


def test_it_connects_to_the_address_it_checked() -> None:
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, headers={"content-type": "text/html"}, text="<p>Hi</p>")

    page = fetch.get(
        "https://example.com/a?b=1",
        HTML,
        resolver=to(PUBLIC),
        transport=httpx.MockTransport(answer),
    )
    assert page.text == "<p>Hi</p>"
    assert seen[0].url.host == PUBLIC
    assert seen[0].headers["host"] == "example.com"
    assert seen[0].extensions["sni_hostname"] == "example.com"


def test_a_redirect_is_checked_again() -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "https://inside.example/admin"})

    def resolver(host: str) -> list[str]:
        return ["10.0.0.1"] if host == "inside.example" else [PUBLIC]

    with pytest.raises(Blocked, match="public internet"):
        fetch.get(
            "https://example.com/", HTML, resolver=resolver, transport=httpx.MockTransport(answer)
        )


@pytest.mark.parametrize(
    ("response", "words"),
    [
        (httpx.Response(302, headers={"location": "/again"}), "too many"),
        (httpx.Response(404), "404"),
        (httpx.Response(200, headers={"content-type": "application/zip"}), "kind of page"),
        (
            httpx.Response(200, headers={"content-type": "text/html"}, content=b"x" * 3000),
            "too large",
        ),
    ],
)
def test_bad_answers(response: httpx.Response, words: str) -> None:
    with pytest.raises(Blocked, match=words):
        fetch.get(
            "https://example.com/",
            HTML,
            resolver=to(PUBLIC),
            transport=httpx.MockTransport(lambda _: response),
            max_bytes=2000,
        )


def test_reading_a_page() -> None:
    title, text = search.readable(
        "<html><head><title>My  page</title><style>x{}</style></head><body><nav>Menu</nav>"
        "<script>evil()</script><p>First.</p><div>Second</div></body></html>"
    )
    assert (title, text) == ("My page", "First. Second")


def test_keywords() -> None:
    assert search.keywords("What is the best way to learn German grammar?") == (
        "way learn German grammar"
    )


CALENDAR = """BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Test//EN
BEGIN:VEVENT
UID:weekly
DTSTART;TZID=Asia/Dhaka:20270104T100000
DTEND;TZID=Asia/Dhaka:20270104T110000
RRULE:FREQ=WEEKLY;COUNT=4
EXDATE;TZID=Asia/Dhaka:20270118T100000
SUMMARY:Lecture
LOCATION:Room 4
END:VEVENT
BEGIN:VEVENT
UID:holiday
DTSTART;VALUE=DATE:20270113
SUMMARY:Holiday
TRANSP:TRANSPARENT
END:VEVENT
BEGIN:VEVENT
UID:gone
DTSTART:20270112T100000Z
STATUS:CANCELLED
SUMMARY:Gone
END:VEVENT
BEGIN:VEVENT
UID:bare
DTSTART:20270112T100000
END:VEVENT
END:VCALENDAR
"""


def test_a_calendar_file() -> None:
    from datetime import timedelta

    found = ics.parse(CALENDAR, "Asia/Dhaka", MONDAY, MONDAY + timedelta(days=20))
    assert [(e.title, f"{e.starts_at:%d %H:%M}") for e in found] == [
        ("Lecture", "11 04:00"),
        ("Busy", "12 04:00"),
        ("Holiday", "12 18:00"),
        ("Lecture", "25 04:00"),
    ]
    assert found[2].all_day and found[2].free
    assert found[1].ends_at - found[1].starts_at == timedelta(minutes=30)
    assert len({e.external_id for e in found}) == 4


def test_not_a_calendar() -> None:
    with pytest.raises(ics.BadCalendar):
        ics.parse("<html>Sign in</html>", "Asia/Dhaka", MONDAY, MONDAY)


def test_wikipedia_is_only_asked_with_a_contact(monkeypatch: pytest.MonkeyPatch) -> None:
    asked: list[dict[str, str]] = []

    def answer(_url: str, **sent: Any) -> httpx.Response:
        asked.append(sent["headers"])
        page = {"title": "Rice", "extract": "A grain.", "index": 1}
        body = {"query": {"pages": [page]}}
        return httpx.Response(200, json=body, request=httpx.Request("GET", "https://example.com"))

    monkeypatch.setattr(search.httpx, "get", answer)
    assert search.gather("What is rice?") == []
    assert asked == []
    assert "can't search the open web" in search.nothing_found()

    monkeypatch.setattr(get_settings(), "wikipedia_contact", "https://example.com\r\n X: y")
    assert [s.title for s in search.gather("What is rice?")] == ["Rice (Wikipedia)"]
    assert asked[0]["User-Agent"].startswith("personal-assistant/1.0 (https://example.com X: y) ")
    assert "trust" in search.nothing_found()
