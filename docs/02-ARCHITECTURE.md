# 2. Architecture

```
 Android (Expo)        Web (Next.js)
   |  speech + TTS on device  |
   |-------- HTTPS + JWT -----|-----------------.
   v                          v                 | realtime "changed" signals
 +--------------------------------------+       |
 | FastAPI on Vercel Functions          |       |
 |  routes -> services -> engine (pure) |       |
 |              \-> ai gateway --------------> Gemini free tier
 +-----------------+--------------------+       |
                   | pooled SQL                 |
 +-----------------v--------------------+       |
 | Supabase: Postgres + RLS + pgvector  |-------'
 |  Auth · Realtime · pg_cron (1/min)   |
 +-----------------+--------------------+
                   '-- only if a job is due: POST /internal/worker/run
                        -> brief, signals, reminders -> Expo Push -> phone
```

## Components
| Part | Choice | Notes |
|---|---|---|
| Web | Next.js App Router on Vercel Hobby | Mostly client components behind auth. Installable PWA (manifest + icons) |
| Mobile | Expo, Expo Router, development build | Speech and push modules don't run in Expo Go |
| API | FastAPI on Vercel Hobby, separate project, root `services/api` | One function. `maxDuration` 120 for chat and worker. Region `bom1` |
| Database | Supabase Free, region `ap-south-1` | psycopg 3 through the transaction pooler |
| Auth | Supabase email + password | Email confirmation off; the allowlist is the gate |
| Jobs | `jobs` table + pg_cron + pg_net | `supabase/migrations/20270101000002_cron.sql` |
| Vectors | pgvector, 768 dimensions, HNSW cosine | |
| Push | Expo Push + FCM, or local notifications | See doc 05 |
| Desktop | Electron around the web app | Tray, shortcut, floating Orbit, hands on the computer. See doc 13 |
| Live voice | Gemini Live, from the device with a one-time token | Falls back to the device's own speech |
| Wake word | sherpa-onnx on the phone | Fetched and checked by `scripts/wake-word.mjs`, not in the repository |

## Free-tier limits this design respects
Checked 2026-12-28, and re-checked against the official pages while building: the model names are current, and Google still publishes no free request numbers.

| Service | Limit | How we stay inside |
|---|---|---|
| Gemini 3.5 and 3.1 Flash-Lite | ~500 requests/day each, 10 to 15/min, 250K tokens/min | One call per turn, quota ledger, fallbacks |
| Gemini 3.8 Flash | ~20 requests/day, 5/min | Weekly review and explicit hard decisions only |
| Gemini Embedding 2 | ~100 requests/min | Embed memories and queries only; cache |
| Vercel Hobby | 1M function calls, **4 active CPU-hours**, 360 GB-hours memory, 100 GB transfer a month, 300 s per call | Waiting on Gemini costs little CPU. The worker wakes only for due jobs. No polling |
| Supabase Free | 500 MB database, 5 GB egress, 200 realtime connections, **pauses after 1 week idle** | Text only, clean-up job, daily keep-alive |
| Gemini Live | Sessions of about 15 minutes; free limits aren't published | A new session follows by itself. The device's own speech is always there |
| Expo Free | 15 Android builds/month, low-priority queue | Build locally when an Android SDK exists |

Google does not publish the free request numbers; these come from developers' own dashboards in October to December 2026. **Treat them as configuration.** The real limit is in AI Studio and in the `quotaValue` of a 429 response: read it and store it. Daily quotas reset at midnight Pacific, which is 14:00 in Dhaka (13:00 during US summer time).

Vercel Hobby is for personal, non-commercial use, which this is.

## Known consequences, handled
- **Cold start:** a second or two on the first request. Clients show cached data at once. Keep the bundle small: no pandas, no LangChain.
- **Supabase pausing:** `services/api/vercel.json` has one daily cron calling `GET /internal/keepalive`, which runs a query. pg_cron alone may not count as activity.
- **No background threads after a response.** Anything deferred becomes a `jobs` row.
- **At-least-once jobs:** handlers are idempotent, using `dedupe_key`, unique constraints and status checks.
- **Realtime is only a hint.** On a change event, invalidate the query. Also refetch on focus and reconnect.

## Repository
```
apps/web/            Next.js
apps/mobile/         Expo, and modules/alita-voice (Kotlin)
apps/desktop/        Electron
packages/tokens/     generated from spec/design/tokens.json: CSS variables + TS object
packages/api-client/ generated from OpenAPI (openapi-typescript + openapi-fetch)
services/api/
  app/main.py        FastAPI entrypoint (`app`)
  app/config.py      pydantic-settings; fails fast with a readable message
  app/db.py          pool, user_tx(), service_tx()
  app/auth.py        JWKS verification, allowlist
  app/routes/        thin HTTP
  app/services/      use cases, audit, transactions
  app/engine/        PURE: dates, priority, scheduler, conflicts, signals, policy, templates
  app/ai/            gateway, prompt, schemas, context, redact, embeddings, fake
  app/agents/        registry: slug, fragment, handlers
  app/jobs/          handler per job type
  app/delivery/      push
  app/toolbox/       what she can use: web, files, GitHub, mail, devices
  app/skills/        instructions for work she does alone
  app/tools/         google_calendar, ics, web_search, fetch
  tests/
```

## Versions seen on 2026-12-28 (latest stable)
Node 22.13+ or 24 · Expo SDK 58 / React Native 0.88 (SDK 59 is in beta, stable expected early January: use whatever npm tags `latest`) · Next.js 16.5 · React 19.3 · Tailwind 4.3 · TanStack Query 5 · supabase-js 2.121 · React Native Skia 2.14 · expo-speech-recognition 58.2 · FastAPI 0.169 · google-genai 3.12 · Pydantic 2.14 · psycopg 3.3 · pytest 9 · Vitest 5 · Playwright 1.66.
