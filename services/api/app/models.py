"""What goes over the wire. The OpenAPI contract, and so the TypeScript client, comes from here."""

from __future__ import annotations

from datetime import date, datetime, time
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from .engine.dates import is_timezone

Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=5000)]
# Long enough for a dictated hour's worth of thoughts. Clients split what is longer still.
MESSAGE_CHARS = 20_000
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
Weekday = Annotated[int, Field(ge=1, le=7)]


def _aware(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise ValueError("needs a timezone")
    return value


def _zone(value: str) -> str:
    if not is_timezone(value):
        raise ValueError("unknown time zone")
    return value


Moment = Annotated[datetime, AfterValidator(_aware)]


class In(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Out(BaseModel):
    # Everything here is always sent, so the clients needn't check for fields with a default.
    model_config = ConfigDict(extra="ignore", json_schema_serialization_defaults_required=True)


class Row(Out):
    id: UUID
    created_at: datetime
    updated_at: datetime


class Page[T](Out):
    items: list[T]
    next_cursor: str | None = None


class Done(Out):
    ok: bool = True
    activity_id: UUID | None = None


# ---------------------------------------------------------------- profile
AutonomyLevel = Literal["auto", "ask"]


class Autonomy(BaseModel):
    move_flexible_blocks: AutonomyLevel = "auto"
    send_reminders: AutonomyLevel = "auto"
    create_calendar_events: AutonomyLevel = "ask"


class Style(BaseModel):
    """How the user likes to be talked to."""

    answers: Literal["short", "normal", "full"] = "normal"
    tone: Literal["warm", "plain", "playful"] = "warm"
    pushback: Literal["gentle", "honest", "tough"] = "honest"
    voice: Literal["Kore", "Aoede", "Puck", "Charon"] = "Kore"
    live: bool = True
    """Off: the device itself listens and speaks, and no sound leaves it for a live model."""


class ProfileFields(BaseModel):
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""
    timezone: Annotated[str, AfterValidator(_zone)] = "Asia/Dhaka"
    locale: Annotated[str, StringConstraints(max_length=20)] = "en"
    voice_lang: Annotated[str, StringConstraints(max_length=20)] = "en-US"
    work_start: time = time(9)
    work_end: time = time(21)
    sleep_start: time = time(0)
    sleep_end: time = time(7, 30)
    weekend_days: list[Weekday] = [5, 6]
    work_on_weekends: bool = False
    quiet_start: time = time(22, 30)
    quiet_end: time = time(8)
    briefing_time: time = time(8, 15)
    evening_review_time: time = time(21, 30)
    weekly_review_dow: Weekday = 6
    weekly_review_time: time = time(18)
    max_daily_nudges: Annotated[int, Field(ge=0, le=20)] = 5
    proactive_paused_until: Moment | None = None
    autonomy: Autonomy = Autonomy()
    tts_enabled: bool = False
    tts_voice: str | None = None
    theme: Literal["dark", "light", "system"] = "dark"
    voice_send_immediately: bool = False
    lock_screen_detail: bool = True
    notification_prefs: dict[str, bool] = {}
    follow_up: Literal["light", "steady", "close"] = "close"
    style: Style = Style()
    focus_until: Moment | None = None


class Profile(ProfileFields, Out):
    user_id: UUID
    email: str = ""
    estimate_multiplier: float
    privacy_ack_at: datetime | None
    onboarded_at: datetime | None


class ProfilePatch(ProfileFields, In):
    privacy_acknowledged: bool = False
    onboarded: bool = False


# ---------------------------------------------------------------- life
AreaKind = Literal[
    "professional",
    "education",
    "social",
    "family",
    "personal_projects",
    "recreation",
    "personal_growth",
    "life_decisions",
    "custom",
]


class AreaFields(BaseModel):
    kind: AreaKind = "custom"
    color: Annotated[str, StringConstraints(pattern=r"^#[0-9A-Fa-f]{6}$")] | None = None
    is_protected: bool = False
    weekly_target_minutes: Annotated[int, Field(ge=0, le=10080)] | None = None
    sort_order: int = 0


class AreaIn(AreaFields, In):
    name: Title


class AreaPatch(AreaFields, In):
    name: Title = ""


class Area(AreaFields, Row):
    name: str
    archived_at: datetime | None


class ResponsibilityFields(BaseModel):
    area_id: UUID | None = None
    role: Text | None = None
    status: Literal["active", "paused", "archived"] = "active"
    started_on: date | None = None
    ended_on: date | None = None
    notes: Text | None = None


class ResponsibilityIn(ResponsibilityFields, In):
    title: Title


class ResponsibilityPatch(ResponsibilityFields, In):
    title: Title = ""


class Responsibility(ResponsibilityFields, Row):
    title: str


class RhythmFields(BaseModel):
    """A stretch of an ordinary week: a job's hours, open time, or time that stays free."""

    responsibility_id: UUID | None = None
    days: Annotated[list[Weekday], Field(min_length=1, max_length=7)] = [1, 2, 3, 4, 5]
    starts: time = time(9)
    ends: time = time(17)
    takes: Literal["own", "any", "none"] = "any"


class RhythmIn(RhythmFields, In):
    title: Title
    role: Title | None = None
    """The job by name. One that isn't known yet is added to the user's roles."""


class RhythmPatch(RhythmFields, In):
    title: Title = ""
    role: Title | None = None


class Rhythm(RhythmFields, Row):
    title: str
    source: Literal["user", "chat", "learned"]
    active: bool


class PersonFields(BaseModel):
    area_id: UUID | None = None
    aliases: list[Title] = []
    relation: Text | None = None
    notes: Text | None = None
    contact: dict[Literal["email", "phone", "whatsapp"], str] = {}
    desired_contact_days: Annotated[int, Field(gt=0, le=3650)] | None = None
    last_contact_at: Moment | None = None


class PersonIn(PersonFields, In):
    name: Title


class PersonPatch(PersonFields, In):
    name: Title = ""


class Person(PersonFields, Row):
    name: str
    archived_at: datetime | None


class GoalFields(BaseModel):
    area_id: UUID | None = None
    why: Text | None = None
    horizon: Literal["short", "medium", "long"] = "medium"
    target_date: date | None = None
    status: Literal["active", "paused", "achieved", "dropped"] = "active"
    progress: Annotated[int, Field(ge=0, le=100)] = 0


class GoalIn(GoalFields, In):
    title: Title


class GoalPatch(GoalFields, In):
    title: Title = ""


class Goal(GoalFields, Row):
    title: str
    last_reviewed_at: datetime | None


class ProjectFields(BaseModel):
    area_id: UUID | None = None
    responsibility_id: UUID | None = None
    goal_id: UUID | None = None
    notes: Text | None = None
    status: Literal["active", "paused", "done", "dropped"] = "active"
    target_date: date | None = None


class ProjectIn(ProjectFields, In):
    title: Title


class ProjectPatch(ProjectFields, In):
    title: Title = ""


class Project(ProjectFields, Row):
    title: str


class HabitFields(BaseModel):
    area_id: UUID | None = None
    days: list[Weekday] = [1, 2, 3, 4, 5, 6, 7]
    preferred_time: time | None = None
    duration_minutes: Annotated[int, Field(ge=5, le=480)] = 30
    active: bool = True


class HabitIn(HabitFields, In):
    title: Title


class HabitPatch(HabitFields, In):
    title: Title = ""


class Habit(HabitFields, Row):
    title: str
    done_dates: list[date] = []


class HabitLogIn(In):
    done_on: date | None = None
    done: bool = True


# ---------------------------------------------------------------- planner
TaskStatus = Literal["todo", "in_progress", "done", "cancelled", "delegated"]


class TaskFields(BaseModel):
    area_id: UUID | None = None
    responsibility_id: UUID | None = None
    project_id: UUID | None = None
    goal_id: UUID | None = None
    notes: Text | None = None
    importance: Annotated[int, Field(ge=1, le=5)] = 3
    consequence_level: Annotated[int, Field(ge=0, le=3)] = 1
    miss_consequence: Text | None = None
    estimate_minutes: Annotated[int, Field(ge=5, le=6000)] | None = None
    due_at: Moment | None = None
    due_kind: Literal["hard", "soft", "none"] | None = None
    not_before: Moment | None = None
    daily_minutes: Annotated[int, Field(ge=10, le=600)] | None = None
    part_of_day: Literal["morning", "afternoon", "evening"] | None = None


class TaskIn(TaskFields, In):
    title: Title


class TaskPatch(TaskFields, In):
    title: Title = ""
    status: TaskStatus = "todo"
    delegated_to: UUID | None = None


class Task(TaskFields, Row):
    title: str
    status: TaskStatus
    due_kind: Literal["hard", "soft", "none"]
    estimate_source: Literal["user", "ai", "default"]
    actual_minutes: int | None
    delegated_to: UUID | None
    postponed_count: int
    completed_at: datetime | None
    source_message_id: UUID | None
    depends_on: list[UUID] = []
    why: str | None = None
    at_risk: bool = False


class TaskComplete(In):
    actual_minutes: Annotated[int, Field(ge=0, le=6000)] | None = None


class TaskPostpone(In):
    not_before: Moment
    due_at: Moment | None = None


class DependenciesIn(In):
    depends_on: Annotated[list[UUID], Field(max_length=20)]


class EventFields(BaseModel):
    area_id: UUID | None = None
    notes: Text | None = None
    location: Text | None = None
    all_day: bool = False
    flexibility: Literal["fixed", "flexible"] = "fixed"
    status: Literal["confirmed", "tentative", "cancelled"] = "confirmed"
    person_ids: list[UUID] = []


class EventIn(EventFields, In):
    title: Title
    starts_at: Moment
    ends_at: Moment


class EventPatch(EventFields, In):
    title: Title = ""
    starts_at: Moment | None = None
    ends_at: Moment | None = None


class Event(EventFields, Row):
    title: str
    starts_at: datetime
    ends_at: datetime
    source: Literal["alita", "google", "ics"]
    read_only: bool


class BlockPatch(In):
    starts_at: Moment | None = None
    ends_at: Moment | None = None
    is_locked: bool | None = None
    status: Literal["planned", "done", "missed"] | None = None


class BlockIn(In):
    task_id: UUID
    starts_at: Moment
    ends_at: Moment | None = None


class Block(Row):
    task_id: UUID | None
    habit_id: UUID | None
    title: str
    starts_at: datetime
    ends_at: datetime
    kind: Literal["work", "personal", "leisure", "habit"]
    status: Literal["planned", "done", "missed", "moved"]
    is_locked: bool


class CommitmentFields(BaseModel):
    person_id: UUID | None = None
    counterparty: Text | None = None
    task_id: UUID | None = None
    direction: Literal["i_owe", "they_owe"] = "i_owe"


class CommitmentIn(CommitmentFields, In):
    title: Title
    promised_due_at: Moment | None = None


CommitmentStatus = Literal["open", "renegotiating", "fulfilled", "cancelled"]


class CommitmentPatch(CommitmentFields, In):
    title: Title = ""
    promised_due_at: Moment | None = None
    proposed_due_at: Moment | None = None
    status: Literal["open", "renegotiating", "fulfilled", "cancelled"] = "open"


class Commitment(CommitmentFields, Row):
    title: str
    promised_due_at: datetime | None
    proposed_due_at: datetime | None
    status: Literal["open", "renegotiating", "fulfilled", "cancelled"]
    fulfilled_at: datetime | None
    who: str | None = None


class PlanOption(Out):
    kind: str
    label: str


class Declined(Out):
    message: str
    options: list[PlanOption]


class ConfirmNewDate(In):
    new_due_at: Moment


# ---------------------------------------------------------------- plans
Scope = Literal["today", "tomorrow", "week"]


class Capacity(Out):
    day: date
    usable: int
    planned: int
    open: int


class Protected(Out):
    title: str
    starts_at: datetime
    ends_at: datetime


class Planner(Out):
    events: list[Event]
    blocks: list[Block]
    due: list[Task]
    protected: list[Protected]
    capacity: list[Capacity]


class PlanChange(Out):
    task_id: UUID
    title: str
    starts_at: datetime
    ends_at: datetime
    block_id: UUID | None = None
    from_start: datetime | None = None
    from_end: datetime | None = None


class Unplaced(Out):
    task_id: UUID
    title: str
    needed: int
    available: int
    reason: str
    options: list[PlanOption]


class Clash(Out):
    first_id: UUID
    first_title: str
    second_id: UUID
    second_title: str
    second_kind: str
    starts_at: datetime
    ends_at: datetime


class Proposal(Out):
    id: UUID | None
    scope: Scope
    add: list[PlanChange]
    move: list[PlanChange]
    remove: list[PlanChange]
    unplaced: list[Unplaced]
    conflicts: list[Clash]
    summary: str


class ReplanIn(In):
    scope: Scope = "today"


class ApplyIn(In):
    proposal_id: UUID


class Recovered(Out):
    action: Literal["slot", "suggest_drop", "no_room"]
    message: str
    proposal: Proposal | None
    approval_id: UUID | None = None
    proposed_due_at: datetime | None = None


# ---------------------------------------------------------------- mind
MemoryKind = Literal[
    "fact", "episode", "commitment", "preference", "relationship", "behavior", "decision", "goal"
]


class MemoryIn(In):
    kind: MemoryKind = "fact"
    content: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    importance: Annotated[int, Field(ge=1, le=5)] = 3
    sensitivity: Literal["normal", "private"] = "normal"
    pinned: bool = False
    person_id: UUID | None = None


class MemoryPatch(In):
    kind: MemoryKind = "fact"
    content: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)
    ] = " "
    importance: Annotated[int, Field(ge=1, le=5)] = 3
    sensitivity: Literal["normal", "private"] = "normal"
    pinned: bool = False
    person_id: UUID | None = None


