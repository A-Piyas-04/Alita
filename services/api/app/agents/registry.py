"""Who does what. An agent is a responsibility with its own code, not a separate model."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class Agent:
    slug: str
    name: str
    description: str
    owns: tuple[str, ...]
    can_disable: bool = True


AGENTS: tuple[Agent, ...] = (
    Agent(
        "planning",
        "Planning",
        "Turns what you say into a day that really fits, and moves work when life happens.",
        ("tasks", "events", "blocks", "replan"),
        can_disable=False,
    ),
    Agent(
        "memory",
        "Memory",
        "Remembers what matters, corrects itself, and forgets when you say so.",
        ("memories", "responsibility", "life_area"),
        can_disable=False,
    ),
    Agent(
        "monitoring",
        "Monitoring",
        "Watches deadlines, overlaps and slipping work, and speaks up early.",
        ("signals",),
        can_disable=False,
    ),
    Agent(
        "communication",
        "Communication",
        "Tracks promises, drafts messages for you to send, and notices missing answers.",
        ("commitments", "drafts"),
    ),
    Agent(
        "decision",
        "Decision",
        "Lays out options and trade-offs, recommends one, and remembers why.",
        ("decision",),
    ),
    Agent(
        "goal",
        "Goals",
        "Ties daily work to your goals and projects, and asks about the quiet ones.",
        ("goal", "project"),
    ),
    Agent(
        "personal_life",
        "Personal life",
        "Looks after people, habits and rest, so work doesn't take it all.",
        ("person", "habit"),
    ),
    Agent(
        "research",
        "Research",
        "Looks things up in the background and comes back with sources.",
        ("research",),
    ),
    Agent(
        "automation",
        "Automation",
        "Carries out what you approve, such as adding an event to your calendar.",
        ("approvals", "calendar"),
    ),
)
BY_SLUG = {a.slug: a for a in AGENTS}
