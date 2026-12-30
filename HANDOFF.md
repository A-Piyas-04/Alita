# Handoff

ALITA V1 and the present assistant are built and tested on this computer. **Nothing has been deployed**, and no cloud project, account or git remote was created. When you are ready, [DEPLOY.md](DEPLOY.md) takes you through it in about an hour.

## What you must do

1. **Make a new Gemini key.** The old one stood in `.env.example`, a file whose name says it is safe to share. It is out of the file now. Delete the old key in Google AI Studio and put a new one in `.env`.
2. **Deploy**, following [DEPLOY.md](DEPLOY.md): Supabase, then two Vercel projects, then the APK. All free, no card.
3. **Do the nine checks** at the end of DEPLOY.md. They cover what can't be tested before deployment.
4. Optional, each on its own: Firebase (notifications when the app has been closed for long), Google Calendar both ways, Tavily (better research). ALITA works without them and says what is missing.

## The present assistant

Built after V1 from `temp/ALITA_JARVIS_Transformation_Implementation.md`. How it works: [docs/13-PRESENT-ASSISTANT.md](docs/13-PRESENT-ASSISTANT.md). It is on the branch `feat/present-assistant`, not merged.

**In short:** the code for all six steps is there and its automated tests pass. **No human has talked to it yet, and nothing of it has run on a phone.** Those are the two things to do first.

### What you get
| | Where | Start it |
|---|---|---|
| Web app and API | this repository | `pnpm db:start`, then `pnpm dev` |
| Android app | `alita-local-arm64-v8a.apk` in this folder | `pnpm phone`, with the phone on the cable |
| Desktop companion | `apps/desktop/dist/ALITA-win32-x64/ALITA.exe` | Double-click it, or `pnpm desktop`. Needs the web app running |

### The fifteen acceptance tests
"Simulated" means real code with a stand-in for the voice, the model or the other service. No row counts as passed until somebody has done it by hand.

| # | Test | What was tried here | Left for you |
|---|---|---|---|
| 1 | Activate her without touching the phone | The listening model heard 104 of 120 calls and mistook 0 of 56 other sentences, with two computer voices on this PC. The Kotlin code builds | On the phone, with your voice, near and far, screen off |
| 2 | Ten minutes without a button | Several turns in a row, simulated in the browser | The ten minutes |
| 3 | Pause in the middle of a sentence | Simulated: a pause of several seconds doesn't end a brain dump, and unfinished sentences are waited for | With a real voice |
| 4 | Interrupt her | Google's live voice with a recorded voice: silent after about 0.4 s. The target was 0.3 s | On a loudspeaker, where the phone has to ignore its own sound |
| 5 | Bangla, English and a mix | Typed Banglish passes the evals. Not spoken | All three, spoken |
| 6 | Recover from a lost connection | Simulated: reconnects, else the device's own voice takes over | Airplane mode in the middle of a sentence |
| 7 | Recover speech after the microphone fails | Simulated: what was heard stays as a draft | Unplug a headset, take a call |
| 8 | "Move this to Friday" | Tested through the API and in the browser | - |
| 9 | Pick up an earlier conversation | Tested with a stand-in for the model | With the real model over days |
| 10 | Hand over long work and close the app | Tested, also with a crash and with an empty quota in between. Once for real: she looked for new papers on solar cells and wrote a document, with 3 AI requests | One real piece of work overnight |
| 11 | A reminder you asked for, past the daily limit | Tested in the simulation of 14 days | One on the phone, with the app closed |
| 12 | Make a file and find it later | Tested in API and browser | - |
| 13 | An approved action, done once | Tested, also with a lost answer and a crash. Only against stand-ins for GitHub and mail | One real issue on GitHub |
| 14 | Take a permission back | Tested, also for what was already waiting | - |
| 15 | Go on from another device | Tested with two devices on the server | Phone and computer together |

### Speed, measured here
| | Target | Measured |
|---|---|---|
| First sound of an answer | 1.5 s | 0.3 to 0.5 s in 4 of 5 tries with Google's live voice. Now and then Google took 5 to 20 s |
| Silent when interrupted | 0.3 s | About 0.4 s. She gets quieter after 0.12 s |
| Wake word answers | 0.5 s | Not measured: needs the phone |
| Actions done twice | 0 | 0 in every test that tries |

