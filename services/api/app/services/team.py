"""Several specialists look at the same moment at the same time, each from their own side.

Each is a model call of its own with a run of its own, so the Agents screen shows what they really
did. ALITA hears them all, and she alone decides: a specialist can't change anything.
"""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Callable, Mapping, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from contextvars import copy_context
from dataclasses import dataclass
from uuid import UUID

from .. import models as m
from ..ai import gateway, ledger, prompt
from ..ai.schemas import Advice
from ..config import get_settings
from ..db import user_tx
from . import runs

log = logging.getLogger("alita")
MOST = 4
# Whoever isn't back by then is left out. Once half of them have spoken, the rest get a moment.
PATIENCE = 15.0
A_MOMENT = 3.0
SPARE = 0.8  # of a day's requests: the last part is kept for plain conversation

NAMES = {
    "planning": "Planning",
    "personal_life": "Personal life",
    "goal": "Goals",
    "monitoring": "Monitoring",
    "memory": "Memory",
    "decision": "Decision",
    "communication": "Communication",
}
# Who has most to say about what. The order is who joins when nothing in the message decides it.
ABOUT = {
    "planning": r"plan|schedul|week|month|day|time|hours|fit|organi[sz]|when|busy|routine",
    "personal_life": r"tired|rest|sleep|family|wife|husband|kids?|mother|father|friend|health|gym"
    r"|fun|holiday|burn|stress|overwhelm|exhaust|lonely|sick|free time|balance",
    "monitoring": r"late|deadline|behind|miss|slip|overdue|risk|enough time|everything|too much",
    "goal": r"goal|dream|career|learn|grow|future|business|side project|stuck|progress|own project",
    "decision": r"should i|decide|choose|choice|or not|better|worth|quit|accept|offer|instead|torn",
    "communication": r"promis|client|boss|manager|colleague|tell (?:him|her|them)|reply|email|wait",
    "memory": r"always|never|usually|again|remember|last time|every time|why do i|how am i",
}
# A day or a life at stake, rather than one thing to write down.
BROAD = re.compile(
    r"\b(?:plan (?:my|the|a|out)|my (?:week|month|day|life|time|schedule)|organi[sz]e"
    r"|sort (?:it|this|out)|figure out|overwhelm\w*|too much|so much|stuck|burn\w* ?out"
    r"|priorit\w+|should i|what do you think|what would you|how (?:do|can|should|would) i"
    r"|advi[cs]e|suggest\w*|rearrang\w*|re-?plan|juggl\w*|balance|catch up|fall\w* behind"
    r"|tired|exhaust\w*|worn out|no energy|can'?t (?:cope|keep up|do this)|(?:not|n't) sle\w+"
    r"|where do i (?:start|begin)|analy[sz]e|look at (?:everything|my)|help me)\b",
    re.IGNORECASE,
)
LONG = 60  # words: someone pouring out their head


@dataclass(frozen=True, slots=True)
class View:
    agent: str
    advice: Advice


def deserves(message: str, harder: bool = False) -> bool:
    """Obvious cases go to the team at once. For the rest ALITA can ask for them herself."""
    words = message.split()
    return harder or len(words) >= LONG or (len(words) >= 5 and bool(BROAD.search(message)))


def pick(message: str, enabled: Mapping[str, object], first: str | None = None) -> list[str]:
    low = message.lower()
    order = list(ABOUT)

    def rank(agent: str) -> tuple[bool, int, int]:
        hits = len(set(re.findall(rf"\b(?:{ABOUT[agent]})", low)))
        return (agent != first, -hits, order.index(agent))

    return sorted((a for a in order if a in enabled), key=rank)[:MOST]


def available() -> bool:
    s = get_settings()
    if s.llm_mode == "down":
        return False
    main, own = ledger.usage(s.gemini_model_main), ledger.usage(s.gemini_model_team)
    return all(u.available and u.used + MOST <= u.limit * SPARE for u in (main, own))


def consult(
    user_id: UUID,
    ctx: str,
    agents: Sequence[str],
    *,
    display_name: str,
    extra: Mapping[str, str | None],
    plain: Callable[[str], str],
    trigger: runs.Trigger = "chat",
    message_id: UUID | str | None = None,
) -> list[View]:
    """Asks them all at once. No transaction is open while they think, and nobody is waited for
    longer than it is worth."""
    if not agents:
        return []
    with user_tx(user_id) as tx:
        ids = {a: runs.begin(tx, a, trigger, message_id) for a in agents}

    def think(seat: int, agent: str) -> Advice:
        text = prompt.specialist(agent, NAMES[agent], display_name, extra.get(agent), ctx)
        return gateway.generate("advise", text, Advice, waiting=trigger == "chat", seat=seat)

    pool = ThreadPoolExecutor(len(agents), thread_name_prefix="team")
    jobs = {a: pool.submit(copy_context().run, think, i, a) for i, a in enumerate(agents)}
    _hear(set(jobs.values()))
    pool.shutdown(wait=False, cancel_futures=True)

    views = []
    with user_tx(user_id) as tx:
        for agent, job in jobs.items():
            advice = None
            if job.done() and not job.cancelled() and job.exception() is None:
                advice = job.result()
            elif job.done() and not job.cancelled():
                log.info("specialist left out: %s %s", agent, type(job.exception()).__name__)
            if advice is None:
                runs.finish(tx, ids[agent], "failed", "Didn't get back in time")
                continue
            advice.sees = plain(advice.sees or next((i.what for i in advice.ideas), ""))
            runs.finish(tx, ids[agent], "done", advice.sees or "Looked, nothing to add")
            if advice.sees:
                views.append(View(agent, advice))
    return views


def _hear(jobs: set[Future[Advice]]) -> None:
    started = time.monotonic()
    until, waiting, half = started + PATIENCE, jobs, len(jobs) / 2
    while waiting and (left := until - time.monotonic()) > 0:
        done, waiting = wait(waiting, timeout=left, return_when=FIRST_COMPLETED)
        if done and len(waiting) <= half:
            until = min(until, time.monotonic() + A_MOMENT)


def words(views: Sequence[View]) -> str:
    """What ALITA reads."""
    out = []
    for v in views:
        lines = [f"## {NAMES[v.agent]}", v.advice.sees]
        lines += [f"- ({i.weight}) {i.what} Because: {i.because}" for i in v.advice.ideas]
        if v.advice.risk:
            lines.append(f"Risk: {v.advice.risk}")
        if v.advice.ask:
            lines.append(f"Would ask: {v.advice.ask}")
        out.append("\n".join(x for x in lines if x))
    return prompt.fill("team/advice", {"views": "\n\n".join(out)})


def card(views: Sequence[View]) -> m.Card:
    """What the user sees of it: who looked, and what each of them saw."""
    return m.Card(
        type="team",
        title="How I got there",
        detail=f"{len(views)} of my specialists looked at this at the same time.",
        lines=[m.CardLine(label=NAMES[v.agent], after=v.advice.sees) for v in views],
    )
