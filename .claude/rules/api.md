---
paths:
  - "services/api/**"
---
# API rules
- Layers: `routes/` (HTTP only) -> `services/` (transactions, audit) -> `engine/` (pure functions: no I/O, no clock, no LLM; `now` is a parameter) and `ai/` (the only place that imports `google.genai`).
- User requests use `db.user_tx(user_id)`, which sets role `authenticated` and the JWT claims so RLS applies. Only `/internal/*` uses `db.service_tx()`, and every query there filters by `user_id` explicitly.
- Never hold a database transaction open across an LLM or HTTP call.
- Store UTC. Convert with `zoneinfo` at the edges. Never do arithmetic on naive datetimes.
- Every mutation goes through `services/` and writes `activity_log` in the same transaction.
- Pooler is in transaction mode: psycopg `prepare_threshold=None`, small pool, no session state outside a transaction.
- Raw SQL with bound parameters. Never format values into SQL.
- Errors: `{"error": {"code", "message"}}`, message written for the user.
