# 8. Security and privacy

ALITA holds someone's whole life. Treat every item here as a requirement.

## Be honest about the free tier
Google may use free-tier Gemini content to improve its products; it does not do so on the paid tier. The onboarding notice must say this plainly and record `privacy_ack_at`:

> To think, ALITA sends your messages and relevant parts of your schedule and memories to Google's Gemini. On the free plan, Google may use that content to improve its products, and people may review it. Don't share passwords, ID numbers or anything you need kept secret. Things you mark private never leave your ALITA database.

Settings > Privacy repeats it, with the effect of switching to a paid key.

## Controls
| Risk | Control |
|---|---|
| Someone else signs up and uses the quota | `ALLOWED_EMAILS` checked on every request. Turn off new sign-ups in Supabase after the owner registers |
| Reading another user's data | RLS on every table, `user_tx`, tests with two users |
| Leaked service credentials | Only the API holds the database URL. Clients get the publishable key only. Secrets live in Vercel env and Supabase Vault |
| Calendar tokens | Encrypted with Fernet (`CREDENTIALS_KEY`), in a table clients can't read |
| Prompt injection from calendars, web pages, files, mail or pasted text | Marked as data in the prompt; after reading anything from outside, every action asks first; policy is code; handles limit what can be touched; at most 5 updates per turn |
| ALITA does something unwanted | Approvals, undo, activity log |
| Secrets typed into chat | `redact.py` before storing and before sending |
| Research fetches internal addresses (SSRF) | https only, resolve and block private, loopback, link-local and metadata ranges, re-check after redirects (3 maximum), 2 MB and 10 s limits, text and HTML only |
| Worker endpoint abuse | 32+ byte secret, constant-time comparison |
| XSS | React escaping, no `dangerouslySetInnerHTML`, CSP without inline scripts (use nonces), sanitised links |
| Token theft on the phone | Session in `expo-secure-store` (chunk values over 2 KB) |
| Sensitive lock-screen text | Setting: show full text, or only "ALITA has an update" |
| A device doing something nobody wanted | Each device has its own short list, checked there and not only here; names instead of paths; no tool takes a command; what is late is dropped. See doc 13 |
| The desktop app's bridge | Only pages of her own address, only the top frame; sandboxed; every other link opens in the browser |
| A microphone that is always on | The wake word is off until switched on, runs on the phone alone, and has a permanent notification |
| The live voice token | Works once, for one connection that has to open within two minutes and lasts at most 30, and can't change what it was made for |
| Downloads in the build (wake word) | Fixed addresses and SHA-256 sums |
| Private data in logs | Log IDs, types, timings and token counts. Never content, prompts or tokens |
| Vulnerable packages | Lockfiles committed; `pnpm audit` and `uvx pip-audit` in Phase 10 |

Google OAuth: request only `calendar.events` plus the calendar list read scope, use `state` and PKCE, and store only the refresh token.

## The user's rights
Export everything as JSON. Delete one memory, or the whole account (removes the auth user; everything cascades). Deleting a memory is a real delete: its text must not survive in `activity_log.before`, so log only the ID and type, and it has no undo (confirm first). Disconnecting a calendar revokes the token and removes imported events.

## Wellbeing
If a message suggests crisis or danger, ALITA drops the planning, answers with care and points to local emergency help and trusted people. Nudges about such content are never generated. No streaks, no shame, no engagement tricks.
