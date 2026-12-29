"""Looking things up: the web, scientific papers and technology news. No key needed."""

from __future__ import annotations

from datetime import timedelta
from typing import Any
from xml.etree import ElementTree

import httpx
from pydantic import Field

from ..tools import fetch, search
from .base import Args, Call, Out, Tool, ToolTrouble, clip

ATOM = {"a": "http://www.w3.org/2005/Atom"}
PAGE = 12_000


class Search(Args):
    question: str = Field(max_length=400, description="What to find out, as a full question")
    pages: int = Field(5, ge=1, le=10)


class Read(Args):
    url: str = Field(max_length=2000, description="An https link")


class Papers(Args):
    query: str = Field(max_length=300, description="Two to six keywords")
    since_year: int | None = Field(None, ge=1950, le=2100)
    count: int = Field(8, ge=1, le=20)


class News(Args):
    query: str = Field("", max_length=200, description="Empty: whatever people talk about most")
    days: int = Field(7, ge=1, le=60)
    count: int = Field(8, ge=1, le=20)


def _get(url: str, params: dict[str, Any], who: str) -> httpx.Response:
    try:
        r = httpx.get(url, params=params, headers={"User-Agent": fetch.AGENT}, timeout=20)
        r.raise_for_status()
    except httpx.HTTPError as exc:
        raise ToolTrouble(f"{who} didn't answer.", again=True) from exc
    return r


def _search(_: Call, a: Search) -> Out:
    pages = search.gather(a.question, a.pages)
    if not pages:
        raise ToolTrouble("I found no source I'd trust for that.")
    text = "\n\n".join(f"[{p.title}]({p.url})\n{clip(p.text, 5000)}" for p in pages)
    return Out(text, f"Read {len(pages)} source{'s' if len(pages) > 1 else ''}", foreign=True)


def _read(_: Call, a: Read) -> Out:
    try:
        page = fetch.get(
            a.url, (*search.READABLE, "application/rss+xml", "application/atom+xml", "text/xml")
        )
    except fetch.Blocked as exc:
        raise ToolTrouble(str(exc)) from exc
    plain = page.content_type == "text/plain"
    title, text = ("", page.text) if plain else search.readable(page.text)
    if not text.strip():
        raise ToolTrouble("There was nothing to read on that page.")
    said = f"Read {clip(title or a.url, 80)}"
    return Out(f"[{title or page.url}]({page.url})\n{clip(text, PAGE)}", said, page.url, None, True)


def _arxiv(a: Papers) -> list[dict[str, str]]:
    words = [w for w in a.query.replace('"', " ").split() if w.isalnum() or "-" in w][:8]
    query = " AND ".join(f"all:{w}" for w in words)
    if a.since_year:
        query += f" AND submittedDate:[{a.since_year}01010000 TO 210012312359]"
    r = _get(
        "https://export.arxiv.org/api/query",
        {"search_query": query, "max_results": a.count, "sortBy": "relevance"},
        "arXiv",
    )
    try:
        feed = ElementTree.fromstring(r.content)
    except ElementTree.ParseError as exc:
        raise ToolTrouble("arXiv sent something I couldn't read.", again=True) from exc
    out = []
    for e in feed.findall("a:entry", ATOM):
        names = [n.text or "" for n in e.findall("a:author/a:name", ATOM)]
        out.append(
            {
                "title": " ".join((e.findtext("a:title", "", ATOM)).split()),
                "who": ", ".join(names[:3]) + (" et al." if len(names) > 3 else ""),
                "year": e.findtext("a:published", "", ATOM)[:4],
                "url": e.findtext("a:id", "", ATOM).replace("http://", "https://"),
                "about": " ".join(e.findtext("a:summary", "", ATOM).split()),
                "from": "arXiv, not peer reviewed there",
            }
        )
    return out


def _pmc(a: Papers) -> list[dict[str, str]]:
    query = a.query + (
        f" AND FIRST_PDATE:[{a.since_year}-01-01 TO 2100-01-01]" if a.since_year else ""
    )
    r = _get(
        "https://www.ebi.ac.uk/europepmc/webservices/rest/search",
        {"query": query, "format": "json", "pageSize": a.count, "resultType": "core"},
        "Europe PMC",
    )
    out = []
    for p in r.json().get("resultList", {}).get("result", []):
        doi = p.get("doi")
        out.append(
            {
                "title": str(p.get("title", "")).rstrip("."),
                "who": clip(str(p.get("authorString", "")), 90),
                "year": str(p.get("pubYear", "")),
                "url": f"https://doi.org/{doi}"
                if doi
                else f"https://europepmc.org/article/{p.get('source')}/{p.get('id')}",
                "about": search.readable(str(p.get("abstractText", "")))[1],
                "from": "a preprint" if p.get("source") == "PPR" else "Europe PMC",
            }
        )
    return out


def _papers(_: Call, a: Papers) -> Out:
    """Two archives, taking turns, so neither fills the list alone. One of them is enough."""
    lists, trouble = [], None
    for archive in (_arxiv, _pmc):
        try:
            lists.append(archive(a))
        except ToolTrouble as exc:
            trouble = exc
    if not lists and trouble:
        raise trouble
    seen: set[str] = set()
    papers = []
    for i in range(a.count):
        for found in lists:
            if i < len(found) and found[i]["title"].lower() not in seen:
                seen.add(found[i]["title"].lower())
                papers.append(found[i])
    papers = papers[: a.count]
    if not papers:
        raise ToolTrouble("No papers match that. Fewer or other words may find some.")
    text = "\n\n".join(
        f"[{p['title']}]({p['url']})\n{p['who']}, {p['year']} ({p['from']})\n"
        f"{clip(p['about'], 1800)}"
        for p in papers
    )
    return Out(text, f"Found {len(papers)} papers", foreign=True)


def _news(call: Call, a: News) -> Out:
    since = int((call.now - timedelta(days=a.days)).timestamp())
    params = {
        "query": a.query,
        "tags": "story",
        "hitsPerPage": a.count,
        "numericFilters": f"created_at_i>{since},points>{5 if a.query else 100}",
    }
    hits = _get("https://hn.algolia.com/api/v1/search", params, "The news search").json()["hits"]
    lines = [
        f"[{h['title']}]({h.get('url') or 'https://news.ycombinator.com/item?id=' + h['objectID']})"
        f" {str(h.get('created_at', ''))[:10]}, {h.get('points', 0)} points"
        for h in hits
        if h.get("title")
    ]
    if not lines:
        return Out("Nothing new was found.", "Found nothing new")
    return Out("\n".join(lines), f"Found {len(lines)} stories", foreign=True)


TOOLS = (
    Tool(
        "web.search",
        "Searching the web",
        "Finds and reads web pages about a question",
        "read",
        Search,
        _search,
    ),
    Tool("web.read", "Reading a page", "Reads one web page or feed", "read", Read, _read),
    Tool(
        "papers.search",
        "Looking through papers",
        "Finds scientific papers with their abstracts, in arXiv and Europe PMC",
        "read",
        Papers,
        _papers,
    ),
    Tool(
        "news.search",
        "Going through the news",
        "Finds recent technology news people talk about",
        "read",
        News,
        _news,
    ),
)
