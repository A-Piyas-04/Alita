---
paths:
  - "apps/**"
  - "packages/**"
---
# Client rules
- Colours, spacing, type and radii come from `packages/tokens`. No raw hex values in components.
- Server state lives in TanStack Query. Realtime events only invalidate queries. No other state library unless one is truly needed.
- All calls go through `packages/api-client` (generated). Never hand-write request types.
- Every screen has loading, empty, error, offline and out-of-AI-quota states. Empty states say what to do next.
- Times are shown in the profile's timezone, using the user's locale.
- Touch targets at least 48px, visible focus rings, labels on every icon button, `prefers-reduced-motion` respected.
- UI copy: plain and short, sentence case. Buttons say what happens ("Move to Thursday"), not "OK" or "Submit".
