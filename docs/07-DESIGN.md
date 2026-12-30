# 7. Design

## Direction
The logo sets the language: brushed steel, deep black, one point of cyan light held inside a letterform, and an orbit around it. **Cyan is ALITA's attention.** It marks where she is acting or needs you, and nothing else. If a screen has more than three cyan things, some of them are wrong.

One calm assistant, not a dashboard. Typography and spacing do the organising. Avoid: cards inside cards, gradient text, glows on ordinary elements, icon-in-a-coloured-square rows, walls of statistics, purple.

Tokens: `spec/design/tokens.json` (contrast-checked at 4.5:1 or better). Dark is the default; light and "Auto" (follow the system) are supported. Montserrat (self-hosted) for the display line and screen titles only; Inter for the rest; Noto Sans Bengali as the Bangla fallback. Tabular figures for every time and count.

## Depth: a machined instrument
Everything is one piece of metalwork under one lamp, upper left. There are **four heights and no others**, on both clients (`globals.css` on web, `useDepth()` on the phone):

| Height | Means | Used for |
|---|---|---|
| Well | Cut into the table | Fields, the composer, tab grooves, the day |
| Plate | Lies on the table | Lists, cards, your own messages |
| Key | Can be pressed: it has a side you can see, and pressing takes the side away | Buttons, tiles, the chosen tab |
| Float | On its way, above everything | Dialogs and sheets, menus, notes, the dock |

The table itself is brushed metal (one small tile of texture, `brushed.webp`) with a soft light from the lamp. The chat has orbits engraved in it. Texture never sits behind small text at more than a whisper: readability wins.

In the planner, events are solid blocks, planned work is an open frame, and protected time is hatched.

## Signature element: the Orbit
The logo's cyan point in its rings, as a thing you could pick up: a small gyroscope of steel. One drawing, `spec/design/orbit.glsl`, runs on both clients (WebGL on web, Skia on the phone), so it is the same object everywhere. The large one rests in a dial of turned metal and leans towards the pointer, or the way the phone is held.

| State | Look |
|---|---|
| Idle | Settles into the logo's pose and stops |
| Listening | Rings turn, the light grows with the voice |
| Thinking | A light runs round the ring |
| Speaking | The light pulses gently |
| Offline or out of quota | The light turns steel grey, with a short label |

It moves when something happens, not all day. With reduced motion it stands still. Devices that can't draw it get a flat drawing of the same thing. It sits in the middle of the phone's dock, large on Today, and in every composer. Nothing else in the app animates decoratively.

## Motion
One idea: **things come from somewhere and go back there.** Every change has a move of its own, so you feel what kind of change it was. All of them are short (0.1 to 0.4 s, the theme 0.6 s) and stop with `prefers-reduced-motion`.

| Change | Web | Phone |
|---|---|---|
| Section to section | Neighbours turn like faces of one block, in the direction of the menu | The same, in the direction of the dock |
| One level deeper, and Back | Comes up from below the surface; Back sinks into it again | Slides in from the right; Back returns it |
| Tab inside a page | Slides under its own tabs, the key slides along | The same |
| Dialog | Grows out of the button that asked for it and returns there | A sheet rises, the app behind sinks back; drag it down to close |
| Menu | Hinged to its button | A sheet |
| Chat panel (web) | Swings in from the right like a door | |
| Note | Tips up out of the lower edge | Comes up from the dock |
| Fold | The lid swings while the room grows | The same |
| Your message | Lifts off from the composer | Comes from your side |
| Her cards | Dealt one after another | The same |
| Row finished or removed | Falls away, the rest close up | The same |
| Light and dark | A circle of the new theme grows from the switch | The same |

## Navigation
Everything is at most two presses away, and no view asks for more than one main decision.

- **Phone:** a dock with Today, Planner, the Orbit (chat) in the middle, Life and More. More holds four tiles (Agents, Activity, Memory, Settings) and the lamp that switches light and dark. The dock makes room for the keyboard.
- **Web, 1024 px and wider:** sidebar, content, and a chat panel that opens with `Ctrl/Cmd K` or its button and is closed at first. Below that width it uses the phone's layout.
- **On web, sub-tabs are in the address** (`?tab=`), so a link and a reload open the right one.

**What is shown at once:** at most two things that need you, five next items, one suggestion. The rest is behind one clearly named press ("Show 3 more", "Whole day"). Rare actions live in a ⋯ menu or at the end of a form, never beside the main one.

## Brand assets
| Use | File in `brand/` |
|---|---|
| Header and sidebar, dark / light | `svg/alita-horizontal-on-dark.svg` / `-on-light.svg` |
| Small header, avatar | `svg/alita-mark-on-dark.svg` / `-on-light.svg` |
| Sign-in screen | `png/alita-full-original-art-transparent.png` (dark), `svg/alita-full-on-light.svg` (light) |
| Expo `icon` | `app-icons/icon-1024.png` |
| Expo `android.adaptiveIcon` | `android-adaptive-foreground-1024.png`, background colour `#000000`, `android-monochrome-1024.png` |
| Expo splash | `app-icons/splash-icon-1024.png` on `#000000` |
| Expo notification icon | `app-icons/notification-icon-96.png`, colour `#14F4FE` |
| Web favicon | `favicon/favicon.svg`, `favicon.ico`, `app-icons/apple-touch-icon-180.png` |
| PWA manifest | `app-icons/pwa-192.png`, `pwa-512.png`, `pwa-maskable-512.png` |
| Link preview | `social/og-image-1200x630.png` |

