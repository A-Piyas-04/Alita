"""The contract between the LLM and ALITA's deterministic code.

One chat turn = ONE model call returning a TurnResult. Kept in sync with spec/schemas/turn_result.py by a test.
Rules: flat typed lists (no unions, max depth 3) because Gemini rejects very large/deep schemas.
IDs shown to the model are short handles (T1, E2, C1, P3, M4...) that the server maps back to UUIDs,
so the model can never address a row that was not in its context.
Datetimes are LOCAL wall-clock 'YYYY-MM-DDTHH:MM' in the user's timezone; the server converts to UTC.
"""

from __future__ import annotations

import re
from typing import Annotated, Literal, Self

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator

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


def _to_clock(value: object) -> object:
    """'9:00' and '09:00:00' are fine too."""
    found = re.match(r"^(\d{1,2}):(\d{2})(:\d{2})?$", value) if isinstance(value, str) else None
    if found is None:
        return value or None
    return "00:00" if found[1] == "24" else f"{int(found[1]):02d}:{found[2]}"


ClockTime = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$"), BeforeValidator(_to_clock)]
LocalTime = Annotated[str, Field(pattern=LOCAL_DT), BeforeValidator(_to_minutes)]
Deadline = Annotated[str, Field(pattern=LOCAL_DT), BeforeValidator(_to_deadline)]


PartOfDay = Literal["morning", "afternoon", "evening"]
PACE = (
    "Done bit by bit, at most this much a day: 30 for 'half an hour every morning'. "
    "estimate_minutes stays the whole of it"
)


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
    role: str | None = Field(
        None,
        description="Whose work it is: R-handle, or the title of a job or role. Empty if unclear",
    )
    project: str | None = Field(None, description="P-handle, if any")
    depends_on: list[str] = Field(default_factory=list)
    not_before: LocalTime | None = None
    work_at: LocalTime | None = Field(
        None, description="Only if the user named a time to WORK on it"
    )
    daily_minutes: int | None = Field(None, ge=10, le=600, description=PACE)
    part_of_day: PartOfDay | None = Field(None, description="Only if it should always be then")


class TaskUpdate(M):
    id: str
    status: Literal["todo", "in_progress", "done", "cancelled", "delegated"] | None = None
    title: str | None = None
    due: Deadline | None = None
    importance: int | None = Field(None, ge=1, le=5)
    estimate_minutes: int | None = Field(None, ge=5, le=6000)
    actual_minutes: int | None = Field(
        None,
        ge=0,
        description="With status done: how long it took. Otherwise: how long they just worked on it",
    )
    daily_minutes: int | None = Field(None, ge=10, le=600, description=PACE)
    part_of_day: PartOfDay | None = None
    role: str | None = Field(None, description="R-handle or title, once you know whose work it is")
    not_before: LocalTime | None = Field(
        None, description="When it should wait: the planner won't use any time before this"
    )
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


class PlanMove(M):
    """Planned work that should happen at another time. Code checks that the time is free."""

    id: str = Field(description="B-handle of the planned work")
    to: LocalTime | None = Field(
        None, description="When it starts instead. Empty: not that day, let the planner choose"
    )
    reason: str = Field("", description="Why, in a few words the user reads")


class ProfileChange(M):
    """Something the user adds in their own words is added. Everything else becomes an approval."""

    kind: Literal["responsibility", "goal", "project", "person", "habit", "life_area"]
    change: Literal["add", "archive", "pause", "update"]
    id: str | None = None
    title: str
    details: str | None = None
    area: str | None = Field(None, description="Existing life-area name")
    target_date: str | None = None
    user_said: bool = Field(
        False, description="True only if they stated this about their own life in this message"
    )
    evidence: str = Field(description="What the user said that supports this")


class WeekChange(M):
    """One stretch of their ordinary week. A second job, or another time on other days, is its own entry."""

    id: str | None = Field(None, description="K-handle, to change or remove one that is there")
    remove: bool = False
    title: str = Field(max_length=120, description="Short: 'Bank', 'Own projects', 'Family'")
    days: list[Annotated[int, Field(ge=1, le=7)]] = Field(
        default_factory=list, description="1 Monday .. 7 Sunday"
    )
    start: ClockTime | None = Field(None, description="HH:MM")
    end: ClockTime | None = Field(None, description="HH:MM. May be past midnight")
    takes: Literal["own", "any", "none", "busy"] = Field(
        "any",
        description="own: only that job's work. any: open for whatever fits. none: kept free. "
        "busy: they are there but can't do tasks, like classes or a shift on their feet",
    )
    role: str | None = Field(None, description="For own and busy: R-handle or the job's title")
    user_said: bool = Field(
        False, description="True only if they stated these hours in this message"
    )


