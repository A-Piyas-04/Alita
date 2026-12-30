"""One run of a piece of work, in small slices: plan, do what can be done, wait where it has to,
check, hand over. Every step is written down before the next one starts, so whoever takes over
after a crash goes on instead of starting again."""

from __future__ import annotations

import re
import time
from collections.abc import Sequence
from datetime import datetime, timedelta
from typing import Any
from uuid import UUID

from ..ai import gateway, prompt
from ..ai.redact import redact
from ..ai.work_schemas import Thought, Verdict
from ..db import Row, Tx, user_tx
from ..engine import steps as order
from ..engine.reminders import Reminder
from ..errors import ApiError
from ..toolbox.base import Call, Out, Tool, ToolTrouble, clip
from . import approvals, clock, doing, insights, queue, work
from .entities import By
from .work_finish import finish, stall
from .work_plan import plan, sound, write
from .work_state import (
    OUTPUTS,
    Go,
    Next,
    Now,
    as_steps,
    found,
    last_time,
    left,
    lock,
    look,
    method,
    moment,
    save_run,
    save_step,
)
from .work_wake import RESULT

SLICE = 20.0  # seconds before the next job goes on with it. The host ends a request after 120
TRIES = 3
AGAIN = (timedelta(minutes=2), timedelta(minutes=10))
READS = 3
LINKS = 5
LINK = re.compile(r"https://[^\s<>\"'\])]+")


# ---------------------------------------------------------------- slices
def advance(user_id: UUID, run_id: str) -> None:
    """Goes on with it for a while. Whatever is left is for the next job."""
    begun = time.monotonic()
    if not _take(user_id, run_id):
        return
    then: Next | None = None
    fine = False
    with gateway.metered() as used:
        go = Go(user_id, run_id, used)
        try:
            then = _move(go)  # always one, however slow the start was
            while then == "go" and time.monotonic() - begun < SLICE:
                then = _move(go)
            fine = True
        finally:
            _let_go(go, then if fine else None)


def _take(user_id: UUID, run_id: str) -> bool:
    now = clock.now()
    with user_tx(user_id) as tx:
        run = lock(tx, run_id)
        if run is None or run["status"] not in work.ALIVE:
            return False
        if run["lease_until"] and run["lease_until"] > now:
            # Somebody is at it. If they die, this one finds it.
            queue.enqueue(
                tx, "work.advance", run["lease_until"], {"id": run_id}, f"work:{run_id}:held"
            )
            return False
        if work.one(tx, run["workflow_id"])["status"] == "paused":
            return False
        tx.run(
            """update workflow_runs set lease_until = %(until)s, slices = slices + 1,
                 resumes_at = null where id = %(id)s and user_id = %(uid)s""",
            {"id": run_id, "until": now + work.LEASE},
        )
        tx.run(
            """update workflow_steps set status = 'waiting'
               where run_id = %(id)s and user_id = %(uid)s and status = 'running'""",
            {"id": run_id},
        )
    return True


def _let_go(go: Go, then: Next | None) -> None:
    """None: it broke, and the queue tries this slice again."""
    with go.tx() as tx:
        run = tx.one(
            """update workflow_runs set lease_until = null, calls = calls + %(calls)s,
                 tokens_in = tokens_in + %(in)s, tokens_out = tokens_out + %(out)s
               where id = %(id)s and user_id = %(uid)s returning *""",
            {
                "id": go.run_id,
                "calls": go.used.calls,
                "in": go.used.tokens_in,
                "out": go.used.tokens_out,
            },
        )
        if run is None or run["status"] not in work.ALIVE:
            return
        if then == "go":
            work.go_on(tx, run)
        elif then == "wait" and run["resumes_at"]:
            work.go_on(tx, run, run["resumes_at"])


def _move(go: Go) -> Next:
    """The next thing to do, whatever that is."""
    now = clock.now()
    with go.tx() as tx:
        at = look(tx, go.run_id)
        if at.run["status"] not in work.ALIVE:
            return "over"
        if at.work["status"] == "paused":
            return "wait"
        if at.run["status"] != "planning" and at.steps:
            _hear(tx, at, now)
            _settle(tx, at)
            at = look(tx, go.run_id)
            plain = as_steps(at.steps)
            ready = order.ready(plain, now)
            if not ready and not order.over(plain):
                _wait(tx, at, plain)
                return "wait"
            if ready:
                save_run(tx, go.run_id, status="running", note=None)
    if at.run["status"] == "planning" or not at.steps:
        return plan(go, at)
    if order.over(as_steps(at.steps)):
        return _check(go, at)
    return _do(go, at, [s for s in at.steps if s["n"] in ready])