class Memory(Row):
    kind: MemoryKind
    content: str
    importance: int
    confidence: float
    sensitivity: Literal["normal", "private"]
    status: Literal["active", "superseded", "archived"]
    pinned: bool
    edited_by_user: bool
    person_id: UUID | None
    source_message_id: UUID | None
    source_text: str | None = None
    source_at: datetime | None = None
    last_confirmed_at: datetime
    expires_at: datetime | None


class DecisionOption(BaseModel):
    name: str
    upside: str | None = None
    downside: str | None = None
    risk: str | None = None


class DecisionFields(BaseModel):
    context: Text | None = None
    options: list[DecisionOption] = []
    recommendation: Text | None = None
    choice: Text | None = None
    reasoning: Text | None = None
    status: Literal["open", "decided", "dropped"] = "open"
    revisit_at: Moment | None = None


class DecisionIn(DecisionFields, In):
    title: Title


class DecisionPatch(DecisionFields, In):
    title: Title = ""


class Decision(DecisionFields, Row):
    title: str
    decided_at: datetime | None


# ---------------------------------------------------------------- chat
AgentSlug = Literal[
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
CardType = Literal[
    "question",
    "check_in",
    "week",
    "profile",
    "settings",
    "task_created",
    "task_updated",
    "event_created",
    "event_updated",
    "commitment",
    "plan_proposal",
    "conflict",
    "approval",
    "draft",
    "memory_saved",
    "decision",
    "research_queued",
    "reminder",
    "team",
    "action",
    "file",
    "work",
    "notice",
]


class CardAction(Out):
    kind: str
    label: str
    target: str | None = None


class CardLine(Out):
    label: str
    before: str | None = None
    after: str | None = None


class Card(Out):
    type: CardType
    title: str
    detail: str | None = None
    entity_id: UUID | None = None
    actions: list[CardAction] = []
    lines: list[CardLine] = []
    undo_activity_id: UUID | None = None
    # What became of it since: worked out when it is read, never stored.
    state: (
        Literal[
            "undone",
            "approved",
            "rejected",
            "expired",
            "answered",
            "skipped",
            "done",
            "missed",
            "moved",
            "working",
            "failed",
            "unsure",
            "stopped",
        ]
        | None
    ) = None
    # What the user said to a question, once they did.
    answer: str | None = None


EntityKind = Literal[
    "task", "event", "block", "commitment", "goal", "project", "person", "reminder", "file", "work"
]
ScreenName = Literal[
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


class PanelRow(Out):
    title: str
    detail: str | None = None
    at: datetime | None = None
    ends_at: datetime | None = None
    entity_type: EntityKind | None = None
    entity_id: UUID | None = None
    share: Annotated[float, Field(ge=0, le=1)] | None = None
    """How full or how far, for a bar."""
    tone: Literal["plain", "free", "late", "done"] = "plain"


class Panel(Out):
    """Something to look at beside the words. Always built by code from what is stored."""

    kind: Literal["timeline", "list", "progress"]
    title: str
    rows: list[PanelRow] = []
    note: str | None = None
    screen: ScreenName | None = None
    """Where the whole of it lives."""


class UiAction(Out):
    """What the app may do on its own. It never changes anything but the view."""

    type: Literal["navigate", "open_entity", "highlight"]
    screen: ScreenName | None = None
    entity_type: EntityKind | None = None
    entity_id: UUID | None = None
    day: date | None = None


DeviceKind = Literal["web", "android", "desktop"]


class Where(In):
    """What the user has in front of them while they talk."""

    device: DeviceKind = "web"
    device_id: UUID | None = None
    app: Annotated[str, StringConstraints(max_length=300)] | None = None
    """The window in front on their computer, if they switched that on."""
    screen: ScreenName | None = None
    day: date | None = None
    entity_type: EntityKind | None = None
    entity_id: UUID | None = None
    voice_mode: Literal["quick", "live", "dump"] | None = None


# ---------------------------------------------------------------- files
class FileLinks(BaseModel):
    """What a file belongs to."""

    project_id: UUID | None = None
    task_id: UUID | None = None
    person_id: UUID | None = None


class File(FileLinks, Row):
    name: str
    kind: Literal["pdf", "document", "spreadsheet", "text", "image", "audio"]
    mime: str
    size: int
    source: Literal["user", "alita", "capture"]
    state: Literal["waiting", "ready", "unreadable"]
    note: str | None
    private: bool
    expires_at: datetime | None


class FilePatch(FileLinks, In):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=190)] = (
        "File"
    )
    private: bool = False