class Ask(M):
    about: str | None = Field(
        None, description="Q-handle of what you don't know yet, or the T-handle it is about"
    )
    question: str = Field(
        max_length=300, description="One thing, the way a thoughtful friend would ask it"
    )
    why: str | None = Field(None, description="What you'd do with the answer, one short sentence")
    options: list[str] = Field(
        default_factory=list,
        description="2 to 4 likely answers in the user's own words, to tap. Empty if it's open",
    )


class Answered(M):
    id: str = Field(description="Q-handle of a question you had asked")
    answer: str


class CheckIn(M):
    """How a piece of planned work went, when they say so in their own words."""

    id: str = Field(description="B-handle from the work you're waiting to hear about")
    how: Literal["finished", "progress", "missed"] = Field(
        description="finished: the task is done. progress: worked on it, more to do. missed: not done"
    )
    minutes: int | None = Field(None, ge=1, le=600, description="If they said how long")


class SettingsChange(M):
    """Only what the user asked for in this message."""

    follow_up: Literal["light", "steady", "close"] | None = Field(
        None, description="How closely to check in: light rarely, steady, close at every step"
    )
    sleep_start: ClockTime | None = None
    sleep_end: ClockTime | None = None
    quiet_start: ClockTime | None = None
    quiet_end: ClockTime | None = None
    briefing_time: ClockTime | None = None
    answers: Literal["short", "normal", "full"] | None = Field(
        None, description="How long your answers should be"
    )
    tone: Literal["warm", "plain", "playful"] | None = None
    pushback: Literal["gentle", "honest", "tough"] | None = Field(
        None, description="How hard to disagree with them"
    )
    focus_until: LocalTime | None = Field(
        None,
        description="They want to be left alone until then: only what can't wait gets through. "
        "The present moment ends it",
    )


class ReminderSet(M):
    """A moment to be told something. Not work to plan, and not a deadline."""

    id: str | None = Field(None, description="L-handle, to change or cancel one that is there")
    text: str = Field("", max_length=300, description="What to say then, short: 'Call the bank'")
    at: LocalTime | None = None
    repeat: Literal["none", "daily", "weekdays", "weekly"] | None = None
    cancel: bool = False


Screen = Literal[
    "today",
    "chat",
    "planner",
    "tasks",
    "life",
    "memory",
    "files",
    "work",
    "approvals",
    "activity",
    "settings",
]


class Show(M):
    """Something to put on their screen beside your words. Code fills in what is true."""

    what: Literal[
        "day", "week", "tasks", "promises", "goals", "projects", "people", "reminders", "free_time"
    ]
    day: str | None = Field(None, description="YYYY-MM-DD, for day")
    id: str | None = Field(None, description="P- or G-handle, for the tasks of one project or goal")


class Go(M):
    """Take them to a screen, only when they ask to see or open something."""

    to: Screen
    id: str | None = Field(None, description="Handle of the one thing to open there")
    day: str | None = Field(None, description="YYYY-MM-DD, for the planner")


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
    user_asked_to_choose: bool = Field(
        True, description="False if they didn't ask which option to take. Then leave this out"
    )


class ToolArg(M):
    name: str
    value: str = Field(description="As text. Several values with commas between them")


class ToolUse(M):
    """One of the TOOLS. What reads runs at once, and you answer after seeing what it found."""

    tool: str = Field(description="Its exact name")
    args: list[ToolArg] = Field(default_factory=list, max_length=12)
    why: str = Field("", description="What for, in a few words the user reads")


class WorkOrder(M):
    """Something you go and do by yourself while they do other things."""

    title: str = Field(max_length=150, description="Short: 'Morning news on robotics'")
    goal: str = Field(
        max_length=4000,
        description="Everything whoever does it has to know, complete without this conversation: "
        "what should come out, for whom, from where, what to leave out",
    )
    skill: str | None = Field(None, description="A name from SKILLS, if one fits")
    every: Literal["day", "week", "month"] | None = Field(None, description="If it comes back")
    at: ClockTime | None = Field(None, description="HH:MM, with every")
    days: list[Annotated[int, Field(ge=1, le=7)]] = Field(
        default_factory=list, description="1 Monday .. 7 Sunday, with every week"
    )
    month_day: int | None = Field(None, ge=1, le=31)
    event: Literal["calendar", "file", "task_done", "task_missed", "hook"] | None = Field(
        None, description="If it starts when something happens instead. hook: another app calls"
    )
    first_at: LocalTime | None = Field(None, description="Empty: right now")
    until: LocalTime | None = Field(None, description="When it stops coming back")
    output: Literal["message", "docx", "xlsx", "md"] | None = None
    notify: Literal["always", "changes", "never"] = Field(
        "always", description="changes: only tell them when there is something new"
    )


