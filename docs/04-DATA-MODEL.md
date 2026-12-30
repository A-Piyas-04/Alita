# 4. Data model

The SQL in `supabase/migrations/` is the source of truth. It has been run against PostgreSQL 16 with pgvector, with Supabase's auth, vault, pg_net and pg_cron stubbed, and passes `supabase/tests/smoke.sql`. Phase 1 must repeat that on real Supabase.

## Tables
| Group | Tables |
|---|---|
| Person | `profiles` `life_areas` `responsibilities` `people` `goals` `projects` `habits` `habit_logs` |
| Their week | `rhythms` |
| Conversation | `conversations` `messages` `questions` |
| Planner | `tasks` `task_dependencies` `events` `time_blocks` `commitments` |
| Mind | `memories` `decisions` `reviews` `research_items` |
| Agents | `agent_settings` `agent_runs` `approvals` `drafts` `activity_log` |
| Proactive | `jobs` `insights` `notifications` `devices` `reminders` |
| Hands | `files` `tool_grants` `actions` `skills` |
| Work on her own | `workflows` `workflow_runs` `workflow_steps` |
| Server only | `integrations` `mcp_servers` `domain_events` `llm_usage` `jobs` (no client access at all) |

## Four things people confuse
| Thing | Table | Meaning |
|---|---|---|
| Event | `events` | Happens at a time whether or not you work |
| Task | `tasks` | Work to be done |
| Time block | `time_blocks` | When you plan to do that work. Cheap to move |
| Commitment | `commitments` | What you promised someone, and when. Expensive to move |

Added in migrations 05 and 06, explained in `docs/12-BRAIN.md`: `rhythms` (the ordinary week), `questions` (asked, answered, skipped), `responsibility_id` on tasks and projects (whose work it is), `tasks.daily_minutes` and `tasks.part_of_day` (work done bit by bit), `time_blocks.told` (the user said how it went) and `profiles.follow_up` (how closely to check in).

## Invariants
Enforced by the database:
1. A user only ever sees their own rows (RLS).
2. `promised_due_at` can't change unless the transaction sets `alita.counterparty_confirmed = 'true'`. Only `POST /v1/commitments/{id}/confirm-new-date` does that.
3. Private memories can't have an embedding.
4. `due_kind = 'none'` exactly when `due_at` is null.
5. One active job per `(user_id, dedupe_key)`; a job is claimed by one worker, and reclaimed after 5 minutes if that worker died.
6. A new user gets a profile, 8 life areas and 9 agent settings automatically.

7. An action that is done or unsure can't be started again.
8. A run of some work exists once per reason (`workflow_id`, `key`).
9. Forgetting a device keeps the record of what was done there.

Enforced by the API, with tests:
10. IDs in a request body must belong to the caller (RLS hides others: treat "not found" as 404).
11. The dependency graph has no cycles.
12. Every mutation has an `activity_log` row in the same transaction.
13. `drafts.status = 'sent'` only when the user says they sent it.
14. `postponed_count` rises only when a planned block passes undone, or the user pushes a task later. A replan by ALITA doesn't count.

## Conventions
UUID keys, `timestamptz` in UTC, JSON only for display payloads. Recurring events from external calendars are stored as expanded instances for the next 60 days. Undo works from `activity_log.before`, and only if the row hasn't changed since (compare `updated_at` in `after`).