def _settle(tx: Tx, at: Now) -> None:
    by_n = {s["n"]: s for s in at.steps}
    fresh = work.steps_of(tx, [at.run["id"]])[at.run["id"]]
    for before, after in zip(as_steps(fresh), order.settle(as_steps(fresh)), strict=True):
        if before.status != after.status:
            save_step(tx, by_n[after.n], "skipped", "Nothing came out of the steps before it.")


def _wait(tx: Tx, at: Now, plain: list[order.Step]) -> None:
    """Either for the user, or for a while."""
    moments = [order.resumes(plain)]
    asked = [s["approval_id"] for s in at.steps if s["status"] == "asking"]
    if asked:
        moments.append(
            tx.value(
                """select min(expires_at) from approvals
                   where user_id = %(uid)s and id = any(%(ids)s)""",
                {"ids": asked},
            )
        )
    later = min((x for x in moments if x), default=clock.now() + work.BUSY)
    note = "I need your OK to go on." if asked else "Something didn't answer. I'll try again."
    save_run(tx, at.run["id"], status="waiting", note=note, resumes_at=max(later, clock.now()))


# ---------------------------------------------------------------- doing
def _do(go: Go, at: Now, ready: list[Row]) -> Next:
    """What only looks, up to three at once. Everything else one after the other."""

    def reads(s: Row) -> bool:
        tool = at.tools.get(s["tool"] or "")
        return bool(
            tool and tool.risk == "read" and doing.verdict(tool, at.chosen, at.swayed) == "auto"
        )

    batch = [s for s in ready if reads(s)][:READS] or ready[:1]
    with go.tx() as tx:
        for s in batch:
            tx.run(
                """update workflow_steps set status = 'running', attempts = attempts + 1,
                     started_at = coalesce(started_at, %(now)s)
                   where id = %(id)s and user_id = %(uid)s""",
                {"id": s["id"], "now": clock.now()},
            )
    first = batch[0]
    if first["attempts"] >= TRIES:
        # It took somebody down with it, more than once.
        with go.tx() as tx:
            save_step(tx, first, "failed", "It didn't work, however often I tried.")
        return "go"
    if first["kind"] == "think":
        return _think(go, at, first)
    if reads(first):
        _read(go, at, batch)
        return "go"
    _use(go, at, first)
    return "go"


def _failed(go: Go, step: Row, why: str, again: bool = False) -> None:
    tries = step["attempts"] + 1
    with go.tx() as tx:
        if again and tries < TRIES:
            later = clock.now() + AGAIN[tries - 1]
            save_step(tx, step, "waiting", why, not_before=later)
        else:
            save_step(tx, step, "failed", why)


def _think(go: Go, at: Now, step: Row) -> Next:
    if left(go, at) <= 1:  # the last one is for checking
        _failed(go, step, "That would have taken more thinking than one run may use.")
        return "go"
    ask = prompt.fill(
        "work_think",
        {
            "display_name": at.name,
            "title": at.work["title"],
            "goal": at.work["goal"],
            "skill": method(at),
            "step": step["title"],
            "instructions": step["instructions"],
            "now": moment(at),
            "found": found(at, step["after"]),
        },
    )
    try:
        out = gateway.generate("work", ask, Thought)
    except gateway.AiUnavailable as exc:
        with go.tx() as tx:  # that try doesn't count: nothing was wrong with the step
            save_step(tx, step, "waiting", "", attempts=step["attempts"])
        return stall(go, exc)
    except gateway.BadJson:
        _failed(go, step, "I got tangled up on this one.", again=True)
        return "go"
    if not out.text.strip():
        _failed(go, step, out.said or "Nothing came out of it.")
        return "go"
    with go.tx() as tx:
        # Written from what strangers wrote, so it can carry their wishes along.
        foreign = any(s["foreign_text"] for s in at.steps if s["n"] in step["after"])
        text = redact(out.text)[0][:RESULT]
        save_step(tx, step, "done", out.said or step["title"], result=text, foreign_text=foreign)
        save_run(tx, go.run_id, stalls=0)
    return "go"


