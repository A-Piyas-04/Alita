# 5. The engine (deterministic)

Pure Python in `services/api/app/engine/`. No database, network, clock or LLM: everything, including `now`, is an argument. This is where ALITA earns trust. Aim for 95%+ branch coverage and property-based tests (Hypothesis) on the scheduler.

## Time (`dates.py`)
- Local wall-clock to UTC with `zoneinfo`. For times skipped by daylight saving, move forward; for repeated times, take the first.
- "Date only" deadlines are 23:59 local.
- The user's day starts at `sleep_end` or 04:00, whichever is earlier, so 01:30 at night still belongs to "today".

## Free time (`availability.py`)
Working window minus events, locked and planned blocks, habits and protected areas, with 10 minutes' buffer around events that have a location or other people. Sleep is never available. On weekend days the working window is empty unless the user opted in, or the item is personal.
**Usable capacity = 80% of free time.** The other 20% absorbs reality.

Once the user's ordinary week is known it replaces the working window: each task may use the hours of the job it is for, open time, or a little borrowed time, and never another job's. See "The ordinary week" in `docs/12-BRAIN.md`.

## Effort
Missing estimate: 30 min, or 60 when the title suggests creation (write, build, prepare, implement, study); mark `estimate_source = 'default'`.
`adjusted = estimate * estimate_multiplier`. The multiplier is the median of actual/estimate over the last 20 tasks with real numbers, clamped to 1.0 to 2.0, used only from 5 samples up.

## Priority (`priority.py`)
Score 0 to 100, each part 0 to 1:

`100 * (0.30*urgency + 0.20*importance + 0.25*consequence + 0.15*promise + 0.10*unblocks)`

| Part | Value |
|---|---|
| urgency | No deadline 0.1. Overdue 1. Else `clamp(1 - slack / 2 working days)`, where slack = capacity before the deadline minus adjusted remaining effort. Soft deadlines × 0.7 |
| importance | `(importance - 1) / 4` |
| consequence | `consequence_level / 3` |
| promise | Linked open commitment: 0.6; due within 48 h: 0.8; overdue: 1. Else 0 |
| unblocks | `min(open dependants / 3, 1)` |

A task inherits the highest urgency of what depends on it. `explain(task)` returns the top two reasons as a sentence. The UI never shows the number.

## Scheduler (`scheduler.py`)
`plan(tasks, events, blocks, prefs, window, now) -> PlanProposal`

