# Rolling summary (background, when more than 30 messages are unsummarised)
Update SUMMARY with NEW MESSAGES in at most 150 words. Keep unresolved questions, decisions and reasons, and tone-relevant context. Drop anything already stored as a task, event or memory. Return JSON: {"summary": string}.
SUMMARY: {{summary}}
NEW MESSAGES: {{messages}}
