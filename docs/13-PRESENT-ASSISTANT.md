# 13. The present assistant

What turns the planner with a chat box into someone who is there: she can be talked to for as long as you like, sees what you mean by "this", does things in other apps and on your devices, and works on while you don't look. Added after V1 at the owner's request. Where this file and an older doc differ, this file wins.

Nothing in the rules changed. Code still computes, the model still only understands and speaks, and what reaches other people still waits for a yes.

## Talking (`packages/api-client/src/live`)
One conversation (`session.ts`) with two interchangeable engines:

| Engine | Hears and speaks | When |
|---|---|---|
| `google.ts` | Google's Live model, through the device's own connection | Online, quota left, "Talk through Google's live voice" on |
| `device.ts` | The browser's or phone's recogniser and voice | Everything else, and at once when the first one fails |

- **She has one brain.** The Live model is ears and mouth. Each sentence goes to `POST /chat` like a typed one, through a single tool, and she says the answer word for word. Permissions, undo and cards are the same either way.
- **The key stays on the server.** `POST /voice/session` mints a token that works once, for one connection, with the whole setup locked in. The sound goes from the device to Google and is not stored by us.
- **Three ways to talk:** quick (one answer, then it ends), live (until you stop it, or after four quiet minutes), brain dump (she only listens until "that's it").
- **Interrupting** works: her voice gets quieter as soon as you make a sound and stops when it is speech. A pause in the middle of a thought isn't an end.
- **Nothing said gets lost.** Words are a draft on the device until they are sent. When a connection drops, the conversation reconnects; when that fails, the device takes over; when nothing can hear, what was heard is in the chat.
- **Commands** like "stop", "go back", "open the planner", "scroll down" are matched on the device (`commands.ts`), as whole sentences only.

### On Android (`apps/mobile/modules/alita-voice`)
A small native module. `Conversation.kt` hears and speaks at the same time with the phone's echo cancelling. `PresenceService.kt` is the visible service Android requires for a microphone out of sight: its notification says what is going on and ends it. `Presence.kt` decides who has the microphone, so the conversation, the wake word and dictation never want it at once.

### "Hey ALITA"
| Where | How | Limits |
|---|---|---|
| Android | sherpa-onnx with a 5.9 MB open model, on the phone (`WakeWord.kt`) | Off until switched on. Has to be switched on while the app is open; after a restart of the phone, open the app once. Uses some battery: silence isn't analysed |
| Browser | The browser's own on-device recognition | Only where that exists, only while the page is on screen |
| Desktop | Not there. A keyboard shortcut from any program instead | |

Nothing is kept and nothing leaves the device while she waits. The words are in `assets/wake/keywords.txt`: several spellings of the name, because the model writes what it hears. Measured on this computer with two synthetic voices: 104 of 120 calls heard (58 of 60 with the Bangla pronunciation, 20 of 30 with the American one), 0 of 56 other sentences mistaken for a call. Real voices in a real room are still to be tried.

**The assistant button.** ALITA can be chosen as the phone's assistant app. A long press, or the button on a headset, then opens a conversation. The phone has to be unlocked for the screen to open.

## Following along
- Every message carries where you are (`Where`: device, screen, day, open thing), so "move this to Friday" has a meaning. Checked by the server: an id that isn't yours means nothing.
- A conversation keeps a small state (topics, last things mentioned) so "that one" works and an earlier subject can be picked up again.
- "What if" changes nothing. Thinking aloud puts nothing on a list. Code enforces both.
- She can open a screen or point at a thing. On the phone, pointing means opening it.
- **Seeing** (`sight.ts`): the screen or the camera, switched on with a press, visible while it is on. One picture goes with each message and is deleted after a day. Seeing never includes controlling. On the phone it is a photo, not the live screen.

## Tools (`app/toolbox`, `services/doing.py`)
A tool has a name, an input and a **risk**. The user sets a level per tool in Settings > Connections. Taking one back counts at once, also for what is already waiting.

| Risk | Means | Without a choice |
|---|---|---|
| read | Looks | On her own |
| prepare | Makes something only the user has, or opens something in front of them | On her own |
| act | Changes something elsewhere that can be changed back | Asks |
| send | Reaches other people | Always asks, word for word. Off for the whole installation unless `EMAIL_SENDING=true` |

- A message that needs looking up costs one more model call, never more.
- **Once.** What she does outside is a row in `actions` first. If the answer gets lost it is "unsure" and nobody repeats it.
- **Swayed.** After reading something from outside, every action asks first, whatever the permission says. A page can contain orders; it mustn't be able to give them.
- Connected so far: web, papers, tech news, files, the user's own plan, GitHub (token), Gmail (OAuth), and any MCP server with an address and a token.

## Hands on your devices (`services/devices.py`, `toolbox/device.py`)
She never reaches into a device. She writes down what she wants, the device takes it while its app is open, checks it against what was allowed there, does it, and says how it went. The card shows that. After 90 seconds it isn't wanted any more: an alarm asked for this morning mustn't appear tonight.

| Device | Can |
|---|---|
| Phone | Open an app, a page or the map, set an alarm or timer, fill in a number in the phone app (you press call). One switch turns it all off |
| Desktop | Open the apps, folders and files on your list, find files by name or words, read how a Git repository stands, run a script from your list after a yes |
| Any | Take over the conversation: "go on with this on my phone" |

## The desktop companion (`apps/desktop`)
An Electron shell around the web app: tray, a shortcut from any program (Ctrl+Shift+Space), a floating Orbit, start with the computer. Run it with `pnpm desktop`, or make a program with `pnpm desktop:pack`.

- Paths stay on the computer. The server learns only the names you gave.
- A script runs exactly as it is: no arguments, no shell line. There is no tool for running a command.
- Files that could run are shown in their folder instead of opened. Links out of a chosen folder are refused.
- What is inside a file never leaves the computer through this. Git is read with the repository's own hooks switched off.
- Only pages from her own address reach any of it.

## Work she does alone (`services/work*.py`)
"Watch this", "every Monday", "find out and write it up": a `workflow` says what and when, a `workflow_run` is one time, a `workflow_step` one step. The queue moves a run on in slices of about 20 seconds, so it survives a crash, a restart or an empty quota, and you can close the app.

- **It ends:** one call to plan, up to 12 in all, one extra round of three steps.
- **It starts** once, on a schedule, on an event (calendar changed, file added, task done or missed) or from another app through a secret address.
- **It can't be led astray:** what a step found may fill in text, never an address, a recipient or a tool's other input.
- **It asks** where a chat would, and goes on after the yes. Pause, stop and "run now" are in Work.
- **It tells you** always, only when something is new, or not at all. Quiet hours and focus time count. Reminders you asked for ring regardless.
- **Skills** (`app/skills`, and your own in Settings) are instructions in the open SKILL.md format. A skill can narrow the tools of a run, never add one.

## Autonomy
| Level | How to get it |
|---|---|
| Read only | Set `prepare` and `act` tools to never |
| Suggest | The default for the plan's bigger changes: a proposal with a button |
| Prepare | The default for tools: drafts, files, opened pages |
| Do it after a yes | The default for `act` |
| Trusted | Set a tool to "On my own" |

## Where it stands
See the table in [HANDOFF.md](../HANDOFF.md#the-present-assistant): each acceptance test with what was really tried, and what only you can try.