1. Keep fixed events, locked blocks, and blocks starting within 60 minutes.
2. Order open tasks topologically by dependency, then by hard deadline at risk, then by score.
3. Place each in the earliest suitable slot before its deadline. Split into chunks of 25 to 120 minutes (at least 45 for work of two hours or more, unless it's pressing), 10 minutes apart, and at most 4 hours of one task a day, or its own pace. Prefer the time of day in preference memory when it doesn't threaten a deadline.
4. **Change as little as possible:** an existing block that still works stays where it is.
5. Whatever doesn't fit goes to `unplaced` with minutes needed, minutes available and options: shorten, move something named, renegotiate, drop.
6. Return `{keep, add, move, remove, unplaced, conflicts, reasons}`. Nothing is written here.

Guarantees to property-test: no overlaps; nothing in sleep, fixed events or protected time; no block after its hard deadline or before its dependency; the same input gives the same output; planning twice changes nothing.

## Recovery from a missed deadline
1. Task still worth doing? If the remaining effort is large, consequence is 0 or 1, there's no promise and it's been postponed 3+ times: suggest dropping it.
2. Find the earliest realistic slot by displacing only flexible, lower-scored, uncommitted work. Say what moves.
3. If a commitment is linked: `status = renegotiating`, set `proposed_due_at` to the slot's end plus a buffer (next round hour), prepare a draft, and **leave `promised_due_at` alone**.
4. Offer "They agreed" (which moves the promise) and "They said no" (which returns options).

## Permissions (`policy.py`)
`decide(operation, profile.autonomy) -> auto | approval`

| Level | Operations |
|---|---|
| **Automatic** | Create tasks, events, commitments or memories the user just stated; add a role, goal, person or stretch of their week they told her about themselves; mark done what the user said is done; tag, link, log |
| **Configurable** (default) | Move flexible blocks (auto) · send reminders (auto) · write to Google Calendar (ask) |
| **Approval always** | Any other life-profile or week change · cancel an event with other people · cancel or renegotiate a commitment · any message draft · change a memory the user edited or pinned · move or cancel a fixed event the user didn't name in this message · more than 5 updates or any bulk cancel in one turn |
| **Never in V1** | Send messages, spend money, delete history, change permissions |

Unknown operation: approval. The LLM can't influence this table. Approvals expire after 7 days. On approval, re-validate against the present state before executing; if things have changed, make a fresh proposal instead.

## Signals (`signals.py`)
Pure functions over a snapshot. Each returns an insight with a stable `dedupe_key`.

| Kind | Fires when | Severity |
|---|---|---|
| `deadline_soon` | Hard deadline within 24 h, not done | urgent if under 4 h |
| `deadline_at_risk` | Effort exceeds capacity before the deadline | urgent if within 48 h |
| `commitment_overdue` | Promise passed, still open | urgent |
| `follow_up_due` | They owe the user, or a draft was sent 3+ days ago with no outcome | normal |
| `conflict` | Overlapping events, or an event over a locked block | urgent within 24 h |
| `overload` | Planned work over 100% of a day's capacity | normal |
| `postponed` | Same task postponed 3+ times | normal |
| `blocking` | An open task blocks 2+ others, or one urgent one | normal |
| `stale_goal` | Active goal with no linked activity for 21 days | low |
| `contact_due` | `desired_contact_days` exceeded | low |
| `area_neglected` | Under 25% of an area's weekly target by its last two days | low |

## Notifications (`delivery/`)
Insight -> filter -> notification. Checks in order: agent and type enabled, not paused, quiet hours (hold until morning, except urgent and due before quiet hours end), daily cap (urgent ones ignore the cap, maximum 3 more), the morning brief speaks first when it comes within 2 h of waking (and what it named isn't told again), same subject within 12 h, batching (2+ within 10 min become one). Low severity never pushes: it appears on Today and in the brief. Dismissing the same kind three times running lowers it one level and tells the user in the weekly review.

Work reminders and check-ins have a limit of their own, set by how closely the user wants to be followed up (`docs/12-BRAIN.md`). In the web app they appear on whatever screen is open, and as desktop notifications if the user allows them there. On Android a check-in has its three answers as buttons.

Tone: name the thing, offer the next step. "Client feature was due yesterday. I found a slot at 7 PM tonight." Never guilt.

**Remote:** Expo Push when the device registered a token. Check receipts and drop dead tokens. **Local:** without FCM, the app fetches `GET /v1/reminders/upcoming` on open, on foreground and by a background task, and schedules the next 48 hours on the device. A device uses one mode, never both. **Web:** in-app through realtime, plus browser notifications while a tab is open.

## Jobs
| Type | When | LLM |
|---|---|---|
| `brief.morning` | `briefing_time` daily | 1, and 5 or 6 to think first |
| `team.think` | A minute after a day goes off course | 5 to 6 |
| `plan.adapt` | 30 s after the ordinary week changes | 0 |
| `review.evening` | `evening_review_time` daily | 1 |
| `review.weekly` | Weekly slot | 1 (SMART) |
| `signals.scan` | Hourly while awake, and after relevant changes (debounced 2 min) | 0 |
| `reminder.fire` | At the reminder time | 0 |
| `memory.embed` | After writes, batched | 0 (embedding) |
| `chat.retry` | After quota reset | 1 to 2 |
| `conversation.summarize` | Over 30 unsummarised messages | 1 |
| `research.run` | On request | 1 |
| `calendar.sync` | Every 30 min while awake, and on app open | 0 |
| `learn.estimates` | Weekly | 0 |

Recurring jobs enqueue their own next run (`dedupe_key` = `type:date`) in the user's local time. The daily keep-alive also re-creates any missing recurring job, so the chain can't break. Backoff: 1, 5, 25, 120 minutes. A brief more than 3 hours late is stored but not pushed. The worker claims 5 jobs at a time, stops taking new ones after 45 s and returns: the next tick continues.
