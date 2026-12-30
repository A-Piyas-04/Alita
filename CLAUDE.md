# ALITA

ALITA = **Autonomous Layer of Intelligent Thinking Agents**. A proactive, voice-first personal AI chief of staff: Android app + web app + desktop companion, one shared brain. Always "ALITA" in the UI. The older expansion with "Task Agents" is wrong; never use it.

## Your job
Build V1 completely and autonomously from this repository. The owner makes no decisions and will not answer design questions. Follow `docs/10-IMPLEMENTATION-PLAN.md` phase by phase, without pausing between phases.

- Start or resume by reading `PROGRESS.md`, then the current phase, then only the docs that phase lists.
- After each phase: run its checks, commit, update `PROGRESS.md`, continue.
- Commit locally as you go. Create a remote only if the owner has already configured one.

## Decision rules, in order
1. Written here or in `docs/`? Do that.
2. Otherwise choose what is (a) free with no card, (b) officially documented and current, (c) simplest, (d) easiest to reverse.
3. Record it in `DECISIONS.md` in one or two lines, and move on.
4. If a doc here conflicts with reality (renamed API, retired model, changed limit), follow current official docs, note it in `DECISIONS.md` and fix the doc.

**Never stop to ask, except** when only the owner can act: a missing credential, a login, or a payment. Then finish everything that doesn't need it using the fakes, list it in `HANDOFF.md`, and carry on.

## Non-negotiables
1. **$0.** No paid API, no card, no trial that expires into billing. Never use multiple Google projects or keys to multiply quota.
2. **One LLM call for a plain message.** What deserves more than one look (a whole day or week, a hard choice, someone overwhelmed) goes to up to four specialists at the same time, then ALITA decides: five or six calls. Free quota is about 500 requests/day on each Flash-Lite model and 20/day on Flash, and the last fifth is kept for plain messages. See `docs/12-BRAIN.md`.
3. **Code computes, the model converses.** Dates, conflicts, free time, priorities, permissions and quotas are deterministic Python with tests. The LLM extracts, explains and drafts.
4. **Never act externally without approval.** V1 cannot send messages at all: it drafts, the user sends.
5. **Moving work time is not changing a promise.** `commitments.promised_due_at` changes only when the user confirms the other person agreed. A database trigger enforces it.
6. **Never claim what didn't happen.** Cards show what code executed. If the reply and the result differ, the card wins and the reply is corrected.
7. **Every AI-made change is logged with a reason**, and is undoable where possible.
8. **Everything works when Gemini is down or out of quota.** Planner, reminders and briefs fall back to templates; chat messages queue.
9. **Private means private.** Never send `sensitivity = 'private'` memories, credentials or obvious secrets to the LLM or logs.
10. **Leisure, family and sleep are protected**, not spare capacity.

## Stack
pnpm + Turborepo monorepo. Web: Next.js App Router, Tailwind. Mobile: Expo (React Native), Expo Router, StyleSheet + shared tokens. API: FastAPI on Vercel Functions, Python 3.12+, uv. Data: Supabase Postgres, Auth, Realtime, pgvector, pg_cron. AI: Gemini free tier through `google-genai`, custom supervisor (no LangGraph).

Use the current **stable** release of every tool at build time. Scaffold with official `create-*` CLIs, keep the TypeScript version they choose, and add Expo packages only through `npx expo install`. No betas. Versions seen on 2026-12-28 are in `docs/02-ARCHITECTURE.md`.

## Layout
```
apps/web  apps/mobile  apps/desktop  services/api        packages/tokens  packages/api-client
supabase/ migrations + tests (written and tested; extend with NEW migrations, don't edit after first deploy)
spec/     schemas, prompts, evals, design tokens: copy into the code, keep in sync
brand/    logos and icons; see docs/07-DESIGN.md for which file goes where
docs/     product and engineering spec
```

## Commands to create in Phase 0
`pnpm dev` (web + api) · `pnpm test` · `pnpm lint` · `pnpm typecheck` · `pnpm check` (all three) · `pnpm eval` (real Gemini; run sparingly) · `pnpm gen:api` (OpenAPI to TypeScript client). They must work on Windows, macOS and Linux: no Makefiles, no bash-only scripts.

## Working style
- Tests first for `services/api/app/engine/` (scheduler, priority, dates, policy, signals). These are the product.
- Clients never contain business logic or write to Supabase tables directly. They call the API; Supabase is used in clients only for auth and "something changed" realtime signals.
- Look at your own UI: screenshot with Playwright at 390px and 1440px, dark and light, and fix what looks wrong before moving on.
- Small files, typed everywhere, comments only for why. No TODOs, dead code, placeholder screens or fake data in finished phases.
- Never print, commit or log secret values. Load them from `.env`.
- Run `pnpm check` before every commit. Never weaken a test to make it pass.

## Doc map
| Read | For |
|---|---|
| `docs/01-PRODUCT.md` | Features, screens' purpose, scope, acceptance criteria |
| `docs/02-ARCHITECTURE.md` | System design, hosting, free-tier limits |
| `docs/03-AI-AND-AGENTS.md` | Turn pipeline, agents, quota, fallbacks |
| `docs/04-DATA-MODEL.md` | Tables and invariants |
| `docs/05-ENGINE.md` | Scheduling, priority, signals, permissions |
| `docs/06-API.md` | Endpoints and auth |
| `docs/07-DESIGN.md` | Look, screens, components, brand assets, voice |
| `docs/08-SECURITY-AND-PRIVACY.md` | Threats and controls |
| `docs/09-DEPLOYMENT.md` | Accounts, env, deploy, APK |
| `docs/10-IMPLEMENTATION-PLAN.md` | Phases and exit checks |
| `docs/11-TESTING.md` | Test strategy, evals, definition of done |
| `docs/12-BRAIN.md` | Knowing a life, asking, following up, the team, thinking on her own. Wins over older docs |
| `docs/13-PRESENT-ASSISTANT.md` | Live talk, tools, devices, the desktop app, work she does alone. Wins over older docs |
