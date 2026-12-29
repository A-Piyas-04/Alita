"""How much thinking a message gets, decided by code before any model is asked.

Length alone says nothing: a long story can be simple, and "should I quit?" is not.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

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
# In a long message one such word can be in passing. These ask for help whatever is around them.
PLEA = re.compile(
    r"\b(?:should i|what do you think|what would you|where do i (?:start|begin)|overwhelm\w*"
    r"|help me|how (?:do|can|should|would) i|can'?t (?:cope|keep up|do this)|priorit\w+"
    r"|plan (?:my|the|out)|sort (?:it|this) out|figure out)\b",
    re.IGNORECASE,
)
# "How does my day look?" wants to see it, not to have it thought over.
LOOK = re.compile(
    r"(?:how|what)(?:'s|’s| is| does| do| will)? (?:my|the) (?:\w+ )?(?:week|month|day|schedule)"
    r"[\w ]*\b(?:look|like|today|tomorrow|week)?[ ?.!]*"
    r"|(?:tell|show|read) me (?:about )?my (?:week|month|day|schedule)[\w ]*[?.!]*",
    re.IGNORECASE,
)
# In a conversation nobody waits half a minute, unless they said they would.
TAKE_TIME = re.compile(
    r"\b(?:take your time|think (?:it |this |that |about it |about this )?"
    r"(?:harder|through|over|properly|carefully)|ask (?:your|the) team|really think)\b",
    re.IGNORECASE,
)
LONG = 60  # words
WIDE = 150
SEVERAL = 3


@dataclass(frozen=True, slots=True)
class Route:
    team: bool  # worth several specialists at once
    wide: bool  # sees more of what is known and said before


def route(message: str, harder: bool = False, talking: bool = False) -> Route:
    words = len(message.split())
    harder = harder or bool(TAKE_TIME.search(message))
    if talking or LOOK.fullmatch(message.strip()):
        team = False
    elif words < LONG:
        team = words >= 5 and bool(BROAD.search(message))
    else:
        hits = {h.lower() for h in BROAD.findall(message)}
        team = bool(PLEA.search(message)) or len(hits) >= SEVERAL
    return Route(team=harder or team, wide=harder or team or words >= WIDE)
