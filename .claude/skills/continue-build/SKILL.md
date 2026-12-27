---
name: continue-build
description: Resume the autonomous ALITA build from where it stopped. Use when a session restarts or the user says continue.
---
1. Read `PROGRESS.md` and `DECISIONS.md`. Run `git status` and `git log --oneline -15`.
2. If there is uncommitted work: run `pnpm check`. Finish or fix it before starting anything new.
3. Open the current phase in `docs/10-IMPLEMENTATION-PLAN.md` and read only the docs it lists.
4. Compare its checklist with the code that exists. Trust the code, not the notes.
5. Continue until the phase's exit checks pass, commit, update `PROGRESS.md`, then go straight on to the next phase.
6. Stop only when Phase 10 is done or every remaining item is in "Waiting on the owner".
