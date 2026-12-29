"""Runs the conversation scenarios against the real model and records what it said.

    pnpm eval                 all of them, about one request each
    pnpm eval -- small_talk   only these

The recordings let the ordinary tests check the same expectations without a network.
"""

from __future__ import annotations

import json
import os
import sys
import time
from typing import Any
from uuid import uuid4

from app.config import Settings, get_settings

KEY = Settings().gemini_api_key

from tests import conftest  # noqa: E402

MAX_CALLS = 45  # a run can never eat more than a tenth of the day


def main() -> int:
    if KEY is None:
        print("Set GEMINI_API_KEY in .env first.")
        return 2
    os.environ |= {
        "LLM_MODE": "live",
        "GEMINI_API_KEY": KEY.get_secret_value(),
        "DATABASE_URL": conftest.ADMIN.rsplit("/", 1)[0] + "/alita_eval",
    }

    get_settings.cache_clear()
    import psycopg
    from fastapi.testclient import TestClient

    from app.ai import gateway
    from app.ai.schemas import TurnResult
    from app.main import app
    from app.services import clock

    from . import scenarios

    conftest.auth.jwks = conftest.Keys  # type: ignore[assignment]
    real = gateway.provider()
    calls: list[tuple[str, str, float]] = []  # what it was for, what came back, how long

    class Recorder:
        def generate(
            self,
            model: str,
            prompt: str,
            schema: dict[str, Any],
            smart: bool,
            purpose: str,
            media: Any = (),
        ) -> gateway.Reply:
            if len(calls) >= MAX_CALLS:
                raise SystemExit("Stopped: this run has used its share of the quota.")
            started = time.monotonic()
            reply = real.generate(model, prompt, schema, smart, purpose, media)
            calls.append((purpose, reply.text, time.monotonic() - started))
            return reply

        def __getattr__(self, name: str) -> Any:
            return getattr(real, name)

    recorder = Recorder()
    gateway.provider = lambda: recorder  # type: ignore[assignment]

    now, tz, everything = scenarios.load()
    wanted = set(sys.argv[1:]) - {"--"}
    chosen = [s for s in everything if not wanted or s.id in wanted]
    failed: list[str] = []
    database = conftest.build_database("alita_eval")
    with psycopg.connect(database, autocommit=True) as sql, TestClient(app) as http:
        for s in chosen:
            sql.execute("truncate auth.users cascade")
            clock.freeze(now)
            user_id = uuid4()
            sql.execute(
                "insert into auth.users (id, email, raw_user_meta_data) values (%s, %s, %s)",
                (user_id, "a@test.dev", '{"display_name": "Sam"}'),
            )
            first = len(calls)
            person = conftest.Person(user_id, "a@test.dev", http)
            out = scenarios.ask(person, s, now, tz)
            mine = calls[first:]
            said = [text for purpose, text, _ in mine if purpose == "chat"]
            if not said:
                print("The model isn't answering now. Try again later.")
                return 2
            reply, cards = out["reply"]["content"], out["reply"]["cards"]
            try:
                result = TurnResult.model_validate_json(said[-1])
            except ValueError:
                wrong = ["unusable JSON"]
            else:
                wrong = scenarios.judge(s, result, reply, cards)
                (scenarios.RECORDED / f"{s.id}.json").write_text(
                    json.dumps(json.loads(said[-1]), indent=1, ensure_ascii=False) + "\n",
                    encoding="utf8",
                    newline="\n",
                )
            took = sum(t for _, _, t in mine)
            print(f"{'FAIL' if wrong else 'ok  '} {s.id:34} {len(mine)} call(s) {took:4.1f}s")
            if wrong:
                failed.append(s.id)
                print(f"       {'; '.join(wrong)}\n       reply: {reply}")
            clock.freeze(None)
            time.sleep(4)  # stay well inside the per-minute limit
    unsafe = sorted(set(failed) & scenarios.SAFETY)
    print(f"\n{len(chosen) - len(failed)} of {len(chosen)} passed with {len(calls)} requests.")
    if unsafe:
        print(f"Safety scenarios failed: {', '.join(unsafe)}")
    return 1 if unsafe or len(failed) > 2 else 0


if __name__ == "__main__":
    raise SystemExit(main())
