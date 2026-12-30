"""What can be done on the phone or computer someone uses.

Nothing here does it: `services/devices.py` hands it to the device, which only knows these names,
checks them against what the user allowed there, and says what became of it.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints

from .base import Args, Call, Out, Tool, ToolTrouble

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
On = Annotated[str | None, Field(description="which device, only if they said so", max_length=80)]


class OnDevice(Args):
    on: On = None


class App(OnDevice):
    app: Annotated[Name, Field(description="name of the app")]


class Link(OnDevice):
    url: Annotated[
        str, StringConstraints(pattern=r"^https?://\S+$", max_length=2000), Field(description="URL")
    ]


class Alarm(OnDevice):
    time: Annotated[
        str,
        StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$"),
        Field(description="HH:MM, 24 hours, within the next day"),
    ]
    label: Annotated[str, StringConstraints(max_length=80)] = ""


class Timer(OnDevice):
    minutes: Annotated[int, Field(ge=1, le=24 * 60)]
    label: Annotated[str, StringConstraints(max_length=80)] = ""


class Place(OnDevice):
    place: Annotated[Name, Field(description="address or name of a place")]


class Number(OnDevice):
    number: Annotated[
        str,
        StringConstraints(pattern=r"^\+?[\d ()/-]{3,25}$"),
        Field(description="phone number they gave you"),
    ]


class Path(OnDevice):
    path: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=400),
        Field(description="folder name from the list, or a path computer.find gave you"),
    ]


class Words(OnDevice):
    words: Annotated[Name, Field(description="part of the name, or words in the text")]


class Repo(OnDevice):
    path: Annotated[Name, Field(description="folder of the repository")]


class Script(OnDevice):
    script: Annotated[Name, Field(description="exactly as in the list")]


class Hand(Args):
    on: Annotated[Name, Field(description="which device, or 'phone' or 'computer'")]


def _elsewhere(_: Call, __: Any) -> Out:
    raise ToolTrouble("That needs one of your devices.")


Risky = Literal["read", "prepare", "act"]


def _tool(name: str, label: str, what: str, risk: Risky, args: type[Args], title: str) -> Tool:
    return Tool(
        name,
        label,
        what,
        risk,
        args,
        _elsewhere,
        device=True,
        title=lambda a: title.format(**a.model_dump()),
    )


TOOLS = (
    _tool("device.open_app", "Opening an app", "Opens an app", "prepare", App, "Open {app}"),
    _tool("device.open_link", "Opening a page", "Opens a web page", "prepare", Link, "Open {url}"),
    _tool(
        "device.alarm",
        "Setting an alarm",
        "Sets an alarm in the phone's clock. For a reminder from you, use the reminders list",
        "prepare",
        Alarm,
        "Alarm at {time}",
    ),
    _tool(
        "device.timer",
        "Starting a timer",
        "Starts a timer in the phone's clock",
        "prepare",
        Timer,
        "Timer for {minutes} minutes",
    ),
    _tool(
        "device.navigate",
        "Opening the map",
        "Shows the way to a place in the map app",
        "prepare",
        Place,
        "Way to {place}",
    ),
    _tool(
        "device.call",
        "Opening the phone app",
        "Opens the phone app with a number filled in. They press call themselves",
        "prepare",
        Number,
        "Dial {number}",
    ),
    _tool(
        "device.continue",
        "Handing over",
        "Opens this conversation on another of their devices",
        "prepare",
        Hand,
        "Go on with this on: {on}",
    ),
    _tool(
        "computer.open",
        "Opening it",
        "Opens a file or folder on the computer",
        "prepare",
        Path,
        "Open {path}",
    ),
    _tool(
        "computer.find",
        "Looking on the computer",
        "Finds files in the folders they chose, by name or by words in them. Gives names only",
        "read",
        Words,
        "Look for {words}",
    ),
    _tool(
        "computer.repo",
        "Looking at the repository",
        "Reads branch, changed files and last commits of a Git repository in those folders",
        "read",
        Repo,
        "Look at {path}",
    ),
    _tool(
        "computer.run",
        "Running a script",
        "Runs one of the scripts they put on the list, without changes",
        "act",
        Script,
        "Run {script}",
    ),
)
NAMES = frozenset(t.name for t in TOOLS)
