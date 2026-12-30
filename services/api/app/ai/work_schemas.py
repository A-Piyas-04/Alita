"""What the model says while working on its own: a plan, a step, and whether it is done."""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from .schemas import M, ToolArg


class PlannedStep(M):
    n: int = Field(description="Its number: 1, 2, 3...")
    title: str = Field(max_length=200, description="What happens, in words they understand")
    kind: Literal["tool", "think"]
    tool: str | None = Field(None, description="Exact name, for kind tool")
    args: list[ToolArg] = Field(default_factory=list, max_length=12)
    instructions: str = Field("", description="For kind think: what exactly should come out")
    after: list[int] = Field(default_factory=list, description="Numbers of the steps it needs")


class WorkPlan(M):
    steps: list[PlannedStep] = Field(max_length=12)
    cannot: str = Field("", description="What can't be done here, and why. Empty if nothing")


class Thought(M):
    said: str = Field(description="One short line about what this step brought")
    text: str = Field(description="What the step was for, complete, in Markdown")


class Verdict(M):
    more: list[PlannedStep] = Field(default_factory=list, max_length=4)
    complete: bool
    missing: str = ""
    changed: bool = True
    headline: str
    summary: str
    document: str = ""