class FileText(Out):
    text: str


class Message(Out):
    id: UUID
    conversation_id: UUID
    role: Literal["user", "alita"]
    content: str
    speech: str | None = None
    """What to say aloud, when that isn't the text."""
    panels: list[Panel] = []
    input_mode: Literal["text", "voice", "proactive"]
    cards: list[Card]
    files: list[File] = []
    status: Literal["complete", "queued", "processing", "failed"]
    client_message_id: UUID | None
    reply_to: UUID | None
    created_at: datetime


class ChatIn(In):
    conversation_id: UUID | None = None
    client_message_id: UUID
    text: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MESSAGE_CHARS)
    ]
    input_mode: Literal["text", "voice"] = "text"
    agent: AgentSlug | None = None
    think_harder: bool = False
    answering: UUID | None = None
    """The question this message answers, when one was tapped."""
    written_at: datetime | None = None
    """When the user pressed send, if the device had to hold on to it."""
    where: Where | None = None
    file_ids: Annotated[list[UUID], Field(max_length=5)] = []
    """Files that go with it, uploaded before."""


class AiStatus(Out):
    state: Literal["ready", "demo", "out_of_quota", "unavailable"]
    message: str | None = None
    resets_at: datetime | None = None


class ChatOut(Out):
    conversation_id: UUID
    user_message: Message
    reply: Message | None
    ai: AiStatus
    ui: list[UiAction] = []


