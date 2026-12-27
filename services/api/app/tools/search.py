"""Finding things to read: Tavily with a key, otherwise Wikipedia plus the user's own links."""

from __future__ import annotations

import logging
import re
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any
from urllib.parse import quote

import httpx

from ..config import get_settings
from . import fetch

log = logging.getLogger("alita")
LINK = re.compile(r"https://[^\s<>\"')\]]+")
READABLE = ("text/html", "text/plain", "application/xhtml+xml")
MAX_PAGES = 5
STOP = {
    *("what", "which", "who", "when", "where", "why", "how", "the", "and", "are", "was", "does"),
    *("did", "can", "could", "should", "would", "find", "look", "out", "about", "for", "with"),
    *("best", "please", "tell", "search", "that", "this", "from", "into", "has", "have", "my"),
}


@dataclass(frozen=True, slots=True)
class Source:
    title: str
    url: str
    text: str
    limited: bool = False


class _Text(HTMLParser):
    SKIP = frozenset({"script", "style", "nav", "header", "footer", "noscript", "svg", "form"})

    def __init__(self) -> None:
        super().__init__()
        self.parts: list[str] = []
        self.title = ""
        self._skip = 0
        self._in_title = False

    def handle_starttag(self, tag: str, attrs: Any) -> None:
        if tag in self.SKIP:
            self._skip += 1
        self._in_title = tag == "title"

    def handle_endtag(self, tag: str) -> None:
        if tag in self.SKIP and self._skip:
            self._skip -= 1
        if tag == "title":
            self._in_title = False

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title += data
        elif not self._skip and data.strip():
            self.parts.append(data.strip())


def readable(html: str) -> tuple[str, str]:
    parser = _Text()
    parser.feed(html)
    return " ".join(parser.title.split()), " ".join(" ".join(parser.parts).split())


def gather(question: str) -> list[Source]:
    """Never raises: a source that can't be read is simply not a source."""
    mine = [s for url in LINK.findall(question)[:3] if (s := _page(url.rstrip(".,;")))]
    key = get_settings().tavily_api_key
    if key is not None:
        try:
            return (mine + _tavily(question, key.get_secret_value()))[:MAX_PAGES]
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            log.warning("search failed: %s", type(exc).__name__)
    return (mine + _wikipedia(LINK.sub(" ", question)))[:MAX_PAGES]


def _page(url: str) -> Source | None:
    try:
        page = fetch.get(url, READABLE)
    except fetch.Blocked:
        return None
    title, text = readable(page.text) if page.content_type != "text/plain" else ("", page.text)
    return Source(title or page.url, page.url, text, limited=True) if text else None


def _tavily(question: str, key: str) -> list[Source]:
    response = httpx.post(
        "https://api.tavily.com/search",
        headers={"Authorization": f"Bearer {key}"},
        json={"query": question[:400], "search_depth": "basic", "max_results": MAX_PAGES},
        timeout=15,
    )
    response.raise_for_status()
    return [
        Source(r["title"], r["url"], r["content"])
        for r in response.json()["results"]
        if r.get("content") and str(r.get("url", "")).startswith("https://")
    ]


def keywords(question: str) -> str:
    words = [w for w in re.findall(r"[\w'-]+", question) if len(w) > 2 and w.lower() not in STOP]
    return " ".join(words[:8]) or question[:80]


def _wikipedia(question: str) -> list[Source]:
    params: dict[str, Any] = {
        "action": "query",
        "format": "json",
        "formatversion": 2,
        "generator": "search",
        "gsrsearch": keywords(question),
        "gsrlimit": 3,
        "prop": "extracts",
        "explaintext": 1,
        "exlimit": "max",
        "exintro": 1,
    }
    try:
        response = httpx.get(
            "https://en.wikipedia.org/w/api.php",
            params=params,
            headers={"User-Agent": fetch.AGENT},
            timeout=10,
        )
        response.raise_for_status()
        pages = response.json().get("query", {}).get("pages", [])
    except (httpx.HTTPError, ValueError) as exc:
        log.warning("wikipedia failed: %s", type(exc).__name__)
        return []
    pages.sort(key=lambda p: p.get("index", 99))
    return [
        Source(
            f"{p['title']} (Wikipedia)",
            f"https://en.wikipedia.org/wiki/{quote(p['title'].replace(' ', '_'))}",
            p["extract"],
            limited=True,
        )
        for p in pages
        if p.get("extract")
    ]
