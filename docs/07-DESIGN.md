# 7. Design

## Direction
The logo sets the language: brushed steel, deep black, one point of cyan light held inside a letterform, and an orbit around it. **Cyan is ALITA's attention.** It marks where she is acting or needs you, and nothing else. If a screen has more than three cyan things, some of them are wrong.

One calm assistant, not a dashboard. Typography and spacing do the organising. Avoid: cards inside cards, gradient text, glows on ordinary elements, icon-in-a-coloured-square rows, walls of statistics, purple.

Tokens: `spec/design/tokens.json` (contrast-checked at 4.5:1 or better). Dark is the default; light and "follow system" are supported. Montserrat (self-hosted) for the display line and screen titles only; Inter for the rest; Noto Sans Bengali as the Bangla fallback. Tabular figures for every time and count.

## Signature element: the Orbit
The mic button is the logo's cyan point with its tilted ring.
| State | Look |
|---|---|
| Idle | Still point, thin steel ring |
| Listening | Ring brightens, point follows voice level |
| Thinking | A highlight travels round the ring (2.4 s) |
| Speaking | Point pulses gently |
| Offline or out of quota | Point turns steel grey, with a short label |

One SVG component per platform (react-native-svg + Reanimated; CSS on web). With reduced motion: change opacity instead of moving. It sits centred above the tab bar on mobile, and in the chat composer on web. Nothing else in the app animates decoratively.

## Brand assets
| Use | File in `brand/` |
|---|---|
| Header and sidebar, dark / light | `svg/alita-horizontal-on-dark.svg` / `-on-light.svg` |
| Small header, avatar | `svg/alita-mark-on-dark.svg` / `-on-light.svg` |
| Sign-in screen | `png/alita-full-original-art-black.png` (dark), `svg/alita-full-on-light.svg` (light) |
| Expo `icon` | `app-icons/icon-1024.png` |
| Expo `android.adaptiveIcon` | `android-adaptive-foreground-1024.png`, background colour `#000000`, `android-monochrome-1024.png` |
| Expo splash | `app-icons/splash-icon-1024.png` on `#000000` |
| Expo notification icon | `app-icons/notification-icon-96.png`, colour `#14F4FE` |
| Web favicon | `favicon/favicon.svg`, `favicon.ico`, `app-icons/apple-touch-icon-180.png` |
| PWA manifest | `app-icons/pwa-192.png`, `pwa-512.png`, `pwa-maskable-512.png` |
| Link preview | `social/og-image-1200x630.png` |

Under 40 px wide use the mark without the ring's glow, or the favicon. Never stretch, recolour or redraw the logo, or put the metal version on a light background. `brand/source/` holds the owner's upload with the **old wrong tagline**: never ship it.

## Screens

**Today (mobile)**
```
[mark]                         (bell 2)
Tuesday, 29 December
Good morning, {name}.
The demo at 10 decides today.        <- brief headline, display type
Your client feature is a day late. I found a slot at 7 PM. ...
  [Listen]  [Plan my day]

NEEDS YOU                            <- only when something does
  Message to Rafi about the delay    Review >
NEXT
  10:00  Project demo          fixed
  14:00  Backend integration   2h
  20:00  Call friends
ALITA SUGGESTS
  Move your side project to Thursday.   [Move it] [Not now]

              ( ORBIT )
 Today   Chat   Planner   Agents   Profile
```
Before 04:00 it still belongs to yesterday. Evening: the brief becomes the review. Empty: "Nothing planned. Tell me what's on your plate."

**Chat.** Conversation with result cards under ALITA's message. While listening, a sheet shows the live transcript in large type. On stop, the text lands in the composer to edit; a setting enables "send straight away". Cards: one line of what, one line of detail, at most two actions, Undo. Long-press a message: copy, read aloud, "remember this".

**Planner.** Mobile: day timeline with a week strip, and a task list. Web: week grid with a task rail on the left; drag tasks onto the grid; drag blocks to move them. Events are solid, planned work is outlined, protected time is softly hatched. Capacity shows as "3 h free of 5 h", not a gauge. A replan is shown as a before/after list with **Apply**.

**Agents.** Nine rows: name, what it did last, when, switch. Detail: history, extra instructions, "Talk to Planning". No avatars, no fake "thinking" states: show only real runs.

**Life Hub.** Areas as sections, each with its responsibilities, goals, projects and people. Proposed changes at the top with their evidence. "Chapters" shows archived roles on a timeline.

**Memory.** Search first. Grouped by type, each written as a sentence with source and date. Edit, mark private, delete. A header line explains what is sent to the AI and what isn't.

**Activity.** Tabs: Needs you, Everything, Notifications. Each entry: who, what, why, Undo. An approval shows the full message or the exact before and after.

**Settings.** Profile and time · Voice (language, read-aloud, voice picker with preview) · Notifications · Autonomy · Calendar · AI status (requests used today, reset time) · Privacy (export, delete) · Theme.

**Web** at 1024 px and wider: sidebar, content, collapsible chat panel. `Ctrl/Cmd K` talks to ALITA from anywhere. Below that width it uses the mobile layout.

## Voice
**Input, mobile:** `expo-speech-recognition` with interim results. Continuous mode needs Android 13+; on older versions, restart on end until the user taps stop. After 3 s of silence offer to finish; don't cut people off. Languages: English (US, India, UK) and Bangla (`bn-BD`), checked against `getSupportedLocales()`. Pass names from People and Projects as contextual strings where supported.
**Input, web:** Web Speech API where present (Chrome, Edge, Safari). Otherwise record up to 60 s and use `/voice/transcribe`. Chrome processes speech on Google's servers: say so in the privacy text.
**Output:** `expo-speech` / `speechSynthesis`, off by default. Voices carry no gender field, so choose the best match for the language from a small list of known female voice names, else the default, and let the user pick with a preview. Read `reply` only, never cards. Stop when the user taps, types or starts talking. Pronounce the name "Aleeta".

## Words
ALITA says "I". Buttons are verbs. Good: "I moved your report to 7 PM." "Couldn't reach the server. Your message is saved." Bad: "Task successfully updated!" "Oops!" "An error occurred."