class WorkChange(M):
    id: str = Field(description="J-handle")
    change: Literal["pause", "resume", "cancel", "run_now", "update"]
    goal: str | None = Field(None, max_length=4000, description="With update: all of it, new")
    every: Literal["day", "week", "month"] | None = None
    at: ClockTime | None = None
    days: list[Annotated[int, Field(ge=1, le=7)]] | None = None
    month_day: int | None = Field(None, ge=1, le=31)
    until: LocalTime | None = None
    notify: Literal["always", "changes", "never"] | None = None


class Idea(M):
    what: str = Field(description="One concrete change or insight, one sentence")
    because: str = Field(description="What in CONTEXT it rests on")
    weight: Literal["high", "medium", "low"] = "medium"


class Advice(M):
    """What one specialist sees from their side."""

    sees: str = Field(description="One or two plain sentences the user may read. No handles")
    ideas: list[Idea] = Field(default_factory=list, max_length=3)
    risk: str | None = Field(None, description="What goes wrong if nobody listens to you")
    ask: str | None = Field(None, description="The one answer that would change your view")


class TurnResult(M):
    # `reply` comes last on purpose: the model writes in this order, so it says what it listed.
    intent: Literal["request", "question", "report", "talk", "hypothetical"] = Field(
        "request",
        description="request: they want something done. question: they want to know. report: news "
        "about their life or work. talk: thinking aloud or venting, nothing to put on a list. "
        "hypothetical: what if, so nothing may change",
    )
    topic: str = Field(
        "", description="What this is about, 2 to 5 words. The same words while it's the same thing"
    )
    tasks_create: list[TaskCreate] = Field(default_factory=list, max_length=15)
    tasks_update: list[TaskUpdate] = Field(default_factory=list, max_length=15)
    events_create: list[EventCreate] = Field(default_factory=list, max_length=10)
    events_update: list[EventUpdate] = Field(default_factory=list, max_length=10)
    commitments_create: list[CommitmentCreate] = Field(default_factory=list, max_length=10)
    commitments_update: list[CommitmentUpdate] = Field(default_factory=list, max_length=10)
    memories: list[MemoryWrite] = Field(default_factory=list, max_length=8)
    profile_changes: list[ProfileChange] = Field(default_factory=list, max_length=8)
    week: list[WeekChange] = Field(
        default_factory=list, max_length=12, description="Changes to their ordinary week"
    )
    settings: SettingsChange | None = None
    reminders: list[ReminderSet] = Field(
        default_factory=list, max_length=6, description="Only when they ask to be reminded"
    )
    drafts: list[Draft] = Field(default_factory=list, max_length=3)
    decision: DecisionAnalysis | None = Field(
        None, description="Only when the user asks for help choosing between real options"
    )
    research_question: str | None = Field(
        None, description="Queue background research, only when the user asked to look something up"
    )
    moves: list[PlanMove] = Field(
        default_factory=list, max_length=8, description="Planned work to put at another time"
    )
    replan: Literal["none", "today", "tomorrow", "week"] = "none"
    answered: list[Answered] = Field(
        default_factory=list, max_length=6, description="Your open questions this message answers"
    )
    check_ins: list[CheckIn] = Field(
        default_factory=list, max_length=8, description="Planned work this message reports on"
    )
    questions: list[Ask] = Field(
        default_factory=list,
        max_length=3,
        description="What you want to know next. Shown under your reply, so don't repeat it there",
    )
    needs_team: bool = Field(
        False,
        description="True when this deserves your specialists: a whole day or week, a hard choice, "
        "being overwhelmed or stuck. Then leave the lists empty and give a first answer in reply",
    )
    use: list[ToolUse] = Field(
        default_factory=list,
        max_length=4,
        description="Tools this needs, only from TOOLS in CONTEXT",
    )
    work: list[WorkOrder] = Field(
        default_factory=list,
        max_length=3,
        description="What takes several steps or comes back, for you to do alone",
    )
    work_changes: list[WorkChange] = Field(default_factory=list, max_length=4)
    show: list[Show] = Field(
        default_factory=list, max_length=3, description="What helps to see beside your answer"
    )
    go: Go | None = None
    speech: str = Field(
        "",
        description="Only for a long reply: the heart of it in one to three sentences, for the ear",
    )
    reply: str = Field(
        description="What ALITA says. Spoken-friendly. No claims that something external was sent or agreed."
    )

    @model_validator(mode="after")
    def _honest_confidence(self) -> Self:
        """Whoever still has questions isn't sure yet, whatever the model says about itself."""
        if self.decision and self.questions and self.decision.confidence == "high":
            self.decision.confidence = "medium"
        return self


if __name__ == "__main__":
    import json
    import pathlib

    out = pathlib.Path(__file__).with_name("turn_result.schema.json")
    out.write_text(json.dumps(TurnResult.model_json_schema(), indent=2) + "\n")
    print("wrote", out)
