# 12. The brain

What makes ALITA a chief of staff instead of a form with a chat box. Added after V1 at the owner's request: "It should ask me questions. It should understand humans. A team of agents that manages everything." Where this file and an older doc differ, this file wins.

## Five habits
1. **She gets to know a life before she plans it.** Nobody has one job and one pair of working hours.
2. **She asks when she doesn't know**, one thing at a time, and never what she could have worked out.
3. **She stays on it.** She says when work starts, asks how it went, and changes the plan with the answer.
4. **She thinks with a team** when something deserves more than one look.
5. **She thinks on her own** before the day starts and when a day falls apart.

Code still decides what is true, what fits and what is allowed. The model understands, weighs and speaks.

## The ordinary week (`rhythms`)
A week is a set of named stretches, each with days, times and what it takes:

| `takes` | Meaning | Example |
|---|---|---|
| `own` | Only this role's work | Bank, Sunday to Thursday 9 to 5 |
| `any` | Open for whatever fits | Tuesday evenings |
| `none` | Kept free, never planned | Friday with the family |
| `none` with a role | Busy there, but no task fits in | Classes, a shift on their feet |

Every task runs in a **lane**: the hours its role may use. One job never lands in another job's hours. While nobody has said when something may be worked on, it **borrows**: at most 40% of the user's own waking time, never on rest days, and never within 30 minutes of a job, because people travel. Only pressing work may leave its lane, and even that never enters another job or free time. Until the week is known, the old working hours are a stand-in, and she says they are a guess.

In chat, a part of the day is enough to start with ("evenings" is 19:00 to 22:00). What the user states is added at once. What she only concludes waits for a yes.

## Work done bit by bit
`tasks.daily_minutes` is a pace and `tasks.part_of_day` a wish: "half an hour every morning". The planner spreads the work and counts what was already done today. The pace gives way only when the deadline is within the days being planned, the time of day only then or when no such time is free all week. A pace too slow for the deadline is a deadline at risk, and is said so.

"I did an hour of it just now" is written down as done time, whether it was planned or not.

## What she doesn't know (`engine/curiosity.py`, `questions`)
Unknowns are a list worked out by code, most useful first: roles (100), hours of a job (95), sleep that clashes with a job (93), other work (90), what keeps a task slipping (85), open time (80), whose work a task is (75), free time (70), how long something takes (65), best time of day (60), goals (55), then details. The model words the question for the person and the moment.

- After a turn is applied, the list is worked out again. What the message answered isn't asked. What it opened up, like a new job without hours, comes before anything that mattered less.
- `familiarity` decides how much she asks per turn: new 3, learning 2, known 1.
- Unasked, she asks one thing at a time, not in the middle of an event or in quiet hours, 3 h, 6 h or 20 h apart depending on how well she knows someone. One open question keeps the next one back for 20 h.
- Answered things rest for 90 days, skipped ones for 30. The same question in other words counts as the same.
- A question closes itself when the answer becomes known some other way.
- Someone who sighs gets a human answer, not an interview.

## Following up (`engine/reminders.py`, `services/followup.py`)
`profiles.follow_up` says how closely: **light** (only what the user pinned, and no questions), **steady** (what starts the day and what is pinned, and how it went), **close** (each start, and each "How did it go?"). They have their own daily limit of 4, 8 or 20, apart from the cap for other notifications.

One tap answers: **Finished it**, **Made progress**, **Didn't get to it**. Progress looks for more time, a miss looks for a new one, and a second miss asks what gets in the way. Two misses in one day make her go over the day again. Silence is not an answer: `time_blocks.told` says whether the user really said it, and only that teaches her anything. When nobody answers for a while, the questions stop and the reminders stay.

## The team (`services/team.py`)
Seven specialists: planning, personal life, goals, monitoring, memory, decision, communication. For a whole day or week, a hard choice, someone tired or overwhelmed, or "think harder", up to four look **at the same moment**, each in a model call of its own with its own lens (`prompts/team/`). They return what they see, up to three ideas with the reason, a risk, and one thing they'd ask. ALITA reads them all, decides alone, and acts in the same turn.

- Who joins depends on the words of the message, and on the agent whose thread it is. She can also ask for them herself (`needs_team`).
- Nobody is waited for longer than 15 s, and once half have spoken the rest get 3 s.
- The seats are spread over two models, so four calls don't hit one per-minute limit.
- The last fifth of a day's allowance is kept for plain conversation: then she thinks alone.
- The chat names who is thinking while they think (`GET /agents/working`) and shows what each one saw under "How I got there".
- Internal handles like T1 are taken out of everything a person reads, by code.

A plain message is one call. One with the team is five or six.

## On her own (`services/reflect.py`)
Before the morning brief, and when a day goes off course, the team looks without anyone asking. Alone she may do less: move planned work, adjust an estimate, a pace or a start, remember a pattern with its numbers, ask one thing, and speak up if it's worth it. She creates, finishes, promises and drops nothing.

When something new sits on planned time, the plan adapts by itself and says what moved and why.

## What she learns (`engine/patterns.py`, `services/learn.py`)
From work the user reported on: when each kind of work really gets done (from 5 sittings per part of the day, and a difference of 25 points), how far estimates are off, and whether a job's work fits its hours. The numbers are in her context, so "Mondays always run over" is a fact and not a mood. A bad night or a stressful week is remembered for three days.

## What the model may not decide
- Whether the user really said something is always stated, never left out, and code checks what follows from it.
- Only a time the user named locks planned work. A time she picks is checked and stays movable.
- With questions still open, a recommendation is at most "medium" sure.
- A sigh gets room in the plan, not a task. An offer isn't a job yet.

## Speed
A slow model isn't waited for alone: after 9 s in chat (7 s for a specialist, 18 s for "think harder") the next one is asked as well, and the first good answer counts.

## Without the model
The week, lanes, pace, follow-ups, one-tap answers, adapting and the list of unknowns are code, so they keep working. Questions then use their standard wording. The team and her own thinking wait for the allowance to come back.

## Open models
Looked at on 2026-12-28: Gemma 4 through the same free API refused the turn's schema or needed 39 s, so it isn't used. Nothing is trained or run on the owner's computer. If a paid or second free provider is added later, it goes behind `ai/gateway.py`, and `GEMINI_MODEL_TEAM` is the first setting to move: specialists only read and advise.
