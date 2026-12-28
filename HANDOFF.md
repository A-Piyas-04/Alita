# Handoff

ALITA V1 is built and tested on this computer. **Nothing has been deployed**, and no cloud project, account or git remote was created. When you are ready, [DEPLOY.md](DEPLOY.md) takes you through it in about an hour.

## What you must do

1. **Look at `.env.example`.** It contains what looks like a real Gemini key. The file was never committed, but the name suggests it is safe to share, and it isn't. Delete the key from it. If you ever sent that file to anyone, make a new key in Google AI Studio and put it in `.env`.
2. **Deploy**, following [DEPLOY.md](DEPLOY.md): Supabase, then two Vercel projects, then the APK. All free, no card.
3. **Do the nine checks** at the end of DEPLOY.md. They cover what can't be tested before deployment.
4. Optional, each on its own: Firebase (notifications when the app has been closed for long), Google Calendar both ways, Tavily (better research). ALITA works without them and says what is missing.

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

## What is finished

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
| F19 | Research | Works with Wikipedia and links you give, and says "limited sources". Better with a Tavily key |
| F20 | Out-of-quota mode | Done |
| F21 F22 | The ordinary week with several jobs, questions | Done |
| F23 | Following up: work starting, "How did it go?", a changed plan | Done. On the web while a tab is open, on the phone always |
| F24 | A team that thinks at the same time, and thinking on her own | Done, within the free allowance |

### How it was tested
Everything below ran on 28 December 2026 on this computer.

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