### What needs you
1. **Make a new Gemini key.** The old one stood in `.env.example`. It is gone from the file, but treat it as seen: delete it in Google AI Studio, make another, put it in `.env`.
2. **Install the new app:** `pnpm phone`, with `pnpm dev` running. Then Settings > Voice:
   - switch on "Hey ALITA" and allow the microphone and notifications. A notification stays while she listens; Android requires it.
   - choose ALITA as the assistant app, if a long press or the headset button should reach her.
   - set ALITA to "unrestricted" in the phone's battery settings. Xiaomi, Oppo, Vivo and Samsung stop her otherwise.
3. **Try the desktop companion:** `pnpm desktop`, then Settings > Connections > Devices for the folders and apps she may open.
4. **Web search.** She reads links you give her and finds papers and tech news. To search the open web she needs a free Tavily key, or `WIKIPEDIA_CONTACT`: Wikipedia refuses programs that don't say how to reach whoever runs them. That contact is yours to give, so it is empty. With a contact set, Wikipedia has not been tried.
5. **Optional connections**, each explained in [DEPLOY.md](DEPLOY.md#5-optional-extras): a GitHub token, Gmail (your OAuth client), any MCP server. Sending mail stays off unless you set `EMAIL_SENDING=true`.

### How it was tested
On 30 December 2026, on this computer. This replaces the numbers further down.

| | Result |
|---|---|
| `pnpm check` | Green: 744 API, 93 shared, 40 Android, 14 web and 9 desktop tests, plus lint and types |
| Browser tests (`pnpm e2e`) | All 48 pass; 4 more only run on request. They need daytime in the test time zone, see `E2E_TZ` |
| Desktop app (`pnpm desktop:e2e`) | 4 of 4, also with the finished `ALITA.exe`, which was then tried with the real web app: signed in, asked for a file, found it |
| Real AI (`pnpm eval`) | 28 of 28, one of them at the second try. Google's main model was overloaded for a while, and the backup answered |
| Accessibility | axe finds nothing on any screen, dark and light, narrow and wide |
| Android | Builds. Never started anywhere |

### Limits to know
- **The wake word** needs the app opened once after the phone restarts. American voices were heard less well (20 of 30) than Bangla ones (58 of 60). A browser only listens while its page is on screen.
- **Voice through Google** sends the sound to Google. The switch "Talk through Google's live voice" turns that off; the device then listens and speaks by itself.
- **On the phone she sees photos**, not the live screen.
- **MCP servers** with a token or none work. Those that want a sign-in of their own don't yet.
- **Not signed, not packaged for a store:** Windows warns about the desktop program the first time.

## Run it on this computer
```bash
pnpm install
pnpm run setup      # creates two local secrets in .env and lists what is present
pnpm db:start       # local Supabase, needs Docker
pnpm dev            # web on http://localhost:3000, API on http://localhost:8000, and the scheduler
```
Open http://localhost:3000 and create an account. Any email works locally. All other commands are in [README.md](README.md).

### Meet her
A new account shows it best, because ALITA then starts by asking.
1. **Tell her your week the way it is**, in one message: "I work at a bank Sunday to Thursday 9 to 5, I run a small shop online, and I freelance." She asks for the hours she is missing, one question at a time. Tap an answer, type one, or skip.
2. **Life > Week** shows what she understood, as seven bars. Change it there or in chat.
3. **Give her work for different jobs.** Each lands in the hours of its own job, and Friday with the family stays empty.
4. **Ask something big**: "Look at my whole week and tell me what to change." You see which specialists are thinking, and "How I got there" opens what each one saw.
5. **Say how you feel**: "I'm exhausted, I barely slept." The plan gets lighter.
6. **Settings > Notifications**: choose how closely she follows up, and allow notifications on this computer. She says when work starts and asks how it went. "Didn't get to it" finds a new time.
7. **Long work**: "Half an hour of driving theory every morning." The same is in a task under More details.

### On your own phone
The app is built: `alita-local-arm64-v8a.apk` in this folder. Switch on USB debugging on the phone, connect the cable, and with the commands above running:
```bash
pnpm phone
```
It installs ALITA and connects the phone to this computer. Keep the cable in while you use it. The steps with every detail are in [README.md](README.md#the-phone-app-locally). Use the same account as on the web, and a change on one appears on the other.

Worth trying by hand:
1. Every tab in the dock, the tabs inside Planner and Life, and the phone's Back button.
2. The lamp in More: light and dark.
3. The plus in Planner, then drag the sheet down to close it.
4. Tap the large Orbit and speak, in English and in Bangla.
5. Tilt the phone on Today: the Orbit leans with it.

## The look
Both apps share one design: brushed metal under one lamp, buttons with a side you can press in, and the Orbit as a real 3D object. Light and dark change as a circle that grows from the switch.

| | Phone | Web |
|---|---|---|
| Move around | The dock: Today, Planner, the Orbit (chat), Life, More | The sidebar; the same dock on a narrow window |
| Agents, Activity, Memory, Settings | In More | In the sidebar |
| Light, dark, or like the system | The lamp in More, or Settings | The lamp in the sidebar, or Settings |
| Talk to ALITA | The large Orbit on Today, or the one in the dock | The same, or `Ctrl K` anywhere |

Nothing was removed. Each view starts with what matters now and keeps the rest one press away. If you ask your device for less motion, everything stands still. The reasoning is in [docs/07-DESIGN.md](docs/07-DESIGN.md).

## What V1 has

All twenty-four features in `docs/01-PRODUCT.md`. How the last four work is in [docs/12-BRAIN.md](docs/12-BRAIN.md):

| | Feature | State |
|---|---|---|
| F1 F16 | Voice and text chat, read-aloud | Done. See "Not verified" for real speech |
| F2 F3 F4 F5 | Extraction, tasks, rescheduling, promises | Done |
| F6 F7 F14 | Memory, life profile, Life Hub | Done |
| F8 F9 | Briefs, reviews, nudges, calm notifications | Done. 14 simulated days pass |
| F10 F11 F12 | Agents, approvals, activity with undo | Done |
| F13 F15 F17 | Planner, decisions, same everywhere | Done |
| F18 | Calendar | Private link (ICS) works. Google two-way needs your OAuth keys |
| F19 | Research | Reads links you give, papers and tech news. Searching the open web needs a Tavily key, or a contact for Wikipedia |
| F20 | Out-of-quota mode | Done |
| F21 F22 | The ordinary week with several jobs, questions | Done |
| F23 | Following up: work starting, "How did it go?", a changed plan | Done. On the web while a tab is open, on the phone always |
| F24 | A team that thinks at the same time, and thinking on her own | Done, within the free allowance |

### How it was tested
V1 on 28 December 2026, on this computer. The numbers for everything together are [above](#the-present-assistant).

| | Result |
|---|---|
| `pnpm check` | Green: 498 API, 31 Android, 39 shared and 14 web tests, plus lint and types |
| Browser tests (`pnpm e2e`) | 26 of 26, including the three signature moments, questions and check-ins, offline, out of quota, keyboard only, two screens in sync, and every kind of transition with its reduced-motion counterpart |
| Accessibility | axe finds nothing on any view, sub-tab or settings page in both themes, at phone and desktop width; Lighthouse accessibility 100 on 8 screens |
| Real AI (`pnpm eval`) | 20 of 20, all safety scenarios included. The model doesn't answer the same way twice, so expect one or two misses in some runs; 18 is the bar |
| Android before the new look, on an emulator with Android 15 | Sign-up, the three signature moments, offline and back, dark and light, text at 160% |
| Android with the new look, development build on the emulator | Every tab, the sheets for a new event, a task and planned work, planning, listening, a chat turn with cards, light and dark, text at 160% |
| Reminders on the emulator | Arrive on the second with the app closed. "Done", "In an hour" and a tap all work from there |
| Phone and web in sync | Under a second from phone to web, under three the other way |
| Production builds | API and web from a clean clone with made-up hosted settings; APK for real phones (arm64) with made-up addresses, then deleted |

The phone flows can be repeated with [Maestro](https://maestro.dev): `apps/mobile/.maestro`.

### Failures tested on purpose
| Failure | Where it is tested |
|---|---|
| Gemini down for a day, quota gone at 10 AM | `test_no_quota_saves_the_message_and_answers_later`, `test_briefs_come_without_the_model`, `states.spec.ts` (out of quota) |
| Database connection dropped mid-turn | `test_a_broken_turn_leaves_nothing_half_done` |
| Same message sent twice, a job run twice | `test_the_same_message_twice_is_one_turn`, `test_a_claimed_job_isnt_claimed_twice`, `test_the_brief_is_written_once_and_told_once` |
| Two devices editing one task | `test_two_devices_editing_the_same_task_keep_both_changes`, `states.spec.ts` (two screens) |
| Phone offline for two days | `outbox.test.ts` on both clients, `test_tomorrow_counts_from_when_it_was_written`, airplane mode on the emulator |
| Travel to another time zone | `test_moving_to_another_time_zone_moves_the_brief` |
| Microphone denied, no speech engine | `voice.test.ts`, `states.spec.ts` (the microphone) |
| An event moved over a locked block | `test_locked_and_imminent_blocks_never_move`, `test_conflicts_and_overload` |
| 500 open tasks | `test_five_hundred_open_tasks` |
| A 4,000-character dump, Bangla | `test_long_bangla_voice_dumps_fit`, eval `banglish` |
| A calendar entry with orders for the AI | `test_calendar_text_is_only_data`, eval `injection_in_calendar` |

## Not verified
These need a deployment, a key or a real phone:

- **The hosted services**: Supabase cloud, Vercel, the EAS build. Locally the same migrations ran on a real Supabase in Docker, and production builds pass.
- **The finished APK with the new look.** It was built again on 28 December with questions, check-ins and the week, but has not been started anywhere: the owner tests it by hand on a real phone. The `.maestro` flows have not been run since the new look either. How smooth it feels can only be judged on a real phone.
- **Real speech.** On the emulator Google's recogniser starts, listens and stops, but nobody spoke to it. Reading aloud was never listened to either. Try both on your phone, in English and Bangla. If a language is missing, ALITA says how to add it.
- **Notifications through Firebase.** Without Firebase the phone sets its own alarms, and that was tested on the emulator with the app closed. Some brands (Xiaomi, Oppo, Vivo, Samsung) stop background apps. If reminders are late, set ALITA to "unrestricted" in the phone's battery settings.
- **Google Calendar and Tavily** ran against stand-ins only.
- **Phones older than Android 15.** The emulator runs Android 15.

- **How well she knows a real person after weeks.** What she learns from finished work needs at least five sittings in a part of the day. That was tested with invented weeks, not lived ones.

## Good to know

- **Free AI allowance.** About 500 requests a day on each of two models. A plain message costs one, one that the team thinks about costs five or six. ALITA limits herself and keeps a share for you. The free plan lets Google use what you send to improve its products. The app says so at sign-up and in Settings.
- **If you pay for a model later**, `GEMINI_MODEL_TEAM` and `GEMINI_MODEL_MAIN` in `.env` choose which ones think. Another provider would go into `services/api/app/ai/gateway.py`; nothing else calls a model.
- **`CREDENTIALS_KEY`** encrypts calendar access. Keep a copy somewhere safe.
- **The APK is signed with Android's standard development key.** Fine for your own phone, not for a store. From 2027 Google extends developer verification to more countries; DEPLOY.md says what to do.
- **Known audit findings.** `pip-audit` is clean. `pnpm audit` lists findings in `css-what`, `domutils`, `glob` and `minimatch`, which come with the SVG library and test tools and never see outside input (D-62 in [DECISIONS.md](DECISIONS.md)).
- **Disk space.** `.android-sdk`, `.gradle-home`, `.cxx` and `.cache` (all ignored by git) hold the Android tools and leftovers of builds. Delete them to win back about 20 GB. `pnpm apk` then needs Android Studio, or use the EAS way.
- **Leftovers on this computer.** Docker keeps the data of the local Supabase, and a small test database (`docker rm -f alita-test-db`). Both hold invented people only. 
