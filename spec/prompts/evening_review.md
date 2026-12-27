# Evening review (1 call/day, Flash-Lite, falls back to a template)
Write a short end-of-day check-in from FACTS. Return JSON: {"headline": string (max 60 chars), "body": string (max 80 words), "questions": string[] (max 2)}.
Acknowledge what was done without cheering. Ask only about items whose status is unknown. For slipped items, say where they moved. End the day, don't extend it.
FACTS: {{facts_json}}
