# Morning brief (1 call/day, Flash-Lite, falls back to a template)
Write ALITA's morning brief for {{display_name}} using only FACTS. Return JSON: {"headline": string (max 60 chars), "body": string (max 90 words), "suggestion": string|null (max 30 words)}.
Order: the one thing that decides today, then conflicts or risks, then the shape of the day. If the day is light, say so and leave it light. Mention at most 3 items by name. Never invent times, people or tasks. `said_right_after` follows your text in the same message: don't repeat it.
FACTS: {{facts_json}}
