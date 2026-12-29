"""GitHub, with a token the user made for the repositories they choose."""

from __future__ import annotations

import base64
from typing import Any
from urllib.parse import quote

import httpx
from pydantic import Field

from .. import crypto
from ..tools import fetch
from .base import Args, Call, Out, Tool, ToolTrouble, clip

API = "https://api.github.com"
VERSION = "2026-03-10"
REPO = Field(
    max_length=140,
    pattern=r"^[\w.-]+(?:/[\w.-]+)?$",
    description="owner/name, or only the name of one of theirs",
)
# What tells how a project is built and shipped.
TELLING = (
    *("package.json", "pyproject.toml", "requirements.txt", "go.mod", "Cargo.toml", "pom.xml"),
    *("build.gradle", "composer.json", "Gemfile", "Dockerfile", "docker-compose.yml"),
    *("compose.yml", "compose.yaml", "vercel.json", "fly.toml", "render.yaml", "netlify.toml"),
    *("Procfile", "turbo.json", "pnpm-workspace.yaml", ".env.example", "prisma/schema.prisma"),
)


class Empty(Args):
    pass


class Repo(Args):
    repo: str = REPO


class Issues(Args):
    repo: str | None = Field(None, max_length=140, description="Empty: everything assigned to them")


class ReadFile(Args):
    repo: str = REPO
    path: str = Field(max_length=500)


class Changes(Args):
    repo: str = REPO
    branch: str | None = Field(None, max_length=200, description="Compared with the main one")


class NewIssue(Args):
    repo: str = REPO
    title: str = Field(max_length=250)
    body: str = Field("", max_length=20_000, description="Markdown")


class Comment(Args):
    repo: str = REPO
    number: int = Field(ge=1)
    body: str = Field(min_length=1, max_length=20_000, description="Markdown")


def client(token: str) -> httpx.Client:
    return httpx.Client(
        base_url=API,
        timeout=20,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": VERSION,
            "User-Agent": fetch.AGENT,
        },
    )


def _open(call: Call) -> httpx.Client:
    from ..services import connections

    with call.tx() as tx:
        row = connections.load(tx, "github")
    if row is None or row["status"] != "connected":
        raise ToolTrouble("GitHub isn't connected.")
    return client(crypto.unseal(row["credentials_enc"]))


def ask(http: httpx.Client, method: str, path: str, **kwargs: Any) -> Any:
    try:
        r = http.request(method, path, **kwargs)
    except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
        raise ToolTrouble("GitHub can't be reached.", again=True) from exc
    except httpx.HTTPError as exc:
        raise ToolTrouble(
            "GitHub stopped answering.", again=method == "GET", unsure=method != "GET"
        ) from exc
    if r.status_code == 401:
        raise ToolTrouble("GitHub no longer takes the token. Connect it again in Settings.")
    if r.status_code in (403, 429):
        if r.headers.get("x-ratelimit-remaining") == "0" or r.status_code == 429:
            raise ToolTrouble("GitHub wants me to wait a little.", again=True)
        raise ToolTrouble("The GitHub token doesn't allow that.")
    if r.status_code == 404:
        raise ToolTrouble("I can't find that on GitHub, or the token can't see it.")
    if r.status_code >= 500:
        raise ToolTrouble("GitHub has trouble.", again=method == "GET", unsure=method != "GET")
    if r.status_code >= 400:
        raise ToolTrouble("GitHub refused that.")
    return r.json()


def _repo(http: httpx.Client, name: str) -> str:
    if "/" in name:
        return name
    mine = ask(http, "GET", "/user/repos", params={"sort": "pushed", "per_page": 100})
    for r in mine:
        if r["name"].lower() == name.lower():
            return str(r["full_name"])
    raise ToolTrouble(f"I don't see a repository called {name}.")


def _projects(call: Call, _: Empty) -> Out:
    with _open(call) as http:
        repos = ask(http, "GET", "/user/repos", params={"sort": "pushed", "per_page": 30})
    lines = [
        f"- {r['full_name']} ({r.get('language') or 'no code yet'}, last pushed "
        f"{str(r.get('pushed_at'))[:10]}): {clip(r.get('description') or '', 120)}"
        for r in repos
    ]
    return Out("\n".join(lines) or "No repositories.", f"Saw {len(repos)} repositories")


def _overview(call: Call, a: Repo) -> Out:
    with _open(call) as http:
        name = _repo(http, a.repo)
        about = ask(http, "GET", f"/repos/{name}")
        branch = quote(about["default_branch"], safe="")
        tree = ask(http, "GET", f"/repos/{name}/git/trees/{branch}", params={"recursive": "1"})
        paths = [t["path"] for t in tree.get("tree", []) if t.get("type") == "blob"]
        telling = [p for p in paths if p in TELLING or p.split("/")[-1] in TELLING][:8]
        readme = next((p for p in paths if p.lower().startswith("readme")), None)
        parts = [_content(http, name, p, 2500) for p in ([readme] if readme else []) + telling]
    top = sorted({p.split("/")[0] + ("/" if "/" in p else "") for p in paths})
    text = (
        f"{name}: {about.get('description') or 'no description'}\nMain branch "
        f"{about['default_branch']}, {len(paths)} files, {about.get('open_issues_count', 0)} open "
        f"issues\nAt the top: {', '.join(top[:60])}\n\n" + "\n\n".join(parts)
    )
    return Out(text, f"Looked through {name}", about.get("html_url"), None, True)


def _content(http: httpx.Client, repo: str, path: str, limit: int) -> str:
    file = ask(http, "GET", f"/repos/{repo}/contents/{quote(path)}")
    if isinstance(file, list):
        return f"[{path}/]\n" + "\n".join(x["name"] for x in file)
    if file.get("encoding") != "base64":
        return f"[{path}]\n(too large to read)"
    text = base64.b64decode(file["content"]).decode("utf-8", "replace")
    return f"[{path}]\n{clip(text, limit)}"


