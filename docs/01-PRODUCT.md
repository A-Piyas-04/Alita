# 1. Product

Source: `reference/ALITA_Product_Vision_and_Concept_Brief.pdf`. Where this file and the PDF differ, this file wins (it adds decisions the PDF leaves open). One correction to the owner's material: the name stands for Autonomous Layer of Intelligent **Thinking** Agents.

## What ALITA is
An AI that knows what is happening in your life, remembers your commitments, anticipates problems and helps you decide what to do next. A lifelong chief of staff, not a chatbot, a task manager or a multi-agent messenger. **You talk to ALITA; she coordinates the agents.**

**Test for every feature:** does it reduce what the user has to hold in their head? If it adds a form, a setting or a nag, redesign it.

Principles: personal, proactive, adaptive, agentic, context-aware, voice-first, persistent, cross-platform.

**User:** one person (the owner) with an overlapping life: study, internship, clients, research, side projects, friends, family. Time zone Asia/Dhaka, Friday to Saturday weekend, speaks English and Bangla. The schema supports more users; access is limited by an allowlist.

## V1 features and acceptance criteria
"P0" must work before V1 is called done. "P1" ships in V1 but may degrade when an optional key is missing.

| ID | Feature | Done when |
|---|---|---|
| F1 | **Voice and text chat** P0 | Tap mic, speak naturally, see a live transcript, edit it, send. ALITA replies in text. Works in English; Bangla selectable |
| F2 | **Extraction** P0 | The brief's example (meeting at 11, backend work, call friend, CV before Thursday) in one message yields 1 event and 3 tasks with correct dates, a plan and any conflict |
| F3 | **Smart tasks** P0 | A task carries urgency, importance, consequence, effort, dependencies, flexibility. Priority is explained in one sentence, never as a bare score |
| F4 | **Rescheduling** P0 | A missed deadline produces a recovery slot that fits real free time, separates work time from the promise, and prepares a message for approval |
| F5 | **Commitments** P0 | Promises to people are tracked apart from tasks. A promised date never changes unless the user says the other side agreed |
| F6 | **Memory** P0 | The brief's 8 memory types, saved from conversation, used in later answers. Memory Center: search, filter, edit, delete, mark private, see the source message |
| F7 | **Dynamic Life Profile** P0 | Roles, areas, goals, projects, people, habits. Changes are proposed with evidence and applied only after confirmation. Ended chapters are archived, not deleted |
| F8 | **Proactive engine** P0 | Works with the app closed: morning brief, evening review, weekly review, deadline alerts, follow-ups, conflict and overload warnings |
| F9 | **Calm notifications** P0 | Quiet hours, daily cap (default 5), batching, per-type switches, snooze, "pause for today" |
| F10 | **Agents** P0 | Nine agents plus ALITA, each with real activity history, on/off switch and extra instructions. A direct thread with any agent |
| F11 | **Approvals** P0 | Pending actions in one inbox: see exactly what will happen, approve, edit, reject |
| F12 | **Activity history** P0 | What changed, who did it, why. Undo where possible |
| F13 | **Planner** P0 | Day, week and list views of events, planned work and tasks. Drag to move on web |
| F14 | **Life Hub** P0 | Areas, goals, projects, people, habits and decisions in one place |
| F15 | **Decision support** P0 | A dilemma yields 2 to 4 options with trade-offs, a recommendation with honest confidence, and is remembered |
| F16 | **Read-aloud** P0 | Optional device text-to-speech. Prefers a female voice when the device has one; the user can choose any |
| F17 | **Same everywhere** P0 | A change on the phone appears on the web within 3 seconds, and the reverse |
| F18 | **Calendar** P1 | Google Calendar two-way if OAuth keys exist; otherwise read-only by private ICS link |
| F19 | **Research** P1 | Background look-ups with sources. Quality depends on the optional search key |
| F21 | **The ordinary week** P0 | Several jobs, studies and free times, each with its own days and hours, told in chat or set by hand. Work stays in the hours of the job it is for |
| F22 | **Curiosity** P0 | ALITA asks what she needs to know, one thing at a time, and stops once she knows. Every question can be skipped |
| F23 | **Following up** P0 | She says when planned work starts, asks how it went, and changes the plan with a one-tap answer. The user chooses how closely |
| F24 | **A team that thinks at once** P0 | For a whole day or week, a hard choice or an overwhelmed person, several specialists look at the same time. The chat shows who is thinking and what each saw |
| F20 | **Out-of-quota mode** P0 | With Gemini unavailable: planner, reminders and briefs still work; chat messages are saved and answered later, and the UI says so |

## Sections
| Section | Purpose | Mobile | Web |
|---|---|---|---|
| Today | Brief, next items, one suggestion, things needing attention | Tab | Sidebar |
| Chat | Voice and text with ALITA | The Orbit in the middle of the dock | Sidebar, plus a side panel on every page |
| Planner | Calendar, tasks, deadlines | Tab | Sidebar |
| Agents | What agents are doing, settings, direct threads | In More | Sidebar |
| Life Hub | The ordinary week, areas, goals, projects, people, habits, decisions | Tab | Sidebar |
| Memory | Everything ALITA knows | In More | Sidebar |
| Activity | Actions, notifications, approvals | In More, plus a bell on Today | Sidebar |

## Three signature moments
Build and polish these first; they are the product.
1. **The voice dump.** Ramble for 30 seconds and watch it become an organised day, with cards showing exactly what was created. Each card can be edited or undone in place.
2. **The recovery.** "I couldn't finish it." ALITA finds the realistic slot, points out the promise at risk, and has the message ready.
3. **The nudge that's right.** A morning notification that names the one thing deciding today, using facts the user forgot they mentioned.

## Onboarding (under 60 seconds)
Name (prefill from sign-up) · time zone (detected) · sleep · privacy notice with acknowledgement · then straight into chat, where ALITA speaks first: "What fills your days? Tell me about every job, study or side work you have." No working hours on a form, because one pair of hours is nobody's life. Everything else is asked or learned. Notification and microphone permission are asked for at first use, with a reason, never on launch.

## Not in V1
Natural AI voice, real-time two-way voice, wake word, sending email or messages, custom agent creation, several AI providers, location, local models, iOS store release, payments, sharing between users. Leave clean seams (`ai/gateway.py`, `tools/`, `delivery/`) and build nothing for them.

## Traceability to the brief
§1 principles: all · §2 how it works: F1, F10 · §3 life profile: F7, F14 · §4 agents: F10 · §5 tasks: F3 to F5 · §6 memory: F6 · §7 proactive: F8, F9 · §8 everyday life: F14 and protected areas · §9 voice: F1, F2, F16 · §10 UX: F13, F17 and doc 07 · §11 autonomy: F11, F12 and doc 05 · §12 MVP: all · §13 technology: doc 02 · §15 levels: V1 delivers level 1 and the core of level 2.
