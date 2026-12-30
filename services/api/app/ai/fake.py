"""The demo brain: used by tests, and by the app when no Gemini key is set.

It is a small rule-based reader, not a model. It handles everyday sentences well enough to try
the app, and tests can queue exact answers for it.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
from collections import deque
from collections.abc import Callable, Sequence
from datetime import date, datetime, timedelta
from typing import Any

WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
NOW_LINE = re.compile(r"^Now: \w+ (\d{4}-\d{2}-\d{2}T\d{2}:\d{2})", re.MULTILINE)
WRITTEN_LINE = re.compile(r"^\[Written \w+ (\d{4}-\d{2}-\d{2}T\d{2}:\d{2}) [^\]]*\]\s*")
CLOCK = re.compile(r"\b(?:at|around)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b", re.IGNORECASE)
EVENT = re.compile(
    r"\b(meeting|appointment|class|exam|interview|demo|lunch|dinner|call at)\b", re.I
)
WORK = re.compile(
    r"\b(finish|send|call|write|prepare|submit|buy|pay|review|study|fix|build|read|book|email"
    r"|clean|update|complete|do)\b.*",
    re.IGNORECASE,
)
SPLIT = re.compile(r"(?:[.;!?]\s+|,\s*(?:and\s+)?|\s+and\s+(?:also\s+)?)", re.IGNORECASE)
LEAD = re.compile(
    r"^(?:alita|hey|i|also|really|need to|have to|must|should|want to|i'll|please|my|to|a|an|the"
    r"|also need to|have)\b[\s,]*",
    re.IGNORECASE,
)

Script = str | dict[str, Any] | Exception | Callable[[str], Any]


class FakeProvider:
    likeness = (0.4, 0.5)

    def __init__(self) -> None:
        self.scripts: deque[Script] = deque()
        self.specialists: list[str] = []
        self.advice: Callable[[str], Any] = lambda _: {"sees": "", "ideas": []}
        self.prompts: list[str] = []
        self.embedded: list[str] = []
        self.media: list[Any] = []  # pictures and recordings it was shown
        self.calls: list[tuple[str, str]] = []
        self.live: list[Any] = []
        self.live_token: str | None = None  # the demo brain has no voice of its own

    def script(self, *answers: Script) -> None:
        self.scripts.extend(answers)

    def _reply(self, text: str) -> Any:
        from .gateway import Reply

        return Reply(text, 100, 50)

    def generate(
        self,
        model: str,
        prompt: str,
        schema: dict[str, Any],
        smart: bool,
        purpose: str,
        media: Sequence[Any] = (),
    ) -> Any:
        if purpose == "advise":  # several at once, so they don't stand in the queue
            self.specialists.append(prompt)
            answer = self.advice(prompt)
            if isinstance(answer, Exception):
                raise answer
            return self._reply(json.dumps(answer))
        self.prompts.append(prompt)
        self.calls.append((purpose, model))
        self.media.extend(media)
        if self.scripts:
            answer = self.scripts.popleft()
            if callable(answer) and not isinstance(answer, Exception):
                answer = answer(prompt)
            if isinstance(answer, Exception):
                raise answer
            return self._reply(answer if isinstance(answer, str) else json.dumps(answer))
        return self._reply(json.dumps(self.improvise(purpose, prompt)))

    def embed(self, model: str, texts: Sequence[str]) -> list[list[float]]:
        self.embedded.extend(texts)
        return [bag_of_words(t) for t in texts]

    def transcribe(self, model: str, audio: bytes, mime: str, language: str) -> Any:
        return self._reply("This is the demo brain, so I can't hear recordings yet.")

    def open_live(self, model: str, words: Any) -> str | None:
        self.live.append(words)
        return self.live_token

    def exists(self, model: str) -> bool:
        return True

    def improvise(self, purpose: str, prompt: str) -> dict[str, Any]:
        if purpose in ("chat", "hard_decision"):
            return read_message(prompt)
        if purpose == "summary":
            return {"summary": "Earlier messages were about plans and tasks."}
        if purpose == "read_file":
            return {"what": "The demo brain can't look at pictures or listen to recordings."}
        if purpose == "research":
            return {
                "summary": "The demo brain can't weigh sources. Add a Gemini key for that.",
                "findings": [],
                "unknowns": [],
            }
        if purpose == "work":
            return _work(prompt)
        # Empty text makes the caller use its template, which is honest and complete.
        return {"headline": "", "body": ""}


def _work(prompt: str) -> dict[str, Any]:
    """One honest step, so a piece of work can be watched from start to end without a key."""
    if prompt.startswith("# Planning"):
        steps = [
            {
                "n": 1,
                "title": "Look at what is on your list",
                "kind": "tool",
                "tool": "alita.look",
                "args": [{"name": "what", "value": "tasks"}],
            }
        ]
        return {"steps": steps}
    if prompt.startswith("# One step"):
        return {"said": "Nothing to add", "text": "The demo brain can't write this."}
    return {
        "complete": False,
        "missing": "Add a Gemini key and I can really do this.",
        "headline": "Only a demo so far",
        "summary": "I'm running on my demo brain, so I looked at your list and stopped there.",
    }


def bag_of_words(text: str) -> list[float]:
    """A crude embedding: shared words make vectors similar, which is all the tests need."""
    body = re.sub(r"^(title: \w+ \| text:|task: search result \| query:)", "", text)
    vector = [0.0] * 768
    for word in re.findall(r"\w{3,}", body.lower()):
        vector[int(hashlib.md5(word.encode()).hexdigest(), 16) % 768] += 1.0
    norm = math.sqrt(sum(v * v for v in vector)) or 1.0
    if not any(vector):
        vector[0] = 1.0
    return [v / norm for v in vector]


def _day(text: str, today: date) -> tuple[date | None, bool]:
    """The day a phrase means, and whether 'before' makes it the day earlier."""
    low = text.lower()
    if "tomorrow" in low:
        return today + timedelta(days=1), False
    if "today" in low or "tonight" in low:
        return today, False
    for i, name in enumerate(WEEKDAYS):
        if name in low:
            ahead = (i - today.weekday()) % 7 or 7
            return today + timedelta(days=ahead), f"before {name}" in low
    return None, False


def read_message(prompt: str) -> dict[str, Any]:
    message = prompt.rsplit("# NEW MESSAGE", 1)[-1].split("\n", 1)[-1].strip()
    held = WRITTEN_LINE.match(message)
    message = message[held.end() :] if held else message
    found = NOW_LINE.search(prompt)
    now = (
        datetime.fromisoformat(found.group(1))
        if found
        else datetime.fromisoformat("2027-01-11T09:00")
    )
    said = datetime.fromisoformat(held.group(1)) if held else now
    tasks: list[dict[str, Any]] = []
    events: list[dict[str, Any]] = []
    for part in SPLIT.split(message):
        phrase = part.strip(" .,!?")
        clock = CLOCK.search(phrase)
        day, earlier = _day(phrase, said.date())
        core = phrase
        while (shorter := LEAD.sub("", core)) != core:
            core = shorter
        title = re.sub(
            r"\b(tomorrow|today|tonight|in the evening|(?:before|by|on) \w+day|at \d+.*)\b.*$",
            "",
            core,
            flags=re.IGNORECASE,
        ).strip(" .,")
        title = re.sub(r"\s+(?:by|before|on|at|for|until|in)$", "", title, flags=re.IGNORECASE)
        if EVENT.search(phrase) and clock:
            hour = int(clock.group(1)) % 12 if clock.group(3) else int(clock.group(1))
            if (clock.group(3) or "").lower() == "pm" or (not clock.group(3) and 0 < hour < 7):
                hour += 12
            start = datetime.combine(day or said.date(), datetime.min.time()).replace(
                hour=hour % 24, minute=int(clock.group(2) or 0)
            )
            if start < said:
                start += timedelta(days=1)
            if start < now:
                continue
            name = (title or "Meeting")[:80]
            events.append(
                {
                    "ref": f"N{len(tasks) + len(events) + 1}",
                    "title": name[0].upper() + name[1:],
                    "start": start.strftime("%Y-%m-%dT%H:%M"),
                    "end": (start + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M"),
                }
            )
        elif WORK.match(core) and title:
            due = (day - timedelta(days=1) if earlier else day) if day else None
            tasks.append(
                {
                    "ref": f"N{len(tasks) + len(events) + 1}",
                    "title": (title[0].upper() + title[1:])[:120],
                    "due": f"{due}T23:59" if due and due >= now.date() else None,
                    "due_kind": "hard" if due and due >= now.date() else "none",
                }
            )
    if not tasks and not events:
        reply = (
            "I'm running on my demo brain, so I only catch simple plans like "
            "“finish the report by Thursday”. Add a Gemini key and I can really help."
        )
        return {"reply": reply}
    count = len(tasks) + len(events)
    return {
        "reply": f"I picked out {count} thing{'s' if count != 1 else ''} to fit in.",
        "tasks_create": tasks,
        "events_create": events,
        "replan": "week",
    }