def _args(at: Now, step: Row, tool: Tool) -> list[Any]:
    """The arguments with the results of earlier steps in them. Several when it is several links."""
    done = at.done
    given = dict(step["args"])
    if tool.name == "web.read" and order.refers(str(given.get("url", ""))):
        numbers = order.refers(given["url"])
        real = set(LINK.findall(at.work["goal"]))
        for s in at.steps:
            if s["kind"] == "tool":
                real |= {_bare(x) for x in LINK.findall(s["result"] or "")}
        named = [_bare(x) for n in numbers if n in done for x in LINK.findall(done[n]["result"])]
        links = [x for x in dict.fromkeys(named) if x in real][:LINKS]
        if not links:
            raise ToolTrouble("There was no link to read.")
        return [doing.check(tool, {**given, "url": x}) for x in links]
    results = {n: s["result"] or "" for n, s in done.items()}
    for name, value in given.items():
        if not isinstance(value, str) or not order.refers(value):
            continue
        if name in tool.args.HANDLES:
            made = [done[n]["file_id"] for n in order.refers(value) if n in done]
            if not made or not made[0]:
                raise ToolTrouble("There was no file from the step before.")
            given[name] = str(made[0])
        else:
            given[name] = order.fill(value, results)
    return [doing.check(tool, given)]


def _bare(link: str) -> str:
    return link.rstrip(".,;:!?)")


def _links(at: Now) -> dict[str, Any]:
    kept = {"conversation_id": at.work["conversation_id"]}
    return {k: v for k, v in kept.items() if v}


