"""What a tool is: a name, what it takes, how risky it is, and the function that does it.

A tool never decides whether it may run. `services/doing.py` does, with `engine/policy.py`.
"""

from __future__ import annotations

from collections.abc import Callable, Iterator, Mapping
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, ClassVar
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from ..db import Tx, user_tx
from ..engine.policy import Risk
from ..services.entities import USER, By


class ToolTrouble(Exception):
    """It didn't work. The message is safe to show.

    `again`: worth another try later. `unsure`: it may have happened all the same, so nobody
    repeats it without looking first.
    """

    def __init__(self, message: str, *, again: bool = False, unsure: bool = False) -> None:
        super().__init__(message)
        self.message, self.again, self.unsure = message, again, unsure


class Args(BaseModel):
    """Input of a tool. `HANDLES` names the fields that hold a handle like F2 instead of a value."""

    model_config = ConfigDict(extra="ignore")
    HANDLES: ClassVar[Mapping[str, str]] = {}


class Nothing(Args):
    pass


@dataclass(frozen=True, slots=True)
class Out:
    text: str  # for the model
    said: str = ""  # one line for the user
    url: str | None = None
    file_id: UUID | None = None
    foreign: bool = False  # written by somebody else, so it may try to give orders


@dataclass
class Call:
    user_id: UUID
    now: datetime
    by: By = USER
    links: dict[str, Any] = field(default_factory=dict)  # the conversation or the job it is for
    key: str = ""  # the same for every try of one action
    open_tx: Tx | None = None

    @contextmanager
    def tx(self) -> Iterator[Tx]:
        if self.open_tx is not None:
            yield self.open_tx
            return
        with user_tx(self.user_id) as tx:
            yield tx


@dataclass(frozen=True, slots=True)
class Tool:
    name: str  # 'github.issues'
    label: str  # 'Reading GitHub issues'
    what: str  # for the model, and for the list of permissions
    risk: Risk
    args: type[Args]
    run: Callable[[Call, Any], Out]
    local: bool = False  # only touches our own database, so it can be part of a turn
    device: bool = False  # one of their devices does it, never this server
    outside: bool = False  # from a server the user added: nobody vouches for what it does
    title: Callable[[Any], str] | None = None  # what it says on the card
    schema: Mapping[str, Any] | None = None  # for tools whose input we don't know in advance

    @property
    def group(self) -> str:
        return self.name.rsplit(".", 1)[0]


def clip(text: str, limit: int) -> str:
    flat = text.strip()
    return flat if len(flat) <= limit else flat[: limit - 1].rstrip() + "…"