def _file(call: Call, a: ReadFile) -> Out:
    with _open(call) as http:
        text = _content(http, _repo(http, a.repo), a.path.strip("/"), 30_000)
    return Out(text, f"Read {a.path}", foreign=True)


def _issues(call: Call, a: Issues) -> Out:
    with _open(call) as http:
        if a.repo:
            path = f"/repos/{_repo(http, a.repo)}/issues"
            found = ask(http, "GET", path, params={"state": "open", "per_page": 30})
        else:
            found = ask(http, "GET", "/issues", params={"filter": "assigned", "per_page": 30})
    lines = []
    for i in found:
        where = (i.get("repository") or {}).get("full_name") or a.repo
        kind = "pull request" if i.get("pull_request") else "issue"
        labels = ", ".join(x["name"] for x in i.get("labels", []) if isinstance(x, dict))
        lines.append(
            f"- {where}#{i['number']} {i['title']} ({kind}{', ' + labels if labels else ''}, "
            f"updated {str(i.get('updated_at'))[:10]})\n  {clip(i.get('body') or '', 400)}"
        )
    said = f"Found {len(lines)} open issue{'' if len(lines) == 1 else 's'}"
    return Out("\n".join(lines) or "No open issues.", said, foreign=True)


def _changes(call: Call, a: Changes) -> Out:
    with _open(call) as http:
        name = _repo(http, a.repo)
        if a.branch:
            main = ask(http, "GET", f"/repos/{name}")["default_branch"]
            span = f"{quote(main, safe='')}...{quote(a.branch, safe='')}"
            got = ask(http, "GET", f"/repos/{name}/compare/{span}")
            commits, files = got.get("commits", []), got.get("files", [])
        else:
            commits = ask(http, "GET", f"/repos/{name}/commits", params={"per_page": 15})
            last = ask(http, "GET", f"/repos/{name}/commits/{commits[0]['sha']}") if commits else {}
            files = last.get("files", [])
    lines = [
        f"- {c['sha'][:7]} {str(c['commit']['committer']['date'])[:16]} "
        f"{clip(c['commit']['message'].splitlines()[0], 140)}"
        for c in commits[-30:]
    ]
    patches = "\n\n".join(
        f"[{f['filename']}] +{f['additions']} -{f['deletions']}\n{clip(f.get('patch') or '', 1500)}"
        for f in files[:15]
    )
    which = (
        f"Changes on {a.branch}" if a.branch else "Latest commits, and what the last one changed"
    )
    return Out(
        f"{which}\n" + "\n".join(lines) + f"\n\n{patches}",
        f"Read the changes in {name}",
        foreign=True,
    )


def _checks(call: Call, a: Repo) -> Out:
    with _open(call) as http:
        name = _repo(http, a.repo)
        got = ask(
            http,
            "GET",
            f"/repos/{name}/actions/runs",
            params={"status": "failure", "per_page": 10},
        )
    runs = [
        f"- {r['name']} on {r['head_branch']}, {str(r['created_at'])[:16]}: "
        f"{clip(r.get('display_title') or '', 120)} ({r['html_url']})"
        for r in got.get("workflow_runs", [])
    ]
    text = "\n".join(runs) or "No failed runs."
    return Out(text, f"Checked the runs of {name}", foreign=True)


def _new_issue(call: Call, a: NewIssue) -> Out:
    with _open(call) as http:
        name = _repo(http, a.repo)
        made = ask(http, "POST", f"/repos/{name}/issues", json={"title": a.title, "body": a.body})
    said = f"Opened issue #{made['number']} in {name}"
    return Out(said + ".", said, made["html_url"])


def _comment(call: Call, a: Comment) -> Out:
    with _open(call) as http:
        name = _repo(http, a.repo)
        path = f"/repos/{name}/issues/{a.number}/comments"
        made = ask(http, "POST", path, json={"body": a.body})
    said = f"Commented on #{a.number} in {name}"
    return Out(said + ".", said, made["html_url"])


TOOLS = (
    Tool(
        "github.projects",
        "Looking at your repositories",
        "Lists their GitHub repositories",
        "read",
        Empty,
        _projects,
    ),
    Tool(
        "github.overview",
        "Looking through a repository",
        "What a repository is, how it is built and what tells how it is deployed",
        "read",
        Repo,
        _overview,
    ),
    Tool(
        "github.issues",
        "Reading GitHub issues",
        "Open issues and pull requests, of one repository or everything assigned to them",
        "read",
        Issues,
        _issues,
    ),
    Tool(
        "github.file",
        "Reading code on GitHub",
        "Reads one file or folder of a repository",
        "read",
        ReadFile,
        _file,
    ),
    Tool(
        "github.changes",
        "Reading what changed",
        "Recent commits with the last change, or everything a branch changes",
        "read",
        Changes,
        _changes,
    ),
    Tool(
        "github.checks",
        "Checking the builds",
        "Failed GitHub Actions runs of a repository",
        "read",
        Repo,
        _checks,
    ),
    Tool(
        "github.create_issue",
        "Opening an issue",
        "Opens an issue in a repository",
        "act",
        NewIssue,
        _new_issue,
        title=lambda a: f"Open an issue in {a.repo}: “{a.title}”",
    ),
    Tool(
        "github.comment",
        "Commenting on GitHub",
        "Comments on an issue or a pull request",
        "act",
        Comment,
        _comment,
        title=lambda a: f"Comment on #{a.number} in {a.repo}",
    ),
)