class ChatStep(Out):
    """One line of the stream while she works on an answer. Every one of them really happened."""

    step: Literal["heard", "thinking", "asking", "using", "doing"]
    detail: str | None = None


class Trouble(Out):
    code: str
    message: str


class ChatEvent(Out):
    """One event of the stream: a step on the way, and at the end the answer or what went wrong."""

    step: ChatStep | None = None
    done: ChatOut | None = None
    error: Trouble | None = None


class Conversation(Row):
    title: str | None
    agent: AgentSlug | None
    last_message_at: datetime | None = None
    preview: str | None = None
    ai_calls: int = 0
    tokens_in: int = 0
    tokens_out: int = 0


HowItWent = Literal["finished", "progress", "missed"]


class CheckIn(Out):
    """Planned work whose time is over, and nobody has said how it went."""

    block_id: UUID
    task_id: UUID
    title: str
    starts_at: datetime
    ends_at: datetime


Repeats = Literal["none", "daily", "weekdays", "weekly"]


class OwnReminderIn(In):
    title: Title
    at: Moment
    repeats: Repeats = "none"
    task_id: UUID | None = None


class OwnReminderPatch(In):
    title: Title = ""
    at: Moment | None = None
    repeats: Repeats = "none"


class OwnReminder(Row):
    """Something the user asked to be told at a set time."""

    title: str
    at: datetime
    repeats: Repeats
    status: Literal["active", "done", "cancelled"]
    task_id: UUID | None


