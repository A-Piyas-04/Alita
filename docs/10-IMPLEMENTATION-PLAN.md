# 10. Implementation plan

Eleven phases, each leaving something that works. Finish a phase's exit checks before starting the next, then continue without stopping. **Keys missing?** Build on the fakes, record it under "Waiting on the owner", carry on, and connect the real service when the key appears or in Phase 10.

Each phase ends with: `pnpm check` green · commit `feat(phase-N): ...` · `PROGRESS.md` updated.

---
## Phase 0: Scaffold
Read: 02, 09.
- [ ] Check tools (`node`, `pnpm`, `uv`, `git`, `docker`, `supabase`). Install what you can: pnpm by corepack or npm, the Supabase and Vercel CLIs through `pnpm dlx`.
- [ ] Re-check the free-tier table in doc 02 and the model names against official docs. Record changes.
- [ ] Monorepo with Turborepo. Scaffold `apps/web` and `apps/mobile` with their official CLIs, `services/api` with uv.
- [ ] `packages/tokens`: build script from `spec/design/tokens.json` to CSS variables and a TS object.
- [ ] Copy brand assets to the places listed in doc 07. Configure Expo icons, splash, web favicon and manifest.
- [ ] ESLint, Prettier, Ruff, mypy or pyright, Vitest, pytest, and all commands from `CLAUDE.md`.
- [ ] `scripts/check-env.mjs`, `scripts/setup-secrets.mjs`.
- [ ] GitHub Actions workflow running `pnpm check` (harmless if there's no remote).

**Exit:** `pnpm check` passes on an empty shell; web shows the logo; `GET /health` answers; Expo config validates (`npx expo-doctor`).

## Phase 1: Data, auth, API base
Read: 04, 06 (auth), 08.
- [ ] Apply the migrations to local or hosted Supabase. Run the smoke test locally.
- [ ] `config.py`, `db.py` (`user_tx`, `service_tx`), `auth.py`, error handling, request IDs, content-free logging.
- [ ] `/me`, areas, responsibilities, goals, projects, people, habits, tasks, events, commitments, decisions: CRUD with audit rows and undo.
- [ ] Generated `packages/api-client`.
- [ ] Sign-up, sign-in and sign-out on web, with a protected shell and navigation.

**Exit:** two-user isolation tests pass through the API, not only SQL; a non-allowlisted email gets 403; an undo restores a task; the date guard returns a clear 409.

## Phase 2: AI gateway and chat turn
Read: 03, `spec/`.
- [ ] `ai/schemas.py` from `spec/schemas/turn_result.py`; prompts copied from `spec/prompts`.
- [ ] Gateway with ledger, model chain, 429 handling, timeouts, `FakeLLM`.
- [ ] **Probe the live API** with the full schema (skip if there's no key; do it as soon as there is one).
- [ ] `engine/dates.py`, `redact.py`, `context.py` with handles, `apply_turn.py`, cards.
- [ ] `/chat`, conversations, queued fallback.
- [ ] Web chat: composer, messages, all card types, undo on cards, voice input and read-aloud with fallbacks.
- [ ] Eval runner for `spec/evals/scenarios.yaml`.

**Exit:** `brief_voice_dump` works in the browser by voice; with the key removed, chat saves and explains; at least 14 of 16 evals pass on the real model, including every one about promises, secrets and injection. Improve the prompt until they do, spending no more than 150 requests a day.

## Phase 3: Planning engine
Read: 05.
- [ ] Tests first: availability, effort, priority, scheduler, recovery, conflicts, policy.
- [ ] `/planner`, `/planner/replan`, `/planner/apply`, `/blocks`. Chat turns call the scheduler.
- [ ] Missed deadline, renegotiation, "They agreed" and "They said no".

**Exit:** scheduler properties hold over 1,000 generated cases; a week with 60 tasks plans in under 300 ms; the client-deadline example from the brief works end to end in chat, and the promised date is untouched until confirmed.

## Phase 4: Memory and life profile
Read: 03 (memory), 01 (F6, F7).
- [ ] Embedding job, retrieval, ranking, dedupe, supersede, user-edit protection, private memories.
- [ ] Profile changes as approvals with evidence; apply and archive.
- [ ] Rolling conversation summary. Estimate learning.
- [ ] `/memories`, `/life`.

**Exit:** a fact told in one conversation is used correctly in a new one; correcting it replaces it; a private memory never appears in any captured prompt (automated test); the graduation example archives student roles only after approval.

## Phase 5: Proactive engine
Read: 05 (signals, notifications, jobs).
- [ ] Worker endpoint, claim loop, handlers, recurring chain, repair, backoff.
- [ ] All signals. Notification filter. Morning, evening and weekly, with template fallbacks.
- [ ] Delivery: Expo Push, receipts, local-reminder feed.
- [ ] `/today`, `/insights`, `/notifications`, `/reviews`.

**Exit:** a simulated 14-day life with a frozen clock produces the expected briefs and nudges, never breaks quiet hours or the cap, never sends duplicates when jobs are repeated, and stays under 8 background LLM calls on any day.

## Phase 6: Approvals, agents, activity
Read: 03 (agents), 05 (permissions).
- [ ] Approve, edit, reject, expire, re-validate, execute. Drafts with copy, share, `mailto:` and `wa.me` links, and "I sent it".
- [ ] Agent registry, runs, settings, direct threads.
- [ ] Activity feed with undo.

**Exit:** every row of the permission table has a test; turning an agent off changes behaviour; a stale approval re-proposes instead of executing.

## Phase 7: Web app
Read: 07.
- [ ] Today, Planner with drag and drop, Agents, Life Hub, Memory, Activity, Settings, onboarding, chat panel, `Ctrl/Cmd K`.
- [ ] The Orbit component. Realtime invalidation. PWA. Export and delete account.
- [ ] Every state: loading, empty, error, offline, out of quota.
- [ ] Look at screenshots of every screen at 390, 768 and 1440 px, dark and light. Fix, then look again.

**Exit:** Playwright covers the three signature moments; axe finds no serious problems; everything works by keyboard; Lighthouse accessibility is 95 or higher.

## Phase 8: Android app
Read: 07, 09 (Android).
- [ ] Five tabs plus nested screens, auth with secure storage, shared API client, realtime, cached last state when offline.
- [ ] Orbit with speech recognition, live transcript sheet, read-aloud with voice picker.
- [ ] Notifications: permission at the right moment, remote or local mode, taps open the right screen, quick actions (Done, Snooze).
- [ ] Offline: quick add and chat messages wait in a small outbox and send once.
- [ ] Bundle fonts and icons; handle the Android back button, keyboard, safe areas and large font sizes.

**Exit:** component tests pass; `npx expo export` succeeds; an APK builds (or a precise blocker is in `HANDOFF.md`); if an emulator or device exists, run the three signature moments with Maestro.

## Phase 9: Calendar and research
Read: 05 (jobs), 06, 08 (SSRF).
- [ ] ICS import by private link: expand recurrences for 60 days, all-day events, time zones, hourly refresh. Read-only.
- [ ] Google OAuth and incremental sync (`syncToken`; on 410 do a full resync), writes back only events ALITA created or the user approved.
- [ ] Research: Tavily if a key exists (check its current free allowance first), else Wikipedia's API plus any links the user gave; synthesis with cited sources; label it "limited sources" without a search key.

**Exit:** a recurring event imports correctly; a revoked token shows "Reconnect" without breaking anything; every research claim links to a source; SSRF tests pass.

## Phase 10: Harden, deploy, hand off
Read: 08, 09, 11.
- [ ] Walk through every feature F1 to F20 against its acceptance text. Fix the gaps.
- [ ] Security table in doc 08, line by line. Dependency audits. Search the git history for secrets.
- [ ] Deploy database, API and web. Set Vault secrets. Build the final APK.
- [ ] Run section D of doc 09 on the deployed system.
- [ ] `README.md`: what it is, how to run, how to deploy. `HANDOFF.md`: links, how to install, what the owner must still do with exact steps, known limits, quota status.

**Exit:** the definition of done in doc 11.
