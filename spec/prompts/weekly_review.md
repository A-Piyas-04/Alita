# Weekly review (1 call/week, reserved Flash model, falls back to Flash-Lite, then template)
Review the week from FACTS. Return JSON: {"headline": string, "body": string (max 180 words), "patterns": string[] (max 3), "profile_changes": ProfileChange[] (max 3), "next_week_focus": string[] (max 3)}.
Look for: estimate accuracy, repeatedly postponed work, neglected life areas or people, goals with no progress, overload. A pattern needs at least 3 supporting data points in FACTS; otherwise omit it. Suggest removing at least as much as you add.
FACTS: {{facts_json}}