class CheckInIn(In):
    how: HowItWent


class Question(Row):
    """Something ALITA would like to know. Answered in chat, by tapping or in the user's words."""

    agent: AgentSlug
    question: str
    why: str | None
    options: list[str]
    status: Literal["open", "answered", "skipped"]
    entity_type: str | None
    entity_id: UUID | None
    asked_at: datetime


class Transcript(Out):
    text: str


class VoiceSessionIn(In):
    mode: Literal["quick", "live", "dump"] = "live"


class VoiceSession(Out):
    """A key for one live conversation. It opens nothing else and is worthless in minutes."""

    url: str
    token: str
    model: str
    expires_at: datetime


# ---------------------------------------------------------------- agents, approvals, activity
class Agent(Out):
    slug: AgentSlug
    name: str
    description: str
    enabled: bool
    can_disable: bool
    extra_instructions: str | None
    kept_to: list[str]
    """Which of the instructions code itself holds to, in words."""
    last_run_at: datetime | None
    last_summary: str | None


class AgentPatch(In):
    enabled: bool = True
    extra_instructions: Annotated[str, StringConstraints(max_length=1000)] | None = None


class AgentRun(Out):
    id: UUID
    agent: str
    trigger: Literal["chat", "schedule", "event", "user"]
    status: Literal["running", "done", "failed", "skipped"]
    summary: str | None
    llm_calls: int
    started_at: datetime
    finished_at: datetime | None


