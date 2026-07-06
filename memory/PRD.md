# Punchlistings — PRD & Architecture Documentation

## Overview
Punchlistings is a nationwide home services marketplace connecting homeowners with vetted local service professionals.

**App URL**: https://runtime-inspector-2.preview.emergentagent.com

---

## Architecture

### Tech Stack
- **Frontend**: Next.js 14.2.3 (App Router) — SSR + API routes
- **Backend**: FastAPI (Python) — Proxy + LLM + Stripe payments  
- **Database**: MongoDB (local) — DB: `punchlistings`
- **Styling**: Tailwind CSS + shadcn/ui components

### Service Architecture
```
Client → Nginx → FastAPI (port 8001) → Proxy → Next.js (port 3000)
                                      → Direct: /api/classify-job (OpenAI GPT-4o-mini)
                                      → Direct: /api/credits/* (Stripe)
                                      → Direct: /api/webhook/stripe
```

---

## Collections

### Existing
users, pro_profiles, leads, credits_transactions, invoices, quotes, estimate_templates,
services, categories, skills, pro_skills, settings, reviews, appointments,
schedule_slots, chat_rooms, chat_messages, forum_posts, forum_comments,
notifications, disputes, coupons, payment_transactions

### Added (session 2)
- **pro_notes** — {id, proId, title, content, createdAt, updatedAt}
- **pro_projects** — {id, proId, title, description, budget, actualPrice, date, address, images[8], createdAt, updatedAt}
- Boost embedded in **pro_profiles.boostOrder** + pro_profiles.boostedUntil
- Spotlight in **settings.spotlight[]** (per-category weekly)

---

## Features Implemented

### Session 1 (Initial Migration — 2026-05-24)
- Migrated from React CRA to Next.js 14.2.3
- Set up FastAPI proxy + Stripe + OpenAI classify-job
- Stripe test keys configured
- Fixed CTA button text colors (white-on-white bug)

### Session 2 (Full Feature Build — 2026-05-24)

#### Bug Fixes
- **Wallet "profile not loaded"** — Fixed `pros/[id]/route.js` to use `$or: [{id}, {userId}]` lookup
- **DocEditDialog create mode** — Added `createMode` + `proId` props; switches from PATCH to POST
- **Boost API graceful error** — Added try/catch around `req.json()` for empty body

#### New Pages
- `/pro/activity` — Activity feed derived from credits_transactions + invoices + quotes (no extra collection)
- `/pro/notes` — Notes CRUD (create, edit, delete, search)
- `/pro/projects` — Project portfolio with photos, before/after tags, budget tracking
- `/pro/score` — Home Pro Score detail page with 4 pillars + improvement tips
- `/pro/leads-filter` — Service category checkboxes for leads filter + auto-match; persists to autoMatch.skills

#### New API Routes (all in /app/frontend/app/api/pro/)
- `GET /api/pro/activity?proId=` — Derive event stream from existing collections
- `GET/POST /api/pro/notes?proId=` — Notes list + create
- `PUT/DELETE /api/pro/notes/[id]` — Note edit/delete
- `GET/POST /api/pro/boost?proId=` — Boost status + activate (10 credits, 7 days, one at a time)
- `GET/POST /api/pro/projects?proId=` — Projects list + create
- `PUT/DELETE /api/pro/projects/[id]` — Project edit/delete
- `GET/POST /api/pro/spotlight` — Weekly pro spotlight per category (stored in settings)

#### Dashboard Enhancements
- Score chip now clickable → `/pro/score`
- Boost chip with status and Activate button
- Quick-links row: Activity, Notes (count badge), Projects, Score detail, Leads filter
- boostData state loaded on mount

#### Component Upgrades
- `AnalyticsParts.KpiCard` — Added `href`/`onClick` props; all 5 KPI cards now link to relevant pages
- `DocEditDialog` — Added `createMode` prop for POST-based creation
- `InvoicesTab` — "New invoice" button using DocEditDialog createMode
- `QuotesTab` — "New estimate" button using DocEditDialog createMode
- `ProMapTab` — Full redesign with Jobs/Leads view toggle, Get Directions for revealed leads, Reveal confirmation dialog, service filter input, leads listed below map

