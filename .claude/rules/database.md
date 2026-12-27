---
paths:
  - "supabase/**"
---
# Database rules
- New change = new timestamped migration. Never edit one that has been applied to the hosted project.
- Every new user-owned table: `user_id`, RLS enabled, "own rows" policy, explicit grants to `authenticated`, nothing to `anon`.
- After any migration, run `supabase/tests/smoke.sql` on a LOCAL database and extend it for new invariants.
- Never run destructive commands against the hosted project.