class Draft(Row):
    person_id: UUID | None
    commitment_id: UUID | None
    recipient: str | None
    channel: Literal["email", "whatsapp", "sms", "other"]
    subject: str | None
    body: str
    status: Literal["draft", "approved", "sent", "discarded"]
    sent_at: datetime | None
    contact: dict[str, str] = {}


class DraftPatch(In):
    recipient: Text | None = None
    channel: Literal["email", "whatsapp", "sms", "other"] = "other"
    subject: Text | None = None
    body: Text = ""
    status: Literal["discarded"] | None = None


class Approval(Row):
    agent: str
    action_type: str
    title: str
    rationale: str
    payload: dict[str, Any]
    lines: list[CardLine] = []
    draft: Draft | None = None
    status: Literal["pending", "approved", "rejected", "expired", "executed", "failed"]
    expires_at: datetime
    decided_at: datetime | None
    result: dict[str, Any] | None


class ApprovalEdit(In):
    title: Title | None = None
    details: Text | None = None
    subject: Text | None = None
    body: Text | None = None
    proposed_due_at: Moment | None = None
    starts_at: Moment | None = None
    ends_at: Moment | None = None


class ApproveIn(In):
    edits: ApprovalEdit | None = None


class ApproveOut(Out):
    approval: Approval
    message: str
    replaced_by: UUID | None = None
    activity_id: UUID | None = None
    action_id: UUID | None = None
    url: str | None = None


class Activity(Out):
    id: UUID
    actor: str
    action: str
    entity_type: str | None
    entity_id: UUID | None
    summary: str
    reason: str | None
    changes: list[CardLine] = []
    undoable: bool
    undone_at: datetime | None
    created_at: datetime


# ---------------------------------------------------------------- proactive
class InsightAction(Out):
    kind: str
    label: str


class Insight(Row):
    kind: str
    severity: Literal["low", "normal", "urgent"]
    title: str
    body: str
    entity_type: str | None
    entity_id: UUID | None
    actions: list[InsightAction]
    status: Literal["new", "shown", "acted", "dismissed", "snoozed"]
    snoozed_until: datetime | None


class ActIn(In):
    action: str


class ActOut(Out):
    message: str
    route: str | None = None
    prompt: str | None = None
    proposal: Proposal | None = None
    approval_id: UUID | None = None


class SnoozeIn(In):
    until: Moment | None = None


class Notification(Out):
    id: UUID
    insight_id: UUID | None
    title: str
    body: str
    data: dict[str, Any]
    urgent: bool
    status: Literal["pending", "sent", "failed", "suppressed"]
    sent_at: datetime | None
    read_at: datetime | None
    created_at: datetime


class ReadIn(In):
    ids: list[UUID] | None = None