Under 40 px wide use the mark without the ring's glow, or the favicon. Never stretch, recolour or redraw the logo, or put the metal version on a light background. `brand/source/` holds the owner's upload with the **old wrong tagline**: never ship it.

## Screens

**Today.** One plate holds the day: date, greeting, the brief's headline in display type, **Plan my day** and Listen, the bell, and the large Orbit in its dial ("Tap to talk").
```
+-------------------------------------+
| Tuesday, 29 December         (bell) |
| Good morning, {name}.               |
| The demo at 10 decides today.       |  <- brief headline, display type
| Your client feature is a day late...|
| [Plan my day]  [Listen]             |
|              ( ORBIT )              |
|             Tap to talk             |
+-------------------------------------+
Needs you                                 <- only when something does, two at most
  Message to Rafi about the delay  Review
  Show 3 more
Next                            Whole day
  10:00  Project demo          fixed
  14:00  Backend integration   2h
ALITA suggests
  Move your side project to Thursday.   [Move it] ...

 Today   Planner   (ORBIT)   Life   More
```
Before 04:00 it still belongs to yesterday. Evening: the brief becomes the review. Empty: "Nothing planned. Tell me what's on your plate." Work that is over asks "How did it go?" at the top, and one open question stands under "I'd like to know".

**Chat.** Conversation with result cards under ALITA's message, on the engraved table. While listening, a sheet shows the live transcript in large type. On stop, the text lands in the composer to edit; a setting enables "send straight away". While she works, a thinking row stands where the answer will be, with a moving Orbit and the seconds so far. When the team was asked, a chip for each specialist gets its tick as they finish, and "How I got there" under the answer opens what each one saw. A question is a card with answers to tap and Skip, and typing works too. "Think harder" is a labelled button under the box that says it is slower. Cards: one line of what, one line of detail, at most two actions (a question or "How did it go?" shows all its answers), Undo. Long-press a message: copy, read aloud, "remember this".

**Planner.** Tabs: Calendar, Tasks, Promises. One **Plan for me** button asks which days. Phone: day timeline with a week strip. Web: week grid with a task rail on the left; drag tasks onto the grid; drag blocks to move them. Capacity shows as "3 h free of 5 h", not a gauge. A replan is shown as a before/after list with **Apply**.

**Life.** Tabs: Now, Week, Decisions, Chapters. Week draws seven bars: a job is solid, open time a frame, free time hatched, sleep a shade, with the same times as a list below. Now starts with habits, because they are touched daily. Areas are folds that say what is inside ("2 goals, 3 people"); the first is open. Areas with nothing in them are small buttons at the end. Proposed changes come first, with their evidence. "Chapters" shows archived roles on a timeline.

**Agents.** Nine rows: name, what it did last, when, switch. Detail: history, extra instructions, "Talk to Planning". No avatars, no fake "thinking" states: show only real runs.

**Memory.** Search first. Grouped by type, each written as a sentence with source and date. Edit, mark private, delete. A header line explains what is sent to the AI and what isn't.

**Activity.** Tabs: Needs you, Everything, Notifications. Each entry: who, what, why, Undo. An approval shows the full message or the exact before and after.

**Settings.** Light, Dark or Auto first. Then a list of subjects, each saying where it stands ("Reads aloud, English"), and one opens at a time: Profile and time · Voice (language, read-aloud, voice picker with preview) · Notifications (how closely to follow up, show them on this device) · Autonomy · Connections (accounts, tools, devices) · Skills · Calendar · AI status (requests used today, reset time) · Privacy (export, sign out, delete).

**Live conversation.** One surface over whatever is open: the moving Orbit, one line that says what is going on ("Listening", "Thinking", "Speaking"), the words as they are heard, and three clear buttons: mute, show her something, end. It can be made small, so the screen behind stays usable. A switch that lets her see the screen or the camera stays visible for as long as it is on.

**Work.** What she does while you don't look. Runs that need you come first, then what is going on with its current step, then what is planned, then what is done. Open one for its steps, what each found with its sources, the files, what it used of the AI, and Pause, Stop or Run now.

**Files.** Everything given to her or made by her, searchable, with where it came from. An upload shows how far it is and can be tried again.

**Connections** (in Settings). Each connection with its state in words, then its tools, each with "On my own", "Ask me" or "Never". Devices say when they were last seen, what they can do, and have one switch that takes it all away.

**The floating Orbit** (desktop). 368 by 260 at most in talk, a small round when quiet, always on top, dragged by its edge. It holds the conversation and nothing else; everything larger opens in the main window.

## Voice
**Input, mobile:** `expo-speech-recognition` with interim results. Continuous mode needs Android 13+; on older versions, restart on end until the user taps stop. After 3 s of silence offer to finish; don't cut people off. Languages: English (US, India, UK) and Bangla (`bn-BD`), checked against `getSupportedLocales()`. Pass names from People and Projects as contextual strings where supported.
**Input, web:** Web Speech API where present (Chrome, Edge, Safari). Otherwise record up to 60 s and use `/voice/transcribe`. Chrome processes speech on Google's servers: say so in the privacy text.
**Output:** `expo-speech` / `speechSynthesis`, off by default. Voices carry no gender field, so choose the best match for the language from a small list of known female voice names, else the default, and let the user pick with a preview. Read `reply` only, never cards. Stop when the user taps, types or starts talking. Pronounce the name "Aleeta".

## Words
ALITA says "I". Buttons are verbs. Good: "I moved your report to 7 PM." "Couldn't reach the server. Your message is saved." Bad: "Task successfully updated!" "Oops!" "An error occurred."