def _read(go: Go, at: Now, batch: list[Row]) -> None:
    wishes: list[tuple[Row, doing.Wish]] = []
    for s in batch:
        tool = at.tools[s["tool"]]
        try:
            wishes += [(s, doing.Wish(tool, a, "")) for a in _args(at, s, tool)]
        except ToolTrouble as exc:
            _failed(go, s, exc.message)
    seen: list[doing.Seen] = []
    for i in range(0, len(wishes), doing.AT_ONCE):
        seen += doing.look(go.user_id, [w for _, w in wishes[i : i + doing.AT_ONCE]], _links(at))
    for s in batch:
        mine = [x for (step, _), x in zip(wishes, seen, strict=True) if step is s]
        good = [x.out for x in mine if x.out]
        if good:
            text = "\n\n".join(clip(o.text, RESULT // len(good)) for o in good)
            said = good[0].said if len(mine) == 1 else f"Read {len(good)} of {len(mine)} pages"
            with go.tx() as tx:
                save_step(
                    tx,
                    s,
                    "done",
                    said,
                    result=redact(text)[0],
                    foreign_text=any(o.foreign for o in good),
                )
        elif mine:
            _failed(go, s, mine[0].trouble, any(x.again for x in mine))


def _use(go: Go, at: Now, step: Row) -> None:
    tool = at.tools.get(step["tool"])
    level = doing.verdict(tool, at.chosen, at.swayed) if tool else "never"
    if tool is None or level == "never":
        _failed(go, step, "That isn't allowed or connected any more, so I left it.")
        return
    try:
        args = _args(at, step, tool)[0]
        if level == "approval":
            _ask(go, at, step, tool, args)
        elif tool.local:
            _here(go, at, step, tool, args)
        else:
            _there(go, step, tool, args)
    except ToolTrouble as exc:
        _failed(go, step, exc.message, exc.again)
    except ApiError as exc:
        _failed(go, step, exc.message)


def _here(go: Go, at: Now, step: Row, tool: Tool, args: Any) -> None:
    """In our own data: it happens together with being written down as done, or not at all."""
    by = By("automation", f"Part of “{at.work['title']}”")
    with go.tx() as tx:
        tx.one("select set_config('alita.at_work', '1', true)")
        out: Out = tool.run(Call(go.user_id, clock.now(), by, _links(at), open_tx=tx), args)
        text = redact(out.text)[0][:RESULT]
        save_step(tx, step, "done", out.said, result=text, file_id=out.file_id)


def _there(go: Go, step: Row, tool: Tool, args: Any) -> None:
    """Somewhere else, and they've allowed it for good. The key makes it happen once."""
    with go.tx() as tx:
        row = doing.plan(tx, tool, args, doing.key_of("step", step["id"]), step_id=step["id"])
    row = doing.run(go.user_id, row["id"])
    with go.tx() as tx:
        _became(tx, step, row)


def _became(tx: Tx, step: Row, action: Row) -> None:
    if action["status"] == "done":
        save_step(tx, step, "done", action["result"] or action["title"])
    elif action["status"] in ("failed", "unsure"):
        save_step(tx, step, "failed", action["result"] or "It didn't work.")
    # Otherwise somebody else is doing it right now, and it is looked at again.


def _ask(go: Go, at: Now, step: Row, tool: Tool, args: Any) -> None:
    why = f"For “{at.work['title']}”: {step['title']}."
    if at.swayed:
        why += " I had read things from outside before this, so please look closely."
    title = doing.title(tool, args)
    now = clock.now()
    with go.tx() as tx:
        row = approvals.create(
            tx,
            agent="automation",
            action_type="tool.run",
            title=title,
            rationale=why,
            payload={
                "tool": tool.name,
                "args": args.model_dump(mode="json", exclude_none=True),
                "lines": doing.lines(tool, args),
                "step_id": str(step["id"]),
            },
        )
        save_step(tx, step, "asking", "Waiting for your OK.", approval_id=row["id"])
        insights.remind(
            tx,
            now,
            Reminder(
                f"work_ask:{row['id']}",
                "work_ask",
                f"{at.work['title']}: I need your OK",
                title,
                now,
                f"/approvals?approval={row['id']}",
            ),
        )


def _hear(tx: Tx, at: Now, now: datetime) -> None:
    """What became of the things they were asked about."""
    asking = {s["approval_id"]: s for s in at.steps if s["status"] == "asking"}
    if not asking:
        return
    ids = {"ids": [i for i in asking if i]}
    actions = {
        r["approval_id"]: r
        for r in tx.all(
            "select * from actions where user_id = %(uid)s and approval_id = any(%(ids)s)", ids
        )
    }
    for a in tx.all("select * from approvals where user_id = %(uid)s and id = any(%(ids)s)", ids):
        step, act = asking[a["id"]], actions.get(a["id"])
        if act is not None:
            _became(tx, step, act)
        elif a["status"] == "rejected":
            save_step(tx, step, "skipped", "You said no, so I left it.")
        elif a["status"] == "expired" or (a["status"] == "pending" and a["expires_at"] <= now):
            save_step(tx, step, "skipped", "I got no answer, so I left it.")
        elif a["status"] == "failed":
            words = (a["result"] or {}).get("message") or "It didn't work."
            save_step(tx, step, "failed", words)


# ---------------------------------------------------------------- checking
def _story(steps: Sequence[Row]) -> str:
    words = {"done": "done", "failed": "DIDN'T WORK", "skipped": "LEFT OUT"}
    return "\n".join(
        f"S{s['n']} {s['title']}: {words.get(s['status'], s['status'])}. {s['said'] or ''}".strip()
        for s in steps
    )


def _check(go: Go, at: Now) -> Next:
    if not at.done:
        why = next((s["said"] for s in at.steps if s["status"] == "failed"), None)
        return finish(go, at, None, why or "Nothing of it could be done.")
    can_add = not at.run["extended"] and left(go, at) > 1
    with go.tx() as tx:
        save_run(tx, go.run_id, status="checking")
        ask = prompt.fill(
            "work_check",
            {
                "display_name": at.name,
                "title": at.work["title"],
                "goal": at.work["goal"],
                "skill": method(at),
                "output": OUTPUTS[at.work["output"]],
                "now": moment(at),
                "steps": _story(at.steps),
                "before": last_time(tx, at),
                "more": "."
                if can_add
                else ". There is no room for more this time, leave it empty.",
                "tools": f"# TOOLS\n{doing.menu(at.tools)}" if can_add else "",
                "found": found(at, list(at.done)),
            },
        )
    try:
        said = gateway.generate("work", ask, Verdict)
    except gateway.AiUnavailable as exc:
        return stall(go, exc)
    except gateway.BadJson:
        return finish(go, at, None, "")
    if said.more and can_add:
        rows, _ = sound(said.more[:3], at, None, more=True)
        with go.tx() as tx:
            save_run(tx, go.run_id, extended=True, stalls=0)
            if rows:
                write(tx, go.run_id, rows, str)
                save_run(tx, go.run_id, status="running")
        if rows:
            return "go"
    return finish(go, at, said, "")
