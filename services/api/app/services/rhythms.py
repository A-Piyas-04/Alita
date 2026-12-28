"""The stretches of an ordinary week: a job's hours, open time, and time that stays free."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from ..db import Row, Tx
from ..errors import ApiError

MAX_RHYTHMS = 40


def check(tx: Tx, values: Mapping[str, Any], current: Row | None = None) -> dict[str, Any]:
    """The rules a person would expect, said in words before the database says them in codes."""
    data = dict(values)
    after = {**(current or {}), **data}
    if after.get("starts") == after.get("ends"):
        raise ApiError("invalid", "The end has to be a different time from the start.")
    if after.get("takes") == "own" and not after.get("responsibility_id"):
        raise ApiError("invalid", "Say which job or role these hours belong to.")
    if data.get("days"):
        data["days"] = sorted(set(data["days"]))
    if (
        current is None
        and tx.value("select count(*) from rhythms where user_id = %(uid)s and active")
        >= MAX_RHYTHMS
    ):
        raise ApiError("invalid", "That's a very full week. Change one of these times instead.")
    return data
