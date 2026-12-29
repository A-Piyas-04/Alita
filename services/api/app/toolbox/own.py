"""What is ours already: files, tasks, reminders, and a look at the plan."""

from __future__ import annotations

from typing import Any, ClassVar, Literal

from pydantic import Field

from ..ai.schemas import Show
from ..engine import dates
from ..engine.dates import BadDate, minutes_text, when_text
from ..services import entities, files, reminding, show, world
from .base import Args, Call, Out, Tool, ToolTrouble

READS = 40_000
Look = Literal["day", "week", "tasks", "promises", "goals", "projects", "people", "reminders"]


class FindInFiles(Args):
    question: str = Field(max_length=400, description="What to find, in the words of the files")
    file: str | None = Field(None, description="F-handle, to look in one file only")
    HANDLES: ClassVar = {"file": "file"}


class ReadFile(Args):
    file: str = Field(description="F-handle")
    about: str = Field("", max_length=300, description="What matters now, when the file is long")
    HANDLES: ClassVar = {"file": "file"}


class MakeFile(Args):
    title: str = Field(max_length=150)
    format: Literal["docx", "xlsx", "md", "csv", "txt"] = Field(
        "docx", description="docx for text, xlsx for tables"
    )
    content: str = Field(
        max_length=200_000,
        description="All of it, in Markdown. For a spreadsheet one Markdown table for each sheet",
    )
    project: str | None = Field(None, description="P-handle, if it belongs to one")
    HANDLES: ClassVar = {"project": "project"}


class FileAway(Args):
    file: str = Field(description="F-handle")
    name: str | None = Field(None, max_length=150)
    project: str | None = Field(None, description="P-handle")
    task: str | None = Field(None, description="T-handle")
    person: str | None = Field(None, description="W-handle")
    HANDLES: ClassVar = {"file": "file", "project": "project", "task": "task", "person": "person"}


class Glance(Args):
    what: Look = "day"
    day: str | None = Field(None, description="YYYY-MM-DD, for day")


class NewTask(Args):
    title: str = Field(max_length=300)
    due: str | None = Field(None, description="YYYY-MM-DDTHH:MM, only if there is a real deadline")
    minutes: int | None = Field(None, ge=5, le=6000)
    project: str | None = Field(None, description="P-handle")
    notes: str | None = Field(None, max_length=5000)
    HANDLES: ClassVar = {"project": "project"}


class NewReminder(Args):
    text: str = Field(max_length=300)
    at: str = Field(description="YYYY-MM-DDTHH:MM")


def _find(call: Call, a: FindInFiles) -> Out:
    from ..ai import gateway

    vector = gateway.embed_query(a.question)
    with call.tx() as tx:
        rows = files.search(tx, a.question, vector, 8, [a.file] if a.file else None)
    if not rows:
        return Out("Nothing in the files matches.", "Found nothing in your files")
    text = "\n\n".join(
        f"[{r['name']}{', ' + r['place'] if r['place'] else ''}]\n{r['content']}" for r in rows
    )
    names = list(dict.fromkeys(r["name"] for r in rows))
    return Out(text, f"Looked in {', '.join(names[:3])}", foreign=True)


def _read(call: Call, a: ReadFile) -> Out:
    with call.tx() as tx:
        row = files.one(tx, a.file)
        text = files.text(tx, a.file, READS, a.about)
    return Out(f"[{row['name']}]\n{text}", f"Read {row['name']}", foreign=True)


def _make(call: Call, a: MakeFile) -> Out:
    links = {"conversation_id": call.links.get("conversation_id"), "project_id": a.project}
    with call.tx() as tx:
        kept = {k: v for k, v in links.items() if v}
        row = files.make(tx, a.title, a.format, a.content, call.by, kept)
    return Out(f"Made the file {row['name']}.", f"Made {row['name']}", file_id=row["id"])


