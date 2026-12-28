"""Builds prompts from the files in `prompts/`, which mirror spec/prompts."""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from functools import lru_cache
from pathlib import Path
from typing import Any

FOLDER = Path(__file__).parent / "prompts"
COMMENT = re.compile(r"<!--.*?-->\s*", re.DOTALL)


@lru_cache
def template(name: str) -> str:
    return COMMENT.sub("", (FOLDER / f"{name}.md").read_text(encoding="utf-8")).strip()


def fill(name: str, values: Mapping[str, Any]) -> str:
    """Single pass, so a value that happens to contain {{...}} is never expanded."""
    return re.sub(r"\{\{(\w+)\}\}", lambda g: str(values.get(g.group(1), "")), template(name))


def fragments(enabled: Mapping[str, str | None], first: str | None = None) -> str:
    """Prompt parts for the agents that are on. A direct thread puts its agent first."""
    order = sorted(enabled, key=lambda a: (a != first, a))
    parts = []
    for agent in order:
        text = template(f"agents/{agent}")
        extra = enabled[agent]
        if extra:
            text += f"\nUser preferences for this agent: {extra.strip()}"
        parts.append(text)
    if first in enabled:
        parts.insert(
            0,
            f"The user opened a direct thread with the {str(first).replace('_', ' ')} agent. "
            "Answer with that focus, still as ALITA.",
        )
    return "\n\n".join(parts)


def chat(display_name: str, agent_fragments: str, context: str) -> str:
    return fill(
        "system",
        {
            "display_name": display_name or "the user",
            "agent_fragments": agent_fragments,
            "context": context,
        },
    )


def specialist(agent: str, name: str, display_name: str, extra: str | None, context: str) -> str:
    return fill(
        "team/specialist",
        {
            "agent": name,
            "display_name": display_name or "the user",
            "lens": template(f"team/{agent}"),
            "extra": f"What the user wants from you: {extra.strip()}" if extra else "",
            "context": context,
        },
    )


def with_facts(name: str, facts: Mapping[str, Any], **values: str) -> str:
    return fill(name, {**values, "facts_json": json.dumps(facts, ensure_ascii=False, default=str)})


REPAIR = """

---
Your previous answer could not be used: {problem}
Return the complete corrected JSON object. Use only handles from CONTEXT."""


def repair(prompt: str, problem: str) -> str:
    return prompt + REPAIR.format(problem=problem[:800])
