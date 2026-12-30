# 6. API

Base `/v1`. JSON. `Authorization: Bearer <Supabase access token>`. FastAPI's OpenAPI output is the contract; TypeScript clients are generated from it.

## Auth
Verify with PyJWT's `PyJWKClient` against `{SUPABASE_URL}/auth/v1/.well-known/jwks.json` (ES256 and RS256), checking issuer `{SUPABASE_URL}/auth/v1`, audience `authenticated` and expiry. Cache keys for 10 minutes. If the project still signs with the legacy HS256 secret, migrate it to signing keys in the dashboard instead of supporting both. Then check the email against `ALLOWED_EMAILS`: otherwise 403 `not_invited`.

Database: `user_tx` runs `set local role authenticated` and `set_config('request.jwt.claims', ..., true)` in each transaction, so RLS protects even buggy queries.

`/internal/*` needs `Authorization: Bearer {WORKER_SECRET}`, compared in constant time. Vercel's own cron sends `CRON_SECRET`: set it to the same value.

## Endpoints
| Method and path | Purpose |
|---|---|
| `GET /health` · `GET /health/deep` | Liveness (public) · database, models, quota (authenticated) |
| `GET /me` · `PATCH /me` | Profile and settings |
| `GET /today` | Everything Today needs in one call: brief, next items, attention, suggestion, pending counts, AI status |
| `POST /chat` | `{conversation_id?, client_message_id, text, input_mode, agent?, think_harder?, written_at?, answering?}` -> ALITA's message with cards |
| `GET /conversations` · `GET /conversations/{id}/messages?before=` | History |
| `GET /questions` · `POST /questions/{id}/skip` | What ALITA has asked. An answer goes through `POST /chat` with `answering` |
| `POST /voice/transcribe` | Fallback for browsers without speech recognition. 60 s, 4 MB maximum. Counts as an LLM request. Audio is not stored |
| `GET/POST /tasks` · `GET/PATCH/DELETE /tasks/{id}` | Filters: status, area, project, due range. Includes `why` |
| `POST /tasks/{id}/complete` · `/postpone` · `/recover` | Recover finds the next realistic place after a missed deadline |
| `PUT /tasks/{id}/dependencies` | Rejects cycles |
| `GET/POST /events` · `GET/PATCH/DELETE /events/{id}` | |
| `GET /planner?from=&to=` | Events, blocks, due markers, capacity per day |
| `POST /planner/replan` | `{scope}` -> proposal, writes nothing |
| `POST /planner/apply` | `{proposal_id}`: re-checked, then applied |
| `POST /blocks` · `PATCH/DELETE /blocks/{id}` | Place by hand, move, lock, mark done or missed |
| `POST /blocks/{id}/check-in` | `{how: finished, progress or missed}` -> what ALITA says to it, with the changed plan |
| `GET/POST /commitments` · `PATCH /commitments/{id}` | Can't change the promised date |
| `POST /commitments/{id}/confirm-new-date` | The user says the other person agreed. The only way to move a promise |
| `POST /commitments/{id}/declined` · `/recover` | They said no: the old promise stands · options for a promise at risk |
| `GET /life` | Life Hub overview |
| `CRUD /areas /responsibilities /goals /projects /people /habits` | Archive rather than delete by default |
| `GET/POST /rhythms` · `PATCH/DELETE /rhythms/{id}` | The ordinary week. `role` names the job, and makes it if it's new |
| `POST /habits/{id}/log` | |
| `GET/POST /decisions` · `PATCH /decisions/{id}` | |
| `GET /memories?q=&kind=` · `POST` · `GET/PATCH/DELETE /memories/{id}` | `q` uses vector and text search. Delete is permanent |
| `GET /agents` · `PATCH /agents/{slug}` · `GET /agents/{slug}/runs` | |
| `GET /agents/working` | Who is thinking right now |
| `GET /approvals?status=` · `GET /approvals/{id}` · `POST /approvals/{id}/approve` · `/reject` | Approve accepts an edited payload |
| `GET /drafts` · `PATCH /drafts/{id}` · `POST /drafts/{id}/sent` | |
| `GET /activity?actor=&entity=` · `POST /activity/{id}/undo` | |
| `GET /insights` · `POST /insights/{id}/act` · `/dismiss` · `/snooze` | |
| `GET /notifications` · `POST /notifications/read` · `GET /reminders/upcoming` | |
| `GET /devices` · `PUT /devices/{id}` · `DELETE /devices/{id}` | Push token and mode |
| `PUT /devices/{id}/hands` | "I'm here", with what she may do on this device |
| `POST /devices/{id}/take` · `/report` | What waits for this device, each once · how it went |
| `POST /chat/stream` | The same as `/chat`, with a line for each step on the way |
| `POST /voice/session` | A one-time token for a live conversation with Google |
| `GET/POST /reminders` · `PATCH/DELETE /reminders/{id}` | What they asked to be reminded of |
| `GET/POST /files` · `GET/PATCH/DELETE /files/{id}` · `/content` · `/text` | 4 MB each, 100 MB in all |
| `GET /tools` · `PUT /tools/{name}` · `GET /actions` | What she may use, and what she did with it |
| `POST /integrations/github` · `GET /integrations/gmail/start` · `GET/POST /mcp-servers` | Connections |
| `GET/POST /work` · `GET/PATCH /work/{id}` · `/pause` · `/resume` · `/cancel` · `/run` · `/hook` · `POST /hooks/{token}` | Work she does alone, and starting it from another app |
| `GET/POST /skills` · `PUT/PATCH/DELETE /skills/{slug}` | Their own instructions for such work |
| `GET /reviews?kind=` | |
| `GET/POST /research` | |
| `GET /integrations` · `POST /integrations/ics` · `GET /integrations/google/start` · `/callback` · `POST /integrations/sync` · `DELETE /integrations/{provider}` | |
| `GET /ai/usage` | What is left of today's free allowance, and whether the demo brain is on |
| `GET /export` · `DELETE /me?confirm=delete everything` | Full JSON export · delete account and all data |
| `POST /internal/worker/run` · `GET /internal/keepalive` | Worker · daily keep-alive and job repair |

## Conventions
- Cursor pagination: `{items, next_cursor}`, default 50.
- Creates accept `Idempotency-Key`; chat uses `client_message_id`. A repeat returns the first result.
- Errors `{"error": {"code": "not_invited", "message": "..."}}`. Codes: `unauthenticated`, `not_invited`, `not_found`, `invalid`, `conflict`, `ai_unavailable`, `rate_limited`, `internal`.
- Per-user limit of 20 chat messages a minute, counted in Postgres.
- CORS: `WEB_ORIGIN` and localhost only.
