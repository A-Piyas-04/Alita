"""The contract between the LLM and ALITA's deterministic code.

One chat turn = ONE model call returning a TurnResult. Kept in sync with spec/schemas/turn_result.py by a test.
Rules: flat typed lists (no unions, max depth 3) because Gemini rejects very large/deep schemas.
IDs shown to the model are short handles (T1, E2, C1, P3, M4...) that the server maps back to UUIDs,
so the model can never address a row that was not in its context.
Datetimes are LOCAL wall-clock 'YYYY-MM-DDTHH:MM' in the user's timezone; the server converts to UTC.
"""

from __future__ import annotations

import re
from typing import Annotated, Literal

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

Agent = Literal[
    "planning",
    "memory",
    "monitoring",
    "decision",
    "communication",
    "goal",
    "research",
    "personal_life",
    "automation",
]
LOCAL_DT = r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$"
SECONDS = re.compile(r"^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2}(\.\d+)?)?Z?$")


def _to_minutes(value: object) -> object:
    """'2027-01-12T11:00:00' means the same as '2027-01-12T11:00', so it isn't worth a repair."""
    found = SECONDS.match(value) if isinstance(value, str) else None
    return f"{found[1]}T{found[2]}" if found else (value or None)


def _to_deadline(value: object) -> object:
    """A deadline with only a date means the end of that day."""
    if isinstance(value, str) and re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
        return f"{value}T23:59"
    return _to_minutes(value)


LocalTime = Annotated[str, Field(pattern=LOCAL_DT), BeforeValidator(_to_minutes)]
Deadline = Annotated[str, Field(pattern=LOCAL_DT), BeforeValidator(_to_deadline)]


class M(BaseModel):
    model_config = ConfigDict(extra="ignore")


class TaskCreate(M):
    ref: str = Field(description="Temporary id for this turn: 'N1', 'N2'...")
    title: str = Field(max_length=300)
    due: Deadline | None = None
    due_kind: Literal["hard", "soft", "none"] = "none"
    importance: int = Field(3, ge=1, le=5)
    consequence_level: int = Field(
        1,
        ge=0,
        le=3,
        description="0 nobody notices .. 3 serious harm to money, career, health or trust",
    )
    miss_consequence: str | None = None
    estimate_minutes: int | None = Field(None, ge=5, le=6000)
    estimate_is_from_user: bool = False
    area: str | None = Field(None, description="Existing life-area name")
    project: str | None = Field(None, description="P-handle, if any")
    depends_on: list[str] = Field(default_factory=list)
    not_before: LocalTime | None = None
    work_at: LocalTime | None = Field(
        None, description="Only if the user named a time to WORK on it"
    )


class TaskUpdate(M):
    id: str
    status: Literal["todo", "in_progress", "done", "cancelled", "delegated"] | None = None
    title: str | None = None
    due: Deadline | None = None
    importance: int | None = Field(None, ge=1, le=5)
    estimate_minutes: int | None = Field(None, ge=5, le=6000)
    actual_minutes: int | None = Field(None, ge=0)
    work_at: LocalTime | None = Field(
        None,
        description="Only if the user named a time to WORK on it. Does not change the deadline",
    )
    user_confirmed: bool = Field(
        False, description="True only if the user explicitly said this in the current message"
    )
    reason: str


class EventCreate(M):
    ref: str
    title: str
    start: LocalTime
    end: LocalTime | None = None
    all_day: bool = False
    flexibility: Literal["fixed", "flexible"] = "fixed"
    area: str | None = None
    people: list[str] = Field(default_factory=list)


class EventUpdate(M):
    id: str
    start: LocalTime | None = None
    end: LocalTime | None = None
    cancel: bool = False
    reason: str


class CommitmentCreate(M):
    title: str
    to_person: str | None = None
    direction: Literal["i_owe", "they_owe"] = "i_owe"
    promised_due: Deadline | None = None
    task: str | None = Field(None, description="T-handle or N-ref of the work that fulfils it")


class CommitmentUpdate(M):
    id: str
    status: Literal["renegotiating", "fulfilled", "cancelled"] | None = None
    proposed_due: Deadline | None = Field(
        None, description="A date to PROPOSE. Never means agreed."
    )
    reason: str


class MemoryWrite(M):
    kind: Literal[
        "fact",
        "episode",
        "commitment",
        "preference",
        "relationship",
        "behavior",
        "decision",
        "goal",
    ]
    content: str = Field(max_length=500, description="Third person, self-contained, absolute dates")
    importance: int = Field(3, ge=1, le=5)
    confidence: float = Field(0.8, ge=0, le=1)
    replaces: str | None = Field(None, description="M-handle this corrects or supersedes")
    person: str | None = None
    expires: Deadline | None = None


class ProfileChange(M):
    """Always becomes an approval. Never applied directly."""

    kind: Literal["responsibility", "goal", "project", "person", "habit", "life_area"]
    change: Literal["add", "archive", "pause", "update"]
    id: str | None = None
    title: str
    details: str | None = None
    target_date: str | None = None
    evidence: str = Field(description="What the user said that supports this")


class Draft(M):
    recipient: str
    channel: Literal["email", "whatsapp", "sms", "other"] = "other"
    subject: str | None = None
    body: str
    commitment: str | None = None
    why: str


class DecisionAnalysis(M):
    title: str
    options: list[str] = Field(description="Each: 'Option - upside - downside - risk'")
    recommendation: str
    confidence: Literal["low", "medium", "high"]
    what_would_change_it: str


class AgentNote(M):
    agent: Agent
    did: Annotated[str, BeforeValidator(lambda v: str(v)[:160])] = Field(
        description="What this agent contributed this turn, past tense, a few words"
    )


class TurnResult(M):
    # `reply` comes last on purpose: the model writes in this order, so it says what it listed.
    tasks_create: list[TaskCreate] = Field(default_factory=list, max_length=15)
    tasks_update: list[TaskUpdate] = Field(default_factory=list, max_length=15)
    events_create: list[EventCreate] = Field(default_factory=list, max_length=10)
    events_update: list[EventUpdate] = Field(default_factory=list, max_length=10)
    commitments_create: list[CommitmentCreate] = Field(default_factory=list, max_length=10)
    commitments_update: list[CommitmentUpdate] = Field(default_factory=list, max_length=10)
    memories: list[MemoryWrite] = Field(default_factory=list, max_length=8)
    profile_changes: list[ProfileChange] = Field(default_factory=list, max_length=5)
    drafts: list[Draft] = Field(default_factory=list, max_length=3)
    decision: DecisionAnalysis | None = None
    research_question: str | None = Field(
        None, description="Queue background research, only when the user asked to look something up"
    )
    replan: Literal["none", "today", "tomorrow", "week"] = "none"
    agents: list[AgentNote] = Field(default_factory=list, max_length=6)
    question: str | None = Field(
        None, description="At most one clarifying question, only if the answer changes the plan"
    )
    reply: str = Field(
        description="What ALITA says. Spoken-friendly. No claims that something external was sent or agreed."
    )


if __name__ == "__main__":
    import json
    import pathlib

    out = pathlib.Path(__file__).with_name("turn_result.schema.json")
    out.write_text(json.dumps(TurnResult.model_json_schema(), indent=2) + "\n")
    print("wrote", out)
