<h1 align="center">
  <img src="docs/images/banner.webp" width="100%" alt="ALITA: Autonomous Layer of Intelligent Thinking Agents. Tell her what's going on. She plans your week around your real life, and asks how it went.">
</h1>

<p align="center">
  <b>A personal AI chief of staff for web, Android and your computer. She runs on free services only.</b>
</p>

<p align="center">
  <a href="#run-it-on-your-computer">Run it</a> &nbsp;|&nbsp;
  <a href="#the-phone-app-locally">Phone app</a> &nbsp;|&nbsp;
  <a href="DEPLOY.md">Deploy</a> &nbsp;|&nbsp;
  <a href="docs/12-BRAIN.md">How she thinks</a> &nbsp;|&nbsp;
  <a href="docs">Full specification</a>
</p>

Say what's on your mind, by voice or text, and it becomes an organised day. ALITA learns your week by asking about it, gives each job its own hours, remembers what you promised to whom, and changes the plan when life does.

<p align="center">
  <img src="docs/images/app.webp" width="100%" alt="The web app showing today's plan, next to a phone where ALITA asks what fills your days.">
</p>

## What she does

<table>
  <tr>
    <td width="33%" align="center"><img src="docs/images/phone-week.webp" alt="The ordinary week as seven bars: a bank job, an online shop in the evening, freelance work on Saturday, and Friday kept free for the family."></td>
    <td width="33%" align="center"><img src="docs/images/phone-check-in.webp" alt="ALITA asks how planned work went. The answers are Finished it, Made progress and Didn't get to it."></td>
    <td width="33%" align="center"><img src="docs/images/phone-talk.webp" alt="The Today screen with the large Orbit to press and talk to."></td>
  </tr>
  <tr>
    <td valign="top"><b>Knows your week</b><br>Three jobs, a course, Fridays with the family: each has its own hours. Work for one never lands in another, and free time stays free.</td>
    <td valign="top"><b>Follows up</b><br>She says when work starts and asks how it went. One tap answers, and the plan changes with it.</td>
    <td valign="top"><b>Listens</b><br>Press the Orbit and talk, or type. English, Bangla or a mix of both.</td>
  </tr>
</table>

- **Asks what she doesn't know**, one question at a time, and you can always skip it.
- **Keeps your promises apart from your plans.** Moving your work never changes the date you gave someone.
- **Helps when something slips.** She finds a new time, or drafts the message that asks for one.
- **Thinks ahead.** She goes over your week each morning, and again when a day falls apart.
- **Explains herself.** Every change she makes comes with its reason, and most can be undone in one tap.

## Someone to talk to

- **Talk for as long as you like.** Pause, interrupt her, change the subject and come back to it. No button in between.
- **"Move this to Friday."** She knows what you are looking at, and can look at your screen when you show it to her.
- **She has hands.** Files, GitHub, Gmail drafts, the web, your phone and your computer, each with its own permission.
- **She works while you don't.** "Every Monday, look for new papers on this and tell me what changed."

How it works, and where its limits are: [docs/13-PRESENT-ASSISTANT.md](docs/13-PRESENT-ASSISTANT.md).

## A team, not a chatbot

A plain message gets one quick answer. A whole week, a hard choice or an exhausted day gets up to four specialists at the same moment. ALITA weighs what they say and decides, and you can open what each of them saw.

<p align="center">
  <img src="docs/images/team.webp" width="100%" alt="Your message goes to Planning, Personal life, Goals and Monitoring at the same time. ALITA weighs their advice and decides, and code checks dates, free time and what needs your yes.">
</p>

## Rules she can't break

| Rule | What it means |
|---|---|
| **Nothing goes out without you** | She drafts, you send. What changes something elsewhere waits for your yes |
| **Code computes, the model talks** | Dates, free time, conflicts and permissions are tested Python, not guesses |
| **A promise is a promise** | Its date changes only when you say the other person agreed. The database refuses anything else |
| **Private stays private** | Memories you mark private, and passwords, never reach the AI |
| **She works without AI** | When the free allowance runs out, plans, reminders and briefs carry on, and your messages are answered later |

## Light or dark

<p align="center">
  <img src="docs/images/light.webp" width="100%" alt="The same Today screen in the light theme.">
</p>

## Run it on your computer

You need Node.js 22.13+, [pnpm](https://pnpm.io) 11, Python 3.12, [uv](https://docs.astral.sh/uv/) and Docker.

```bash
pnpm install
pnpm run setup        # creates two local secrets in .env, and shows which settings are present
pnpm db:start         # local Supabase in Docker. The first time downloads about 2 GB
pnpm dev              # web on http://localhost:3000, API on http://localhost:8000
```

Open http://localhost:3000 and create an account. Any email works locally.

With `GEMINI_API_KEY` in `.env` ALITA really thinks. A key is free at [Google AI Studio](https://aistudio.google.com). Without one she runs on a small demo brain, and says so.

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

The first `pnpm apk` also downloads the open model that hears "Hey ALITA" and its library (60 MB together). It is checked before it is used and stays on your phone.

### On your computer

```bash
pnpm desktop         # a tray icon, Ctrl+Shift+Space from any program, and a floating Orbit
pnpm desktop:pack    # makes a program of it in apps/desktop/dist
```

It opens the web app, `http://localhost:3000` unless you give it another address. In Settings > Connections > Devices you choose which apps, folders and scripts she may use there. She learns their names, never their paths.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Web and API, restarting on changes |
| `pnpm check` | Lint, types and all tests. Needs Docker for the test database |
| `pnpm e2e` | Browser tests against the local Supabase |
| `pnpm desktop:e2e` | The real desktop app, against a stand-in for the web app |
| `pnpm eval` | 20 conversations with the real model, about 35 requests. Use sparingly |
| `pnpm apk` | An Android APK built here |
| `pnpm phone` | Puts that APK on the phone on your USB cable, and connects it |
| `pnpm gen:api` | Regenerates the TypeScript client after an API change |
| `pnpm format` | Formats everything |
| `pnpm db:stop` | Stops the local Supabase |

## How it is put together

| Folder | What is in it |
|---|---|
| `apps/web` | The web app: Next.js, Tailwind |
| `apps/mobile` | The Android app: Expo, React Native, and a small Kotlin module for voice |
| `apps/desktop` | The desktop companion: Electron around the web app |
| `services/api` | The brain: FastAPI and Gemini. `engine/` holds scheduling, priority, dates and permissions |
| `packages/api-client` | The typed client and everything both apps share |
| `packages/tokens` | Colours, type and spacing, from `spec/design/tokens.json` |
| `supabase` | Database migrations and their tests |
| `spec` | Prompts, AI contract and evals. Written by `scripts/sync-spec.mjs`, except evals and design |

## Read more

| Document | What you find there |
|---|---|
| [DEPLOY.md](DEPLOY.md) | Put it online and on your phone, step by step |
| [HANDOFF.md](HANDOFF.md) | What is finished, what is left for the owner, what isn't verified |
| [docs/12-BRAIN.md](docs/12-BRAIN.md) | How she asks, follows up and thinks |
| [docs/13-PRESENT-ASSISTANT.md](docs/13-PRESENT-ASSISTANT.md) | Talking, tools, devices, and work she does alone |
| [DECISIONS.md](DECISIONS.md) | Every choice made along the way, and why |

<sub>The pictures show the real app with an invented person.</sub>