class Reminder(Out):
    key: str
    title: str
    body: str
    at: datetime
    route: str
    urgent: bool = False
    task_id: UUID | None = None
    check_in: UUID | None = None
    """The planned work it asks about, so the phone can offer the answers as buttons."""


class Reminders(Out):
    items: list[Reminder]
    generated_at: datetime


class DeviceIn(In):
    platform: Literal["android", "ios", "web"]
    expo_push_token: Annotated[str, StringConstraints(max_length=200)] | None = None
    push_mode: Literal["remote", "local", "none"] = "none"


OfferName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
OfferNames = Annotated[list[OfferName], Field(max_length=30)]


class DeviceOffers(In):
    """Names only. Where they are stays on the device."""

    apps: OfferNames = []
    folders: OfferNames = []
    scripts: OfferNames = []


class DeviceHands(In):
    """What she may do on this device. The device decides, and checks it again itself."""

    platform: DeviceKind
    name: OfferName
    can: Annotated[list[str], Field(max_length=40)] = []
    offers: DeviceOffers = DeviceOffers()


class Device(Out):
    id: UUID
    platform: Literal["android", "ios", "web", "desktop"]
    push_mode: Literal["remote", "local", "none"]
    last_seen_at: datetime
    name: str | None
    can: list[str]
    offers: DeviceOffers
    here_at: datetime | None


class DeviceJob(Out):
    """Something to do on this device, now and once."""

    id: UUID
    tool: str
    args: dict[str, Any]


class DeviceReport(In):
    id: UUID
    ok: bool
    words: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class Review(Out):
    id: UUID
    kind: Literal["morning", "evening", "weekly"]
    period_start: date
    headline: str
    body: str
    suggestion: str | None = None
    questions: list[str] = []
    patterns: list[str] = []
    next_week_focus: list[str] = []
    generated_by: Literal["llm", "template"]
    created_at: datetime


class NextItem(Out):
    kind: Literal["event", "block", "due", "habit", "reminder"]
    id: UUID
    task_id: UUID | None = None
    title: str
    starts_at: datetime
    ends_at: datetime | None = None
    note: str


class Today(Out):
    day: date
    greeting: str
    name: str
    brief: Review | None
    weekly: Review | None
    """The review of the week, for the two days after it was written."""
    next: list[NextItem]
    attention: list[Insight]
    approvals: list[Approval]
    suggestion: Insight | None
    questions: list[Question]
    check_ins: list[CheckIn]
    pending_approvals: int
    unread_notifications: int
    free_minutes: int
    usable_minutes: int
    ai: AiStatus


# ---------------------------------------------------------------- life hub, research, integrations
class Life(Out):
    areas: list[Area]
    responsibilities: list[Responsibility]
    rhythms: list[Rhythm]
    goals: list[Goal]
    projects: list[Project]
    people: list[Person]
    habits: list[Habit]
    decisions: list[Decision]
    proposals: list[Approval]


class ResearchIn(In):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=500)]


class Finding(Out):
    claim: str
    source_ids: list[str]


class Source(Out):
    id: str
    title: str
    url: str


class Research(Row):
    question: str
    status: Literal["queued", "running", "done", "failed"]
    summary: str | None
    findings: list[Finding]
    sources: list[Source]
    limited: bool = False


class CalendarChoice(Out):
    id: str
    label: str
    on: bool
    writable: bool


class CalendarsIn(In):
    ids: Annotated[list[str], Field(max_length=250)]


class Integration(Out):
    provider: Literal["google_calendar", "ics", "github", "gmail"]
    status: Literal["connected", "needs_reauth", "disconnected", "unavailable"]
    last_synced_at: datetime | None = None
    last_error: str | None = None
    label: str | None = None
    calendars: list[CalendarChoice] = []


class IcsIn(In):
    url: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=2000)]


class AuthStart(Out):
    url: str


class GithubIn(In):
    token: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True,
            min_length=20,
            max_length=300,
            pattern=r"^(gh[a-z]_|github_pat_)\w+$",
        ),
    ]


# ---------------------------------------------------------------- tools
Level = Literal["never", "ask", "auto"]


class ToolInfo(Out):
    name: str
    group: str
    what: str
    risk: Literal["read", "prepare", "act", "send"]
    level: Level
    choices: list[Level]
    ready: bool
    """False: what it needs isn't connected, or the installation doesn't allow it."""