#### Homepage / Rankings
- Spotlight badge on pro cards (Sparkles icon + service name)
- Boosted pros sort first in `/api/pros` listing (then by HPS)
- Spotlight loaded on homepage from `/api/pro/spotlight`

---

## DB Indexes Added
- `pro_notes`: {proId: 1, updatedAt: -1}
- `pro_projects`: {proId: 1, createdAt: -1}
- `credits_transactions`: {proId: 1, createdAt: -1}
- `invoices`: {proId: 1, createdAt: -1}
- `quotes`: {proId: 1, createdAt: -1}

---

## Test Credentials
- **Admin**: admin@punchlistings.com / admin123
- **Pro**: pro1@example.com / pro123 (currently: 3 credits, boost active until 2026-05-31)
- **Client**: client@example.com / client123

---

## Environment Variables

### Backend
```
MONGO_URL=mongodb://localhost:27017
DB_NAME=punchlistings
JWT_SECRET=pl-jwt-secret-2026-punchlistings-prod
CORS_ORIGINS=*
EMERGENT_LLM_KEY=<set>
STRIPE_API_KEY=<set>
```

### Frontend
```
REACT_APP_BACKEND_URL / NEXT_PUBLIC_BACKEND_URL=https://runtime-inspector-2.preview.emergentagent.com
MONGO_URL=mongodb://localhost:27017
DB_NAME=punchlistings
JWT_SECRET=<set>
NEXT_PUBLIC_STRIPE_PK=<set>
STRIPE_SECRET_KEY=<set>
```

---

## Mocked Services
- **Email** (`lib/email.js`): Logs to DB but does not actually send
- **SMS** (`lib/sms.js`): Logs to DB but does not actually send

---

## Session 4 (Resend + Twilio + CashApp Pay + Templates + Admin Dispute Flow — 2026-05-24)

