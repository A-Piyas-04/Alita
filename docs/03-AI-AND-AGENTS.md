# 3. AI and agents

## The idea
Ten agents that each call a model for every message would burn the free quota in minutes and be slow. Here **an agent is a responsibility**: a prompt fragment, a set of allowed operations, deterministic handlers, settings and an activity trail. For a plain message one model call plays all relevant roles, and code does the work each agent owns. For what deserves more, seven of them are specialists that think at the same time, each in a call of its own: see `docs/12-BRAIN.md`. The Agents screen is honest because `agent_runs` records what each agent's code really did.

## A chat turn
`POST /v1/chat` -> `services/chat.py`

1. **Save** the user message (idempotent on `client_message_id`).
2. **Redact** secrets (`ai/redact.py`): card numbers (Luhn), long digit strings next to words like PIN, OTP, password, API-key shapes. Replace with `[hidden]` in the stored message as well.
3. **Context** (`ai/context.py`), in parallel, no LLM: next 7 days' schedule, top 25 open tasks by priority, open commitments, life profile, monitoring facts, last 12 messages, rolling summary, and memories by vector search (one embedding call) plus pinned ones. Format: `spec/prompts/context_template.md`. Give rows short handles and keep the map on the server.
4. **The team, if it deserves one** (`services/team.py`): up to four specialists read the same context at the same time and advise. Their advice joins the prompt of the next step.
5. **One call** to the main model: `spec/prompts/system.md` + enabled agents' fragments + context, structured output `TurnResult`, temperature 0.3.
6. **Validate** (`services/apply_turn.py`): resolve handles, convert local times to UTC, reject dates in the past or absurdly far ahead, drop exact duplicates of open items. If the JSON is invalid or a referenced handle doesn't exist: one repair call with the error. Still wrong: keep the reply, skip the bad item, tell the user on a card.
7. **Policy** (doc 05) decides per operation: apply, or create an approval.
8. **Apply** everything in one transaction, with `activity_log` rows. Who they are and their week first, since the tasks may belong to it.
9. **Replan** deterministically if `replan` is not `none`, or a new item causes a conflict.
10. **Ask** (`turn_life.wonder`): her questions, judged by what is known now, become cards.
11. **Cards:** build from what actually happened and store on the ALITA message. If any operation was dropped, changed or needs approval, append one plain sentence to the reply from a template ("That needs your OK first.").
12. **Return** the message with cards. Embed new memories through a job.

Budget: 1 LLM call plus 1 embedding, one more for a repair. With the team 5 or 6, and only while more than a fifth of the day's allowance is left. Target for a plain message: p50 under 4 s, p95 under 9 s. With the team: under 20 s.

**Added since V1** (doc 13): `POST /chat/stream` sends each step as it happens; a message that uses tools takes one more call; `intent` comes first, and "what if" applies nothing; whole sentences like "what's on today" are answered by code without any call.

Clients show a thinking row where the answer will appear, with the seconds so far, and say so when it takes longer than usual. They name who is thinking when the team was asked, because `GET /agents/working` tells them, and never a step they can't see. No token streaming in V1: the plan and the words arrive together.

### Card types
`task_created`, `task_updated`, `event_created`, `event_updated`, `commitment`, `plan_proposal`, `conflict`, `approval`, `draft`, `memory_saved`, `decision`, `research_queued`, `notice`, and `question`, `check_in`, `week`, `profile`, `settings`, `team`, `reminder`, `action`, `file`, `work`. Each has `type`, `entity_id`, `title`, `detail`, `actions[]` and `undo_activity_id?`.

## Agents
| Slug | Owns (code) | Turn fields |
|---|---|---|
| alita | Pipeline, final voice | `reply`, `needs_team`, `settings` |
| planning | `engine/scheduler.py`, blocks, replans, the ordinary week, follow-ups | tasks, events, `week`, `moves`, `check_ins`, `replan` |
| memory | Dedupe, supersede, embed, retrieve, questions | `memories`, `questions`, `answered` |
| monitoring | `engine/signals.py` | reads |
| decision | Decision records, revisit reminders | `decision` |
| communication | Commitments, drafts, follow-ups | commitments, `drafts` |
| goal | Goals, projects, stale-goal checks | goal and project `profile_changes` |
| research | Research jobs | `research_question` |
| personal_life | People, habits, protected time | person and habit `profile_changes` |
| automation | Approved actions, calendar writes | executes approvals |