class GrantIn(In):
    level: Level


class McpServerIn(In):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    url: Annotated[str, StringConstraints(strip_whitespace=True, min_length=10, max_length=2000)]
    token: Annotated[str, StringConstraints(strip_whitespace=True, max_length=4000)] | None = None


class McpServer(Row):
    slug: str
    """What its tools start with: `mcp.<slug>.`"""
    name: str
    url: str
    status: Literal["connected", "needs_reauth", "failing"]
    last_error: str | None
    checked_at: datetime | None
    tools: list[str]


class Action(Row):
    """Something done outside, or about to be."""

    tool: str
    title: str
    status: Literal["waiting", "running", "done", "failed", "unsure"]
    result: str | None
    url: str | None
    started_at: datetime | None
    finished_at: datetime | None


# ---------------------------------------------------------------- work
RunStatus = Literal[
    "planning", "running", "waiting", "checking", "done", "partly", "failed", "cancelled"
]
Output = Literal["message", "docx", "xlsx", "md"]
Notify = Literal["always", "changes", "never"]
Every = Literal["day", "week", "month"]
Happening = Literal["calendar", "file", "task_done", "task_missed", "hook"]
Clock = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class WorkStep(Row):
    n: int
    title: str
    kind: Literal["think", "tool"]
    tool: str | None
    status: Literal["waiting", "running", "asking", "done", "failed", "skipped"]
    said: str | None
    file_id: UUID | None
    approval_id: UUID | None
    started_at: datetime | None
    finished_at: datetime | None


class WorkRun(Row):
    because: str | None
    status: RunStatus
    headline: str | None
    result: str | None
    note: str | None
    changed: bool | None
    file_id: UUID | None
    calls: int
    tokens_in: int
    tokens_out: int
    resumes_at: datetime | None
    started_at: datetime
    finished_at: datetime | None
    steps: list[WorkStep] = []


class Cadence(Out):
    every: Every
    at: str
    days: list[int] = []
    month_day: int = 1


class Work(Row):
    title: str
    goal: str
    skill: str | None
    repeats: Literal["once", "schedule", "event"]
    cadence: Cadence | None
    event: Happening | None
    when: str
    """In words: 'every Monday at 8 AM'."""
    output: Output
    notify: Notify
    status: Literal["active", "paused", "finished", "cancelled"]
    next_run_at: datetime | None
    expires_at: datetime | None
    runs: int
    has_hook: bool
    conversation_id: UUID | None
    recent: list[WorkRun] = []
    """The latest first. The list shows one, the thing itself ten."""


class WorkIn(In):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    goal: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
    skill: str | None = None
    every: Every | None = None
    at: Clock | None = None
    days: list[Weekday] = []
    month_day: Annotated[int, Field(ge=1, le=31)] | None = None
    event: Happening | None = None
    first_at: Moment | None = None
    expires_at: Moment | None = None
    output: Output | None = None
    notify: Notify = "always"


class WorkPatch(In):
    title: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
        | None
    ) = None
    goal: (
        Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
        | None
    ) = None
    every: Every | None = None
    at: Clock | None = None
    days: list[Weekday] | None = None
    month_day: Annotated[int, Field(ge=1, le=31)] | None = None
    expires_at: Moment | None = None
    output: Output | None = None
    notify: Notify | None = None


class Hook(Out):
    url: str
    """Shown this once."""


class Accepted(Out):
    ok: bool = True


class Skill(Out):
    slug: str
    name: str
    what: str
    instructions: str
    tools: list[str]
    output: Output
    enabled: bool
    built_in: bool


class SkillIn(In):
    text: Annotated[str, StringConstraints(min_length=10, max_length=24_000)]
    """A SKILL.md: name and description between two ---, then how it is done."""


class SkillPatch(In):
    enabled: bool


class ModelUse(Out):
    role: Literal["main", "backup", "smart"]
    model: str
    used: int
    limit: int
    available: bool


class AiUsage(Out):
    status: AiStatus
    models: list[ModelUse]
    resets_at: datetime
    background_share: float


class HealthDeep(Out):
    ok: bool
    database: bool
    models: dict[str, bool]
    late_jobs: int
    dead_jobs: int
    ai: AiUsage
