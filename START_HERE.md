# Start here (for you, the human)

This folder is everything Claude Code needs to build ALITA. You make no product or technical decisions. The only things nobody else can do are create accounts in your name and copy keys.

## 1. Install (once)
Claude Code, Node.js 22.13+ (or 24), Git, [uv](https://docs.astral.sh/uv/) and, if your computer can run it, Docker Desktop. Docker lets Claude test the database locally; without it Claude uses your Supabase project instead.

## 2. Create the free accounts and copy the keys
Copy `env.example` to a new file named `.env` in this folder, then fill it in. **Never paste keys into the chat.** Do not add a payment card anywhere.

| # | Account | What to copy into `.env` |
|---|---|---|
| 1 | [Google AI Studio](https://aistudio.google.com) | An API key from a project **without billing** |
| 2 | [Supabase](https://supabase.com) | New project, region **South Asia (Mumbai)**. Copy project ref, URL, publishable key and the *transaction pooler* connection string |
| 3 | [Vercel](https://vercel.com) (Hobby) | An access token |
| 4 | [Expo](https://expo.dev) | An access token |
| 5 | Firebase, *optional* | Needed for push notifications when the app is closed. Without it, reminders are scheduled on the phone itself |
| 6 | Google Cloud OAuth, *optional* | Needed for two-way Google Calendar. Without it, ALITA reads your calendar through a private link |

Exact clicks for each are in `docs/09-DEPLOYMENT.md`. You can start with only #1 to #4, or even with none: Claude will build and test everything with fakes and connect the real services at the end.

## 3. Run
```bash
cd alita
git init
claude --permission-mode auto
```
If that mode isn't available to you, use `claude --permission-mode acceptEdits` and approve commands as they come up.

Then paste:

> Read CLAUDE.md and build ALITA V1 completely, phase by phase, following docs/10-IMPLEMENTATION-PLAN.md. Make every decision yourself using the decision rules. Don't stop between phases.

If the session ends or hits a usage limit, open Claude Code here again and type `/continue-build`. Progress is saved in `PROGRESS.md`.

## 4. What you get
A web app at a `vercel.app` address, an Android APK to install, and `HANDOFF.md`, written by Claude at the end, listing anything still waiting on you.

## Know this before you use it with real life data
- **Google may use free-tier Gemini content to improve its products.** Paid-tier content isn't used that way. ALITA hides obvious secrets and has "private" memories that are never sent to the AI, but ordinary conversation is sent. Don't tell it passwords, ID numbers or things you couldn't bear being read. Turning on billing later removes this concern and needs no code change.
- **Free means limited.** Roughly 500 AI requests a day on the main model as of December 2026. The design needs about 5 a day in the background plus 1 to 2 per message, so normal use fits. Google can change this at any time.
- **Android only for V1.** An iPhone app needs a paid Apple account. The web app works on iPhone.
- **Installing the APK may get stricter in 2027.** Google is extending developer verification to all certified Android devices. `docs/09-DEPLOYMENT.md` has the options.
