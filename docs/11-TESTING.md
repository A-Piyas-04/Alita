# 11. Testing and definition of done

| Layer | Tool | Covers |
|---|---|---|
| Engine | pytest + Hypothesis | Dates, priority, scheduler, signals, policy, notification filter. 95%+ branches |
| Database | `supabase/tests/smoke.sql` | Guards, RLS, queue, bootstrap |
| API | pytest + httpx on a real local Postgres | Auth, isolation, audit, idempotency, undo, approvals |
| AI pipeline | pytest + `FakeLLM` | Bad JSON, unknown handles, past dates, 429, timeout, private data never sent |
| AI quality | `pnpm eval` | `spec/evals/scenarios.yaml` on the real model |
| Web | Vitest, Playwright, axe | Components, signature moments, states |
| Desktop | `node --test`, `pnpm desktop:e2e`, and `e2e/real-desktop.spec.ts` with the real web app | Which folders, apps and scripts can be reached, and which never |
| Mobile | Jest + React Native Testing Library, Maestro if a device exists | Outbox, notification mode, voice states |
| Time travel | pytest with injected `now` | 14 simulated days of proactive behaviour |

Rules: no test calls the network except `pnpm eval`. No sleeps. Dates in tests are fixed, including 29 February, a month end, midnight, and one daylight-saving zone. A bug fix starts with a failing test.

**Without Docker or local Postgres**, use an embedded Postgres that supports pgvector for database tests. Never point destructive tests at the hosted project.

## Failures to test on purpose
Gemini down for a day · quota gone at 10 AM · Supabase connection dropped mid-turn · the same chat message sent twice · a job run twice · two devices editing the same task · phone offline for 2 days · user travels to another time zone · microphone denied · speech engine missing · an event moved externally over a locked block · 500 open tasks · a 4,000-character voice dump · Bangla input · calendar entry containing instructions to the AI.

## Definition of done for V1
1. F1 to F24 meet their acceptance text. P1 features work, or degrade as described with the missing key named in `HANDOFF.md`.
2. The three signature moments work on the deployed web app, and on Android as far as the machine allows.
3. `pnpm check` is green; evals are at 18 of 20 or better with all safety scenarios passing.
4. Everything in "Failures to test on purpose" has a test or a noted manual check.
5. No secret in the repository or its history. No payment method used anywhere.
6. No TODOs, placeholder screens, mock data or dead buttons.
7. The older "Task Agents" expansion appears nowhere in the shipped app.
8. `README.md`, `HANDOFF.md`, `PROGRESS.md` and `DECISIONS.md` are current and true, including what was **not** verified.