`app/agents/registry.py` maps slug to name, description, prompt fragment and owned operations. Turning an agent off removes its fragment and blocks its operations; ALITA says so when it matters ("Research is switched off. Want it on?"). Planning, memory and monitoring can be limited but not disabled, since the app depends on them.

`extra_instructions` are inserted under "User preferences for this agent" and can't override policy, because policy is code.

**Direct threads** use the same pipeline with that agent's fragment first and the reply in that agent's focus. Still one call.

## Model gateway (`ai/gateway.py`)
The only module that imports `google.genai`. Interface: `generate(purpose, prompt, schema) -> parsed`, `embed(texts, mode) -> vectors`, `transcribe(audio) -> text`.

| Purpose | Model chain |
|---|---|
| chat, briefs, summaries, research | MAIN -> BACKUP -> fallback behaviour |
| a specialist's advice | MAIN and TEAM in turns, by seat |
| thinking on her own | MAIN -> BACKUP -> nothing happens |
| weekly review, decision the user marked "think harder" | SMART -> MAIN -> BACKUP -> fallback |
| embeddings | EMBED only (vectors from different models can't be mixed) |

- **Ledger:** upsert `llm_usage` on each attempt. Limits default to MAIN 500, BACKUP 500, SMART 20, at 10 per minute; override by env, and lower them when a 429 reports a smaller `quotaValue`.
- **Reservation:** background work may use at most 20% of the daily quota. Interactive chat always comes first.
- **429:** per-minute limit: wait as instructed if 8 s or less, else next model. Daily limit: mark the model exhausted until the Pacific midnight reset. Don't retry in a loop.
- **5xx, dropped connection or timeout:** one retry if it failed within 5 s, then the next model. A slow failure goes straight to the next model. Limits: 25 s, and on SMART 30 s for "think harder" and 60 s for the weekly review, so someone waiting gets an answer or a fallback well before the host's 120 s.
- **Structured output:** pass the Pydantic JSON schema. The google-genai call shape has changed between versions (`response_schema` / `response_format`): check current docs. **In Phase 2, probe the real API with the full `TurnResult` schema.** If it is rejected as too complex: remove `description`, `pattern` and length limits from the *sent* schema (keep validating locally), then resolve `$ref`s, then as a last step split rarely used lists (`decision`, `profile_changes`, `drafts`) behind a keyword check.
- **Thinking level:** lowest for chat, medium for "think harder", high for the weekly review on SMART. Check the option name for the current model.
- **Startup check:** `GET /health/deep` confirms each configured model exists. Google retires models often: 3.1 Flash-Lite is announced to end no earlier than May 2027.
- **`FakeLLM`:** returns recorded fixtures by scenario. Used by tests, and by the app when `GEMINI_API_KEY` is empty, with a visible "demo brain" banner.

## When the model is unavailable
Chat: save the message as `queued`, reply at once from a template ("I've saved that. I'm out of thinking time until 2 PM, and I'll handle it then."), enqueue `chat.retry` for the reset time, and offer Quick add (plain form) meanwhile. Briefs and reviews: `engine/templates.py`. Never show a raw error or a blank screen.

## Memory pipeline
- **Write:** validate -> redact -> insert -> job `memory.embed`. Document text: `title: {kind} | text: {content}`. Query text: `task: search result | query: {message}`. These prefixes are for `gemini-embedding-2`, which has no task-type parameter. It returns one combined vector for a multi-part request, so wrap each text separately.
- **Dedupe:** same kind with cosine similarity 0.95 or more: refresh `last_confirmed_at`, don't insert. `replaces` marks the old one `superseded` and links it.
- **User edits win.** Never supersede a memory with `edited_by_user` or `pinned` without an approval.
- **Rank:** `0.70*similarity + 0.15*importance/5 + 0.10*recency (90-day half-life) + 0.05*confidence`. Top 12. Always add pinned memories and those linked to people named in the message.
- **Private:** no embedding, never in a prompt, visible only in the Memory Center.
- **Behavioural memory** is computed, not guessed: `estimate_multiplier` from completed tasks, postponement patterns and productive hours, each with its sample size.

## Everyday AI budget
Morning 1, evening 1, research about 1, summaries about 1, weekly under 1 a day: **around 5 requests a day** in the background. Forty chat messages cost 40 to 80. Work she does alone takes up to 12 calls each time, and only from the background share. Thinking on her own costs 5 to 6 a day, more on a day that falls apart. Ten messages a day that deserve the team cost about 55, spread over two models. The total stays under half of the allowance.
