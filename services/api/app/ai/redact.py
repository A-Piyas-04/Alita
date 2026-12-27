"""Hides obvious secrets before anything is stored or sent."""

from __future__ import annotations

import re

HIDDEN = "[hidden]"

CARD = re.compile(r"(?<![\d.])(?:\d[ -]?){12,18}\d(?![\d.])")
SECRET_WORDS = (
    r"pin|pincode|passcode|password|passwd|pwd|pass\s?word|otp|cvv|cvc|one[- ]time code"
    r"|verification code|security code|nid|national id|passport(?: number)?|ssn|account number"
    r"|পিন|পাসওয়ার্ড|ওটিপি"
)
# "my bank pin is 4821", "OTP: 123456", "4821 is my pin"
AFTER = re.compile(
    rf"\b(?P<label>{SECRET_WORDS})\b(?P<gap>(?:\s*(?:number|no\.?|code|is|was|=|:|-|to|হল|হলো)\s*)+"
    r"|\s+)(?P<value>\S*\d[\w-]*)",
    re.IGNORECASE,
)
PASSWORD = re.compile(
    r"\b(?P<label>password|passwd|pwd|passcode|pass\s?word)\b(?P<gap>\s*(?:is|was|=|:)\s*)"
    r"(?P<value>[\"']?[^\s\"',;]{3,}[\"']?)",
    re.IGNORECASE,
)
BEFORE = re.compile(
    rf"(?P<value>\b\d{{3,}}\b)(?P<gap>\s+(?:is|was)\s+(?:my|the|our)\s+(?:\w+\s+){{0,2}})"
    rf"(?P<label>(?:{SECRET_WORDS})\b)",
    re.IGNORECASE,
)
KEYS = re.compile(
    r"\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{30,}|AQ\.[0-9A-Za-z_-]{20,}"
    r"|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[0-9A-Z]{16}"
    r"|xox[abprs]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}"
    r"|-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$))"
)
TIME_OR_DATE = re.compile(r"^\d{1,2}(?::\d{2})?(?:am|pm)?[.,;!?]?$", re.IGNORECASE)


def _luhn(digits: str) -> bool:
    total = 0
    for i, ch in enumerate(reversed(digits)):
        n = int(ch)
        if i % 2:
            n = n * 2 - 9 if n > 4 else n * 2
        total += n
    return total % 10 == 0


def redact(text: str) -> tuple[str, bool]:
    """The text with secrets replaced, and whether anything was."""

    def card(match: re.Match[str]) -> str:
        digits = re.sub(r"\D", "", match.group())
        return HIDDEN if 13 <= len(digits) <= 19 and _luhn(digits) else match.group()

    def labelled(match: re.Match[str]) -> str:
        # "pin me at 5" and "password reset 10am" are not secrets.
        if TIME_OR_DATE.match(match.group("value")):
            return match.group()
        return f"{match.group('label')}{match.group('gap')}{HIDDEN}"

    out = KEYS.sub(HIDDEN, text)
    out = CARD.sub(card, out)
    out = PASSWORD.sub(lambda g: f"{g.group('label')}{g.group('gap')}{HIDDEN}", out)
    out = AFTER.sub(labelled, out)
    out = BEFORE.sub(lambda g: f"{HIDDEN}{g.group('gap')}{g.group('label')}", out)
    return out, out != text
