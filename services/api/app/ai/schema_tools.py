"""Slims a Pydantic schema down to what Gemini accepts. Full validation still happens locally.

Gemini answers 400 ("too many states") when a schema this wide also carries bounds and patterns,
so those travel as words in the descriptions instead.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Any

from pydantic import BaseModel

DROP = {
    *("title", "default", "pattern", "maxLength", "minLength", "additionalProperties"),
    *("minimum", "maximum", "minItems", "maxItems"),
}
LOCAL_TIME = "YYYY-MM-DDTHH:MM"
# Left out, these mean "no", and she asks for an OK on what she was just told.
ALWAYS_SAID = {"user_confirmed", "user_said"}
# Most answers have none of these, but saying so makes the model think of it.
OR_NONE = {"decision", "settings"}


def _hint(node: dict[str, Any]) -> str:
    """The constraints Gemini can't take as constraints."""
    if "T" in node.get("pattern", ""):
        return LOCAL_TIME
    if "minimum" in node and "maximum" in node:
        return f"{node['minimum']} to {node['maximum']}"
    if "maxLength" in node:
        return f"max {node['maxLength']} characters"
    return ""


def _clean(node: Any, defs: dict[str, Any]) -> Any:
    if isinstance(node, list):
        return [_clean(n, defs) for n in node]
    if not isinstance(node, dict):
        return node
    if "$ref" in node:
        return _clean(defs[node["$ref"].rsplit("/", 1)[-1]], defs)
    if "anyOf" in node:
        # Optional[X] becomes X that may be null, which is shorter and widely supported.
        options = [o for o in node["anyOf"] if o.get("type") != "null"]
        if len(options) == 1:
            merged = {**{k: v for k, v in node.items() if k != "anyOf"}, **options[0]}
            out = _clean(merged, defs)
            if "$ref" not in options[0] and isinstance(out.get("type"), str):
                out["type"] = [out["type"], "null"]
            return out
    out = {}
    for key, value in node.items():
        if key in DROP or key == "$defs":
            continue
        if key == "properties":
            out[key] = {name: _clean(v, defs) for name, v in value.items()}
        else:
            out[key] = _clean(value, defs)
    said = ALWAYS_SAID & set(out.get("properties", {}))
    if said:
        out["required"] = [*out.get("required", []), *sorted(said)]
    hint = _hint(node)
    if hint:
        out["description"] = f"{out['description']}. {hint}" if out.get("description") else hint
    return out


@lru_cache
def _build(schema: type[BaseModel]) -> dict[str, Any]:
    full = schema.model_json_schema()
    cleaned: dict[str, Any] = _clean(full, full.get("$defs", {}))
    # An optional list or choice is one the model forgets. An empty one costs two tokens.
    lists = [n for n, p in cleaned["properties"].items() if p.get("type") == "array" or "enum" in p]
    for name in OR_NONE & set(cleaned["properties"]):
        cleaned["properties"][name]["type"] = ["object", "null"]
        lists.append(name)
    needed = {*cleaned.get("required", []), *lists}
    cleaned["required"] = [n for n in cleaned["properties"] if n in needed]
    return cleaned


def sendable(schema: type[BaseModel]) -> dict[str, Any]:
    return _build(schema)