- **Resend email (real provider)** — `/app/frontend/lib/email.js` rewritten to use `resend` Node SDK with mock fallback when `RESEND_API_KEY` is unset. All sends logged to `email_logs` with `provider` field. Sandbox notes: domain must be verified to send to addresses other than account owner.
- **Twilio SMS (real provider, FROM number pending)** — `/app/frontend/lib/sms.js` rewritten to use `twilio` Node SDK with mock fallback when `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/`TWILIO_FROM_NUMBER` are unset. Currently mocked because `TWILIO_FROM_NUMBER` is empty.
- **CashApp Pay via Stripe** — `backend/server.py` now sets `payment_methods=['card', 'cashapp']` on `CheckoutSessionRequest` when `STRIPE_ENABLE_CASHAPP=1`. Verified live: Stripe session returns `payment_method_types=['card','cashapp']`.
- **Invoice/Estimate Templates** — new collection `pro_doc_templates {id, proId, name, kind, lineItems[], markup, tax, notes, terms}`. CRUD API at `/api/pro/templates` (GET/POST) + `/api/pro/templates/[id]` (PUT/DELETE). New page `/pro/templates` with create/edit/delete + live total preview. `DocEditDialog` now shows a template dropdown in createMode that pre-fills line items + markup + tax + notes/terms.
- **Admin Dispute Flow (enhanced)** — `/api/disputes/[id]` PATCH now accepts `adminNote`, `evidenceUrl`, and `adminId`. Appends typed events (`status_change` / `note` / `evidence`) to `disputes.timeline[]`. `notifyParties()` writes in-app notifications + emails both client + pro user on every change. Admin `ModerationTab` adds a Details button per dispute that opens a full detail dialog (timeline view, add-note, attach-evidence, in-review/resolve/close actions).
- New deps: `resend`, `twilio` (npm). New env (frontend): `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`. New env (backend): `STRIPE_ENABLE_CASHAPP=1`.
- Backend pytest at `/app/backend/tests/test_iteration3.py` covers templates CRUD, disputes timeline, cashapp method types, email/sms provider fields.

## Session 6 — Real-Time Job Flow + Email Notifications (2026-05-25)

### New: AI Job Request Wizard `/jobs/new`
- **4-step page**: Describe → AI Review (GPT-4o-mini classify) → Contact info → Done + matched pros
- Service auto-selection with race-condition fix (useEffect retry + force-load fallback)
- Example prompts, Ctrl+Enter shortcut, budget/timing/details editable pre-submit
- Shows top 3 matched pros with rating, distance, View button on Done screen

### New: Email notifications on lead creation (POST /api/leads)
- Auto-matched pro gets: "You've been auto-matched to a lead!" email
- Pool pros get: "New lead in your area" email  
- Client gets: "Your request has been submitted" confirmation
- Non-fatal: flow continues on Resend domain restriction errors (needs verified domain)

### New: Pro Dashboard SSE Live Feed
- `GET /api/leads/stream?proId=<id>` subscribed on dashboard load
- Green pulsing dot = live connection active; Red pulsing dot = new unviewed lead
- Toast with "View" action; auto-refreshes leads list

### Homepage
- "Request a quote" + "Post a full job request" CTAs now link to `/jobs/new` directly
- Stripe webhook instructions added to `.env` comments

## Backlog / P1
- ~~P0: Stripe webhook signature verification~~ ✅ Done (Session 3)
- ~~P1: Pro Spotlight cron job scheduling~~ ✅ Done (Session 3)
- ~~P2: Real email SMTP (Resend)~~ ✅ Done (Session 4) — *needs verified domain for non-owner emails*
- ~~P2: Real SMS via Twilio~~ ✅ Done (Session 4) — *waiting on `TWILIO_FROM_NUMBER` env var*
- ~~P2: CashApp Pay support via Stripe~~ ✅ Done (Session 4)
- ~~P3: Admin dispute resolution flow~~ ✅ Done (Session 4)
- ~~P2: Real-time job flow + email notifs~~ ✅ Done (Session 6)
- P1: Push notification VAPID key + service worker (currently mocked)
- P1: Resend domain verification (to send to non-owner emails)
- P2: `TWILIO_FROM_NUMBER` env var for live SMS
- P2: `STRIPE_WEBHOOK_SECRET` → dashboard.stripe.com/test/webhooks → /api/webhook/stripe

---

- **Public project share page** — new route `/project/[id]` with image carousel (prev/next/thumbnails), masked address (city/state/zip only — no street), pro card with rating, and a Share popover. Backed by new `GET /api/pro/projects/[id]/public`.
- **Reusable ShareButtons component** (`/components/ShareButtons.js`) — Popover with Facebook, X/Twitter, Pinterest, SMS, Copy link, and native Web Share API. Used on `/project/[id]` and on every row in `/pro/projects`.
- **Pro Projects Preview + Share** — each project card on `/pro/projects` now has a Preview button (opens `/project/<id>` in a new tab) and a Share button (popover with all socials).
- **Pro Referral redeem box** — `ReferralCard` now shows an "I have a code, redeem for N credits" input (only when `hasRedeemed` is false). Calls `POST /api/credits/referral` and refreshes localStorage credits. Self-referral & double-redeem blocked server-side.
- **Admin-tunable referral bonuses** — `referrerBonus` and `refereeBonus` are now read from `settings` collection on every referral GET/POST (fallback defaults 10/20). New admin Branding fields `data-testid="admin-referrer-bonus"` and `data-testid="admin-referee-bonus"`.
- Backend pytest at `/app/backend/tests/test_iteration4_referral_share.py` covers settings PUT, redeem flow with fresh pro, self-ref + double-ref errors, public-route street masking. 100% backend (8/8) + 100% frontend (4/4) per iteration_4.json.

## Backlog / P1
- ~~P0: Stripe webhook signature verification~~ ✅ Done (Session 3)
- ~~P1: Pro Spotlight cron job scheduling~~ ✅ Done (Session 3)
- ~~P2: Real email SMTP (Resend)~~ ✅ Done (Session 4) — *needs verified domain to send beyond owner email*
- ~~P2: Real SMS via Twilio~~ ✅ Done (Session 4) — *waiting on `TWILIO_FROM_NUMBER` env var*
- ~~P2: CashApp Pay support via Stripe~~ ✅ Done (Session 4)
- ~~P3: Admin dispute resolution flow~~ ✅ Done (Session 4)
- P1: Push notification VAPID key + service worker (currently mocked in push-server.js)
- P1: Public project map (show city/state/zip only, no street)
- P3: Advanced leads filter with date range, budget range

---

## Session 3 (Stripe E2E hardening + Spotlight cron — 2026-05-24)
- `backend/server.py` webhook now passes `webhook_secret` → real HMAC signature verification (returns 400 on bad sig). Falls back to unsigned parse with a WARNING log if `STRIPE_WEBHOOK_SECRET` is unset (dev mode).
- Idempotent credit grants: atomic `payment_transactions.update_one({paymentStatus:{$ne:"paid"}})` + new unique partial index `credits_transactions.stripeSessionId` (created at startup). Belt-and-suspenders against double-credit if webhook & status-poll race.
- APScheduler weekly job (`AsyncIOScheduler`, Mon 03:00 UTC) calls Next.js POST `/api/pro/spotlight` in-process.
- `app/api/pro/spotlight/route.js` GET is now self-healing — regenerates if `spotlightUpdatedAt` is missing or older than 7 days (so feature works even before first cron fire).
- New backend env: `STRIPE_WEBHOOK_SECRET` (empty by default), `SPOTLIGHT_CRON_DAY=mon`, `SPOTLIGHT_CRON_HOUR=3`.
- Added `apscheduler==3.10.4` to requirements (via `pip freeze`).

## Session 7 — Full UI Overhaul (2026-05-25)

### Root Cause Fix
- **Tailwind content paths were wrong**: `./src/**/*` instead of `./app/**/*`, `./components/**/*` — ALL Tailwind utility classes (grid-cols, bg-slate, lg: breakpoints) were missing from the compiled CSS. This was causing service cards to render as full-width rows and auth pages to ignore split layout classes.

### Changes Made
1. **tailwind.config.js** — Added `./app/**/*`, `./components/**/*`, `./hooks/**/*`, `./lib/**/*` to content array
2. **AuthForm.js** — Split-screen layout: left=brand gradient panel (role-specific messaging + stats grid), right=clean centered form with collapsible Demo accounts
3. **Homepage hero** — Explicit multi-stop gradient (`from-[#040833] via-[#0d25c7] to-[#5cb4e8]`), `local pros.` in cyan accent
4. **Service grid** — 12 cards in `grid-cols-2 md:grid-cols-3 lg:grid-cols-4`, white cards with per-service palette icon backgrounds (blue/amber/emerald/violet etc.), hover lift shadow
5. **Trust stats strip** — `bg-slate-50` white-ish strip, icons with `bg-primary/10` backgrounds, proper `text-slate-900`
6. **Header** — "Post a Job" CTA button visible for guest + client users
7. **/jobs/new** — Slate background, max-w-3xl container, sticky progress bar

All 14 test scenarios: 100% PASS

## Session 8 — Auto-match Service Management + Photo Upload (2026-05-25)

### Feature 1: Auto-match Service Management
- **AutoMatchSettings.js** completely rewritten
  - Shows ALL platform services (not just profile.services)
  - Profile chips: each shows Zap (toggle auto-match) + X (remove from profile)
  - "Add more services" section: dashed chips for services not in profile — click to add
  - Single Save button updates BOTH `profile.services` AND `autoMatch.skills` via `PUT /api/pros/:id`
  - Status line: "N services auto-matched · M in profile"
  - Auto-match ON/OFF master toggle

### Feature 2: Photo Upload to Job Requests
- **PhotoUpload.js** new shared component
  - Client-side compression: max 900px, JPEG quality 0.7, via canvas API
  - Up to 3 photos, drag-and-drop + click-to-select, thumbnail preview + X remove
- **/jobs/new Step 3** — "Photos of the problem (optional)" section above consent
- **POST /api/leads** — accepts `photos: [base64DataUrl...]` and stores with lead
- **Pro Dashboard lead cards** — camera badge with photo count
  - Unrevealed: photos shown with blur filter + camera icon overlay
  - Revealed: photos shown clearly, click to open lightbox dialog

## Session 10 — P0/P1 batch: Help relabel + Lead UX + Profile fields + Invoice/Estimate flows (2026-06-10)

### P0 (quick wins)
- **Global rename**: "Dispute"→"Help", "File a dispute"→"Help!" across user-facing strings in `client-dashboard/DisputeDialog.js`, `client/dashboard/page.js`, `admin/dashboard/page.js`, `admin-dashboard/DisputesTab.js`, `admin-dashboard/ModerationTab.js`. Variable/route names untouched (zero refactor risk).
- **Category save error**: Root cause was `requireAdmin` in `/api/admin/categories/route.js` awaiting a sync function — `await verifyToken(token).catch(...)` threw "is not a function". Replaced with direct sync call. Verified POST/PUT/DELETE now return 200.
- **LeadMapSnippet**: removed blur (`filter: blur(6px)...` style) and softened the overlay; circle indicator preserved.
- **/api/pros/:id PUT autoMatch.services persistence**: re-verified — works correctly (route does `$set: { ...body }`).

### P1 (medium-impact features)
- **Pro lead cards** (`/app/pro/dashboard/page.js` inline lead card):
  - **Hidden/Revealed status badge** (data-testid not added; will add if needed).
  - Client name → first name + last initial when hidden; full name when revealed (`data-testid=lead-client-name-<id>`).
  - City, state, ZIP (`data-testid=lead-location-<id>`).
  - **Preview button** opens a Dialog with full lead details + map link + photos + "Open lead" navigation (`lead-preview-btn-<id>`, `lead-preview-dialog`, `lead-preview-open-<id>`).
- **Pro profile contact + address fields** added to Profile tab (`profile-firstName/lastName/businessName/email/phone/street/city/state/zip`). saveProfile spreads through to PUT body → backend accepts arbitrary fields.
- **Auto-fill on PDFs** (`/app/lib/pdf.js`): pro block now includes businessName, ownerName, email, phone, full address, and logo (avatarUrl).
- **Invoices/Estimates accept + unpay + history**:
  - New endpoints: `POST /api/invoices/[id]/accept`, `POST /api/quotes/[id]/accept`, `POST /api/invoices/[id]/unpay` (requires `reason`).
  - PATCH /api/invoices/[id] and /api/quotes/[id] now `$push` to `history[]` on every edit.
  - PAY route now logs `{type:'paid'}` to history; UNPAY route logs `{type:'unpaid', reason}`.
  - **QuotesTab.js** and **InvoicesTab.js** rewritten: Accept buttons (`quote-accept-<id>`, `invoice-accept-<id>`), Un-mark paid button + reason dialog (`invoice-unpay-<id>`, `invoice-unpay-dialog`, `invoice-unpay-reason`, `invoice-unpay-submit`), History toggle (`quote-history-toggle-<id>`, `invoice-history-toggle-<id>`).
  - **HistoryList.js**: new reusable component renders the audit trail with type icons (edit/accepted/paid/unpaid).

### Files changed (session 10)
- `/app/api/admin/categories/route.js` (auth fix)
- `/app/api/invoices/[id]/route.js`, `/app/api/invoices/[id]/pay/route.js`, `/app/api/invoices/[id]/unpay/route.js` (NEW), `/app/api/invoices/[id]/accept/route.js` (NEW)
- `/app/api/quotes/[id]/route.js`, `/app/api/quotes/[id]/accept/route.js` (NEW)
- `/app/components/LeadMapSnippet.js` (no blur)
- `/app/components/client-dashboard/DisputeDialog.js`, `/app/app/client/dashboard/page.js`, `/app/app/admin/dashboard/page.js`, `/app/components/admin-dashboard/DisputesTab.js`, `/app/components/admin-dashboard/ModerationTab.js` (relabel)
- `/app/components/pro-dashboard/QuotesTab.js`, `/app/components/pro-dashboard/InvoicesTab.js`, `/app/components/pro-dashboard/HistoryList.js` (NEW)
- `/app/app/pro/dashboard/page.js` (lead card + profile fields + preview dialog)
- `/app/lib/pdf.js` (auto-fill pro contact + logo)

### Backlog (deferred from user request)
- Address autocomplete (Nominatim or Google Places — user to choose)
- Email/phone verification flow (Twilio FROM number needed for SMS)
- Templates: full invoice + quote template create/edit/preview UI
- Send invoices/estimates by email/SMS/download
- Boost Profile broadcast (needs target audience clarification)
- Multi-license/cert/insurance UI + client-facing display
- Archive/restore messages with active/inactive state + notifications
- Client/Pro: open appointment on map from appointment card
- Appointment confirmation by both parties + notifications
- Client: preview request from request card, client profile edit fields
- CSV/JSON import-export
- Pro map marker click → preview / full profile
- Admin: edit any user, sub-admin guard, suspend/deactivate, theme creation, user query + email blast, background image manager

All previous 16 test scenarios: 100% PASS

## Session 12 — Code review fixes (2026-06-10)

### Critical
- **XSS hardening**: `CmsPage.js` now pipes admin-authored markdown through **DOMPurify** (`isomorphic-dompurify`) before rendering. Verified `/terms` still renders correctly. `app/layout.js` `dangerouslySetInnerHTML` blocks (CSP-nonce shim + theme-init) are dev-controlled JS strings (not HTML) — DOMPurify would corrupt them; added explicit security comment block instead. Defence-in-depth still provided by strict CSP nonce.
- **server.py `_mongo_client`**: refactored `get_mongo()` to use a local variable + explicit `MONGO_URL` env-var check so static analyzers can prove the return-path is non-Optional. Backend health re-verified.
- **test_session11_send_docs.py**: PRO_PASSWORD now read from `TEST_PRO_PASSWORD` env var (falls back to dev default for local pytest convenience).
- **Hook dependencies**:
  - `SendDocDialog.js` `useEffect` now lists all `doc.*` reads + derived `Label_`/`idShort`/`isInvoice`.
  - `GuaranteesTab.js` `eligible` wrapped in `useMemo` so the `useCallback` dep array is stable identity (was using `.length` which suffered re-render thrash). Empty catches in there now warn-log.

### Important
- **Array index → stable keys** in `LeadsTab.js`, `GamificationStrip.js`, `UsersTab.js`, `PhotoUpload.js`, `pro/dashboard/page.js` (×2). All use `${url}-${i}` or `${email}-${i}` composite keys for dedup safety on re-renders.
- **Empty catch blocks** now warn-log with context: `lib/queue.js` ×3, `lib/email.js`, `lib/sms.js`, `lib/pdf.js`. None throw on caller — best-effort logging preserved.

### Deliberately deferred (need user direction)
- **High-complexity refactors**: `server.py` `create_checkout`/`checkout_status`/`stripe_webhook`, frontend dashboards (ProDashboard 1160 LoC, ChatInner 620 LoC, HomePage 510 LoC, ClientDashboard 469 LoC, AdminDashboard 380 LoC). These are architectural splits — touching them risks regression on already-shipped flows. Recommend a dedicated session focused on each.
- **localStorage → httpOnly cookies for auth tokens**: full auth refactor — `pl_token` is used in dozens of files across all 3 dashboards + every API client call. Would need to migrate `/api/auth/login` to set HttpOnly Set-Cookie, update CORS, retire client-side `localStorage.getItem('pl_token')`, and update the testing agent flow. Dedicated session required.
- `lib/push.js` localStorage usage is not auth-token data — push subscription endpoint URL — leaving as-is.
- `lib/offline-drafts.js` localStorage usage is intentional (offline form-draft survival); contents are non-sensitive form fields. Switching to sessionStorage would defeat the feature.

## Session 11 — Send delivery + Address autocomplete (2026-06-10)

### Feature 1: Send Invoice / Estimate (Email · SMS · Link)
- **New routes**: `POST /api/invoices/[id]/send`, `POST /api/quotes/[id]/send`
  - Body: `{ channel: 'email'|'sms'|'link', to?, subject?, message? }`
  - Email goes through `lib/email.js` (Resend, mock-falls-back when key missing)
  - SMS goes through `lib/sms.js` (Twilio — currently MOCKED because `TWILIO_FROM_NUMBER` is empty in .env)
  - Link channel returns `shareUrl: https://<host>/share/{invoice|estimate}/<id>`
  - All channels append `{ type: 'sent', channel, to, provider, messageId }` to `history[]`.
- **New public share page**: `/share/[kind]/[id]/page.js` — unauthenticated, UUID-secured viewer with line items, totals, notes, business-card from-block, Download PDF, and Accept action for estimates.
- **New component**: `components/pro-dashboard/SendDocDialog.js` — 3-tab dialog (Email / SMS / Link). Tabs auto-fill `to` from `doc.clientEmail`/`doc.clientPhone` and default subject. Link tab has a Copy button.
- Wired Send button into both `QuotesTab.js` (`quote-send-<id>`) and `InvoicesTab.js` (`invoice-send-<id>`).

### Feature 2: Nominatim address autocomplete
- **New component**: `components/AddressAutocomplete.js` — uses free Nominatim API (no key). Debounced 350ms, throttles at ≥3 chars, US-only by default.
- Wired into pro profile's **Street** field. Picking a result auto-fills city + state + zipcode in one tap.

### Mocked APIs (highlight)
- **SMS via Twilio: MOCKED.** `TWILIO_FROM_NUMBER` is empty in `/app/frontend/.env`. `lib/sms.js` logs to console + `sms_logs` collection but does not actually deliver. To enable real SMS: set `TWILIO_FROM_NUMBER` to a Twilio-verified number.
- **Resend** uses the existing API key but only delivers to the domain owner's mailbox in dev.

### Files added / changed
- NEW: `/app/api/invoices/[id]/send/route.js`
- NEW: `/app/api/quotes/[id]/send/route.js`
- NEW: `/app/app/share/[kind]/[id]/page.js`
- NEW: `/app/components/pro-dashboard/SendDocDialog.js`
- NEW: `/app/components/AddressAutocomplete.js`
- UPDATED: `/app/components/pro-dashboard/QuotesTab.js`, `/app/components/pro-dashboard/InvoicesTab.js` (Send button + dialog)
- UPDATED: `/app/app/pro/dashboard/page.js` (AddressAutocomplete in Street field)

## Session 9 — Terminology unify (skills→services) + Admin Categories CRUD (2026-05-25)

### Feature 1: `autoMatch.skills` → `autoMatch.services` rename
- New migration `006_rename_automatch_skills_to_services` in `/app/api/migrate/route.js` — copies existing slugs, drops the legacy key.
- New `lib/migrate-bootstrap.js` — fires pending migrations once per Node process via a delayed POST to `/api/migrate`; imported from `/api/leads/route.js` so it runs on the first hot path hit.
- Updated `/api/leads/route.js` matcher to read `am.services` (with legacy `am.skills` fallback for pre-migration data).
- Updated `AutoMatchSettings.js` and `/pro/leads-filter/page.js` to read/write `autoMatch.services`.

### Feature 2: Pro Dashboard Lead Cards (orphan component cleanup)
- Rewrote `/components/pro-dashboard/LeadsTab.js` — was orphan with duplicate `export default` (syntax error waiting to happen). Now contains a clean, reusable version with photos, request-photos button, address + Google Maps link.
- Inline lead card in `/app/pro/dashboard/page.js` already had these features — left alone.
- Also fixed an unrelated pre-existing bug: missing `<TabsContent value="quotes">` opening tag in `/app/pro/dashboard/page.js`.

### Feature 3: Admin Categories + Services CRUD
- Rewrote `/components/admin-dashboard/ServiceManagementTab.js`:
  - New Categories section with chips → click to edit/delete; "Add category" button → dialog.
  - Services grouped under their category. Service dialog now exposes a **Category Select** (required).
- `/api/admin/services` POST + PATCH now require `categorySlug` and validate it exists in `categories` collection (422 if not).
- Uses existing `/api/admin/categories` (CRUD) under the hood for the categories UI.