def _file_away(call: Call, a: FileAway) -> Out:
    values: dict[str, Any] = {
        "name": a.name,
        "project_id": a.project,
        "task_id": a.task,
        "person_id": a.person,
    }
    with call.tx() as tx:
        row = files.change(tx, a.file, {k: v for k, v in values.items() if v}, call.by)
        where = entities.get(tx, "project", a.project)["title"] if a.project else None
    said = f"Kept {row['name']}" + (f" with {where}" if where else "")
    return Out(said + ".", said, file_id=row["id"])


def _glance(call: Call, a: Glance) -> Out:
    with call.tx() as tx:
        w = world.load(tx, call.now)
        panel = show.build(tx, w, call.now, [Show(what=a.what, day=a.day)], lambda *_: None)[0]
    lines = []
    for r in panel.rows:
        when = f", {when_text(r.at, call.now, w.prefs)}" if r.at else ""
        lines.append(f"- {r.title}{when}" + (f" ({r.detail})" if r.detail else ""))
    text = "\n".join([panel.title, *lines, panel.note or ""]).strip()
    return Out(text, f"Looked at {panel.title.lower()}")


def _moment(call: Call, text: str) -> Any:
    with call.tx() as tx:
        prefs = world.load_prefs(tx)
    try:
        return dates.parse_future(text, prefs.tz, call.now), prefs
    except BadDate as exc:
        raise ToolTrouble("That moment has passed or isn't real.") from exc


def _task(call: Call, a: NewTask) -> Out:
    due = _moment(call, a.due)[0] if a.due else None
    values = {
        "title": a.title,
        "due_at": due,
        "due_kind": "hard" if due else "none",
        "estimate_minutes": a.minutes,
        "estimate_source": "ai" if a.minutes else "default",
        "project_id": a.project,
        "notes": a.notes,
    }
    with call.tx() as tx:
        twin = tx.one(
            """select 1 from tasks where user_id = %(uid)s and lower(title) = lower(%(title)s)
               and status in ('todo', 'in_progress')""",
            {"title": a.title},
        )
        if twin:
            return Out("It was already on the list.", f"“{a.title}” was already on your list")
        row, _ = entities.create(tx, "task", values, call.by)
    size = f", about {minutes_text(a.minutes)}" if a.minutes else ""
    return Out(f"Added the task {row['title']}.", f"Added “{row['title']}”{size}")


def _remind(call: Call, a: NewReminder) -> Out:
    at, prefs = _moment(call, a.at)
    with call.tx() as tx:
        row, _ = reminding.add(tx, a.text, at, "none", call.by)
        when = reminding.words(row, call.now, prefs)
    return Out(f"Set a reminder {when}.", f"I'll remind you {when}: {a.text}")


def _file_title(a: MakeFile) -> str:
    return f"Make the file “{a.title}.{a.format}”"


TOOLS = (
    Tool(
        "files.search",
        "Looking in your files",
        "Finds passages in their files",
        "read",
        FindInFiles,
        _find,
        local=True,
    ),
    Tool(
        "files.read",
        "Reading a file",
        "Reads one of their files",
        "read",
        ReadFile,
        _read,
        local=True,
    ),
    Tool(
        "files.create",
        "Writing a file",
        "Makes a Word, Excel, Markdown, CSV or text file for them to keep",
        "prepare",
        MakeFile,
        _make,
        local=True,
        title=_file_title,
    ),
    Tool(
        "files.update",
        "Filing it away",
        "Renames a file, or keeps it with a project, a task or a person",
        "prepare",
        FileAway,
        _file_away,
        local=True,
        title=lambda _: "File something away",
    ),
    Tool(
        "alita.look",
        "Looking at your plan",
        "Reads their day, week, tasks, promises, goals, projects, people or reminders",
        "read",
        Glance,
        _glance,
        local=True,
    ),
    Tool(
        "alita.add_task",
        "Adding a task",
        "Puts a task on their list",
        "prepare",
        NewTask,
        _task,
        local=True,
        title=lambda a: f"Add the task “{a.title}”",
    ),
    Tool(
        "alita.remind",
        "Setting a reminder",
        "Sets a reminder",
        "prepare",
        NewReminder,
        _remind,
        local=True,
        title=lambda a: f"Remind you: {a.text}",
    ),
)
