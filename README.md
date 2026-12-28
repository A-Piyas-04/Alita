# ALITA

**A**utonomous **L**ayer of **I**ntelligent **T**hinking **A**gents: a personal AI chief of staff. Say what's on your mind, by voice or text, and it becomes an organised day. ALITA gets to know your life by asking, plans each job in its own hours, checks how it went, keeps track of what you promised to whom, moves work when plans change, speaks up when something matters, and asks before anything that touches other people.

One shared brain, two apps: a web app and an Android app. Designed to run at $0.

| | |
|---|---|
| [DEPLOY.md](DEPLOY.md) | Put it online and on your phone, step by step |
| [HANDOFF.md](HANDOFF.md) | What is finished, what is left for the owner, what isn't verified |
| [DECISIONS.md](DECISIONS.md) | Every choice made along the way, and why |
| [docs/](docs) | The full specification |

## Run it on your computer

You need Node.js 22.13+, [pnpm](https://pnpm.io) 11, Python 3.12, [uv](https://docs.astral.sh/uv/) and Docker.

```bash
pnpm install
pnpm run setup        # creates two local secrets in .env, and shows which settings are present
pnpm db:start         # local Supabase in Docker. The first time downloads about 2 GB
pnpm dev              # web on http://localhost:3000, API on http://localhost:8000
```
Open http://localhost:3000 and create an account. Any email works locally.

With `GEMINI_API_KEY` in `.env` ALITA really thinks. Without it, or with `LLM_MODE=fake`, she runs on a small demo brain and says so.

`pnpm dev` also points the local database's scheduler at your API, so briefs, check-ins and nudges arrive as they will once deployed. If you started the database after `pnpm dev`, run `pnpm db:cron` once.

### The phone app, locally
1. On the phone, open Settings > About phone and tap **Build number** seven times. Then switch on **USB debugging** in Settings > System > Developer options. Some brands put these elsewhere: search the settings for "build number".
2. Connect the phone with a USB cable and answer **Allow**.
3. With `pnpm db:start` and `pnpm dev` running:
```bash
pnpm apk        # builds alita-local-arm64-v8a.apk. Only needed again after a change
pnpm phone      # installs it and connects the phone to this computer
```
Keep the cable in: this copy of the app talks to the ALITA on your computer through it. After unplugging or restarting the phone, run `pnpm phone` again. A deployed ALITA needs no cable, see [DEPLOY.md](DEPLOY.md).

## Commands
| Command | What it does |
|---|---|
| `pnpm dev` | Web and API, restarting on changes |
| `pnpm check` | Lint, types and all tests. Needs Docker for the test database |
| `pnpm e2e` | Browser tests against the local Supabase |
| `pnpm eval` | 20 conversations with the real model, about 35 requests. Use sparingly |
| `pnpm apk` | An Android APK built here |
| `pnpm phone` | Puts that APK on the phone on your USB cable, and connects it |
| `pnpm gen:api` | Regenerates the TypeScript client after an API change |
| `pnpm format` | Formats everything |
| `pnpm db:stop` | Stops the local Supabase |

## How it is put together
```
apps/web               Next.js
apps/mobile            Expo (React Native), Android
services/api           FastAPI. engine/ is the product: scheduling, priority, dates, permissions
packages/api-client    The typed client and everything both apps share
packages/tokens        Colours, type and spacing, from spec/design/tokens.json
supabase/              Migrations and database tests
spec/                  Prompts, AI contract, evals. Written by scripts/sync-spec.mjs, except evals and design
```
The rules that shape it:
- **Code computes, the model converses.** Dates, free time, conflicts, priorities and permissions are plain Python with tests. The model extracts, explains and drafts, in one call for a plain message. For a whole week or a hard choice, several specialists think at the same time and ALITA decides ([docs/12-BRAIN.md](docs/12-BRAIN.md)).
- **Nothing happens to other people without a yes.** ALITA can't send messages at all. She drafts, you send.
- **Moving your work doesn't change your promise.** A promised date changes only when you say the other person agreed. The database itself refuses anything else.
- **It works without AI.** When the free allowance runs out, the planner, reminders and briefs carry on, and messages are answered later.
