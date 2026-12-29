"""Text for the eye turned into words for the ear."""

from __future__ import annotations

import re

LINK = re.compile(r"\[([^\]]+)\]\((?:https?://|/)[^)]*\)")
URL = re.compile(r"https?://\S+")
MARKS = re.compile(r"(?m)^\s*(?:[-*•]|\d+[.)]|#{1,6}|>)\s+")
STYLE = re.compile(r"[*_`#|]{1,3}")
SENTENCE = re.compile(r"[^.!?।\n]+[.!?।]*[\"”’)]*\s*")
SENTENCES = 6
REST = "The rest is on your screen."


def aloud(text: str, most: int = SENTENCES) -> str:
    """Without marks nobody can hear. A long answer is cut at a sentence, and she says so."""
    said = STYLE.sub("", MARKS.sub("", URL.sub("the link", LINK.sub(r"\1", text))))
    said = re.sub(r"[ \t]+", " ", re.sub(r"\s*\n+\s*", "\n", said)).strip()
    parts = [p.strip() for p in SENTENCE.findall(said) if p.strip()]
    if len(parts) <= most + 1:
        return " ".join(parts)
    return " ".join([*parts[:most], REST])
