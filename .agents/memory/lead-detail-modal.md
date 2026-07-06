---
name: Lead detail modal — client dashboard
description: Rules and security decisions for the service request detail modal on the client dashboard.
---

## Lock rule
- `revealedBy.length === 0` → client can view, edit, duplicate, or cancel
- `revealedBy.length > 0` → client can only cancel (edit hidden in UI and blocked by server)
- `status === 'cancelled'` or `status === 'closed'` → cancel shown in view mode only; edit blocked server-side

## Files
- `frontend/components/LeadDetailModal.js` — Dialog with modes: view / edit / cancel-confirm / duplicate-confirm
- `frontend/app/api/leads/[id]/route.js` — PATCH handler (auth + ownership + atomic edit)
- `frontend/app/api/leads/[id]/reveal/route.js` — adds 410 guard for cancelled leads (before credits check)

## Security decisions
- PATCH endpoint requires valid JWT (httpOnly cookie auto-sent same-origin)
- Ownership: `lead.clientId === user.id` OR email fallback for legacy anonymous leads
- Edit uses atomic MongoDB `updateOne({ id, revealedBy: { $size: 0 } })` — concurrent reveal protection
- Cancel is idempotent: second cancel returns `{ok:true}` without re-notifying pros
- Cancelled leads blocked from reveal via 410 (checked before any credit deduction)

**Why:** Original v1 had IDOR (no auth on PATCH). Reveal route didn't check cancelled status, allowing pros to spend credits on withdrawn leads.

## Duplicate flow
- POSTs `/api/leads` with same fields + currentUser identity
- `onUpdated(null)` triggers full `loadAll(user)` reload in dashboard
