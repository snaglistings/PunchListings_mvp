# Priority 22 — private-record route inventory and evidence plan

Inventory baseline: `605f4e0fbb305a0e368735b213a83fe43f8a52d0` (complete recursive Git tree, not truncated). All 147 Next.js API route modules are enumerated, including public and administrative routes so alternate paths cannot silently disappear from the audit. This is **route-file discovery**, not completion of method-level ownership review. No production records were read.

## Evidence requirements
For each applicable method, record actor role, owner/participant identifier, exact read/mutation predicate, historical identifier provenance, denied and legitimate regression cases, tested SHA and actual job evidence. Mark explicitly public and service-authenticated routes separately. Verify duplicate, stale and interrupted-write cases wherever relevant. Never infer historical ownership from current uniqueness alone. No remediation of historical records or production balances is authorized.

## Next.js module inventory
| API suffix (under /api) | Current evidence state |
|---|---|
| `/[[...path]]` | Source reviewed; follow-up or classification required |
| `/admin/audit-log` | Enumerated; method-level audit not yet reconciled |
| `/admin/broadcast` | Enumerated; method-level audit not yet reconciled |
| `/admin/coupons` | Enumerated; method-level audit not yet reconciled |
| `/admin/credits` | Enumerated; method-level audit not yet reconciled |
| `/admin/guarantees` | Enumerated; method-level audit not yet reconciled |
| `/admin/impersonate` | Enumerated; method-level audit not yet reconciled |
| `/admin/import-industries` | Enumerated; method-level audit not yet reconciled |
| `/admin/import-services` | Enumerated; method-level audit not yet reconciled |
| `/admin/import-skills` | Enumerated; method-level audit not yet reconciled |
| `/admin/industries` | Enumerated; method-level audit not yet reconciled |
| `/admin/landing-media/[id]/replace` | Enumerated; method-level audit not yet reconciled |
| `/admin/landing-media/[id]` | Enumerated; method-level audit not yet reconciled |
| `/admin/landing-media/reorder` | Enumerated; method-level audit not yet reconciled |
| `/admin/landing-media` | Enumerated; method-level audit not yet reconciled |
| `/admin/landing-media/settings` | Enumerated; method-level audit not yet reconciled |
| `/admin/landing-media/upload` | Enumerated; method-level audit not yet reconciled |
| `/admin/pricing` | Enumerated; method-level audit not yet reconciled |
| `/admin/referral-reconciliation` | Enumerated; method-level audit not yet reconciled |
| `/admin/services/[id]` | Enumerated; method-level audit not yet reconciled |
| `/admin/services` | Enumerated; method-level audit not yet reconciled |
| `/admin/skills/[id]` | Enumerated; method-level audit not yet reconciled |
| `/admin/skills` | Enumerated; method-level audit not yet reconciled |
| `/admin/system-status` | Enumerated; method-level audit not yet reconciled |
| `/admin/users/[id]` | Enumerated; method-level audit not yet reconciled |
| `/admin/users/export` | Enumerated; method-level audit not yet reconciled |
| `/admin/users/import` | Enumerated; method-level audit not yet reconciled |
| `/admin/users` | Enumerated; method-level audit not yet reconciled |
| `/analytics/admin` | Enumerated; method-level audit not yet reconciled |
| `/analytics/pro` | Source reviewed; follow-up or classification required |
| `/auth/forgot-password` | Enumerated; method-level audit not yet reconciled |
| `/auth/login` | Enumerated; method-level audit not yet reconciled |
| `/auth/logout` | Enumerated; method-level audit not yet reconciled |
| `/auth/me` | Enumerated; method-level audit not yet reconciled |
| `/auth/refresh` | Enumerated; method-level audit not yet reconciled |
| `/auth/reset-password` | Enumerated; method-level audit not yet reconciled |
| `/auth/signup` | Enumerated; method-level audit not yet reconciled |
| `/auth/verification` | Enumerated; method-level audit not yet reconciled |
| `/chat/messages` | Enumerated; method-level audit not yet reconciled |
| `/chat/rooms/[roomId]/archive` | Enumerated; method-level audit not yet reconciled |
| `/chat/rooms/[roomId]/messages` | Enumerated; method-level audit not yet reconciled |
| `/chat/rooms/[roomId]/stream` | Enumerated; method-level audit not yet reconciled |
| `/chat/rooms/[roomId]/typing` | Enumerated; method-level audit not yet reconciled |
| `/chat/rooms` | Enumerated; method-level audit not yet reconciled |
| `/client/documents` | Enumerated; method-level audit not yet reconciled |
| `/client/profile` | Source reviewed; follow-up or classification required |
| `/clients/[id]` | Enumerated; method-level audit not yet reconciled |
| `/cms` | Enumerated; method-level audit not yet reconciled |
| `/credits/auto-recharge` | Enumerated; method-level audit not yet reconciled |
| `/credits/checkout/status/[sessionId]` | Enumerated; method-level audit not yet reconciled |
| `/credits/coupon-apply` | Enumerated; method-level audit not yet reconciled |
| `/credits/history` | Enumerated; method-level audit not yet reconciled |
| `/credits/purchase` | Enumerated; method-level audit not yet reconciled |
| `/credits/referral` | Enumerated; method-level audit not yet reconciled |
| `/disputes/[id]` | Enumerated; method-level audit not yet reconciled |
| `/disputes` | Enumerated; method-level audit not yet reconciled |
| `/estimate-templates/[id]` | Source reviewed; follow-up or classification required |
| `/estimate-templates` | Source reviewed; follow-up or classification required |
| `/favorites/[proId]` | Correction candidate; validation pending |
| `/favorites` | Correction candidate; validation pending |
| `/forum/posts/[id]/comments` | Enumerated; method-level audit not yet reconciled |
| `/forum/posts/[id]/like` | Enumerated; method-level audit not yet reconciled |
| `/forum/posts/[id]/report` | Enumerated; method-level audit not yet reconciled |
| `/forum/posts/[id]` | Enumerated; method-level audit not yet reconciled |
| `/forum/posts` | Enumerated; method-level audit not yet reconciled |
| `/health` | Enumerated; method-level audit not yet reconciled |
| `/industries` | Enumerated; method-level audit not yet reconciled |
| `/invoices/[id]/accept` | Enumerated; method-level audit not yet reconciled |
| `/invoices/[id]/pay` | Enumerated; method-level audit not yet reconciled |
| `/invoices/[id]` | Enumerated; method-level audit not yet reconciled |
| `/invoices/[id]/send` | Enumerated; method-level audit not yet reconciled |
| `/invoices/[id]/unpay` | Enumerated; method-level audit not yet reconciled |
| `/invoices/batch` | Enumerated; method-level audit not yet reconciled |
| `/invoices` | Enumerated; method-level audit not yet reconciled |
| `/jobs/[id]` | Enumerated; method-level audit not yet reconciled |
| `/jobs` | Enumerated; method-level audit not yet reconciled |
| `/landing-media/assets/[id]` | Enumerated; method-level audit not yet reconciled |
| `/landing-media` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/contact` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/guarantee` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/read` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/refund/evaluate` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/refund/process` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/request-photos` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/respond` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/reveal` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/score` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/verify-email` | Enumerated; method-level audit not yet reconciled |
| `/leads/[id]/verify-phone` | Enumerated; method-level audit not yet reconciled |
| `/leads/expire` | Enumerated; method-level audit not yet reconciled |
| `/leads` | Enumerated; method-level audit not yet reconciled |
| `/leads/stream` | Enumerated; method-level audit not yet reconciled |
| `/legal` | Enumerated; method-level audit not yet reconciled |
| `/map/jobs` | Enumerated; method-level audit not yet reconciled |
| `/migrate` | Enumerated; method-level audit not yet reconciled |
| `/moodboard/[itemId]` | Correction candidate; validation pending |
| `/moodboard` | Correction candidate; validation pending |
| `/notifications/[id]/read` | Enumerated; method-level audit not yet reconciled |
| `/notifications/mark-all-read` | Enumerated; method-level audit not yet reconciled |
| `/notifications` | Enumerated; method-level audit not yet reconciled |
| `/og/pro/[id]` | Enumerated; method-level audit not yet reconciled |
| `/pro/activity` | Enumerated; method-level audit not yet reconciled |
| `/pro/boost` | Targeted owner/duplicate/stale tests verified at 605f4e0 |
| `/pro/documents/deliver` | Enumerated; method-level audit not yet reconciled |
| `/pro/documents/share` | Enumerated; method-level audit not yet reconciled |
| `/pro/guarantees` | Enumerated; method-level audit not yet reconciled |
| `/pro/notes/[id]` | Targeted owner/duplicate/stale tests verified at 605f4e0 |
| `/pro/notes` | Targeted owner/duplicate/stale tests verified at 605f4e0 |
| `/pro/projects/[id]/public` | Enumerated; method-level audit not yet reconciled |
| `/pro/projects/[id]` | Targeted owner/duplicate/stale tests verified at 605f4e0 |
| `/pro/projects` | Targeted owner/duplicate/stale tests verified at 605f4e0 |
| `/pro/spotlight` | Enumerated; method-level audit not yet reconciled |
| `/pro/templates/[id]` | Targeted owner/duplicate/stale tests verified at 605f4e0 |
| `/pro/templates` | Targeted owner/duplicate/stale tests verified at 605f4e0 |
| `/pros/[id]/google-reviews-import` | Enumerated; method-level audit not yet reconciled |
| `/pros/[id]` | Enumerated; method-level audit not yet reconciled |
| `/pros` | Enumerated; method-level audit not yet reconciled |
| `/push/subscribe` | Enumerated; method-level audit not yet reconciled |
| `/push/test` | Enumerated; method-level audit not yet reconciled |
| `/quotes/[id]/accept` | Enumerated; method-level audit not yet reconciled |
| `/quotes/[id]/convert` | Enumerated; method-level audit not yet reconciled |
| `/quotes/[id]` | Enumerated; method-level audit not yet reconciled |
| `/quotes/[id]/send` | Enumerated; method-level audit not yet reconciled |
| `/quotes` | Enumerated; method-level audit not yet reconciled |
| `/ready` | Enumerated; method-level audit not yet reconciled |
| `/recurring-invoices/[id]/generate` | Enumerated; method-level audit not yet reconciled |
| `/recurring-invoices/[id]` | Enumerated; method-level audit not yet reconciled |
| `/recurring-invoices` | Enumerated; method-level audit not yet reconciled |
| `/reviews` | Enumerated; method-level audit not yet reconciled |
| `/schedule/appointments/[id]` | Enumerated; method-level audit not yet reconciled |
| `/schedule/appointments` | Enumerated; method-level audit not yet reconciled |
| `/schedule/slots/[slotId]` | Enumerated; method-level audit not yet reconciled |
| `/schedule/slots` | Enumerated; method-level audit not yet reconciled |
| `/search` | Enumerated; method-level audit not yet reconciled |
| `/seed` | Enumerated; method-level audit not yet reconciled |
| `/services/[industryId]` | Enumerated; method-level audit not yet reconciled |
| `/services` | Enumerated; method-level audit not yet reconciled |
| `/settings` | Enumerated; method-level audit not yet reconciled |
| `/shared-documents` | Enumerated; method-level audit not yet reconciled |
| `/skills/[serviceId]` | Enumerated; method-level audit not yet reconciled |
| `/skills` | Enumerated; method-level audit not yet reconciled |
| `/sms-logs` | Enumerated; method-level audit not yet reconciled |
| `/stats` | Enumerated; method-level audit not yet reconciled |
| `/tos` | Enumerated; method-level audit not yet reconciled |
| `/zips/lookup` | Enumerated; method-level audit not yet reconciled |
| `/zips/suggest` | Enumerated; method-level audit not yet reconciled |

## Native FastAPI and alternate paths

Reviewed backend/server.py and frontend/next.config.js: native routes are POST /api/classify-job, GET /api/credits/packages, POST /api/credits/checkout, GET /api/credits/checkout/status/{session_id}, POST /api/webhook/stripe and the /api/{path:path} proxy (GET/POST/PUT/DELETE/PATCH/OPTIONS). Next rewrites classify-job, credit packages, checkout and Stripe webhook; the Next checkout status module is a separate route. Next catch-all returns 404; FastAPI catch-all forwards to Next. Native policy middleware covers classify-job, checkout and checkout status, not the public package list or signed webhook. Payment endpoints check professional actor and transaction account; webhook validates signature and mode. Follow-up: native checkout profile selection and status balance read still select a logical profile/account pair and need duplicate/exact-document ownership assertions, including provider-call prevention. Check both native and Next status paths and internal service callers. No provider calls were performed in this review.

## Historical ownership provenance (read-only)
- Professional notes, templates, projects: current resolver rejects competing profile/user aliases and binds mutations to the selected document. Historical identifier assignment, deletion/reuse and reassignment history must be independently confirmed; current uniqueness is not historical proof.
- Homeowner favorites and moodboard: authenticated account binding, duplicate profile denial and exact document filters. Legacy URL-only moodboard entries derive stable snapshot-local identifiers; edits/deletes compare the complete previous array. Actual historical account provenance remains unknown.
- Financial records: inspect payment/refund/referral recipient document bindings and reconciliation flags, preserve immutable grant and recovery evidence. Independent historical records and provider exports are required for unresolved identities; do not guess ownership.
- Required external evidence: sanitized, authorized historical account-to-profile mapping and creation/reassignment history, duplicate inventory, and provider transaction records where applicable. Run on disposable copies; report ambiguous/orphan records without assigning or mutating them. If unavailable, mark this sub-scope blocked and retain open NCR status.

## Closure state
Priority 22 PARTIAL. Inventory is enumerated, not fully audited; source corrections and candidate tests are pending on the new revision. Record the final exact SHA, CI, PR CI, isolated acceptance and rollback logs; add runtime assertions for private-record endpoints where not covered. Close only individually verified sub-scopes. A successful cumulative suite does not prove every route is covered.

## Native payment, shared document and boost audit increment

Parent `b4d33a54f14f01cedf224870e5b2f82423bf4248` all four required workflows verified; 198 frontend tests, eleven acceptance components zero exits, database/media restoration. Homeowner favorites/moodboard cases 46–50 verified. Current candidate adds exact native payment recipient and session checks, shared document ownership and revision identity, duplicate document rejection on selected routes, and boost pending-marker recipient binding. New ASGI, document and isolated Mongo regressions are pending. Method coverage reviewed in this increment: POST native checkout, GET native status, GET/PATCH/DELETE quote and invoice details, POST homeowner review, POST dashboard share/delivery, POST capability read; boost debit and recovery source reviewed. Alternate document send/accept/convert/pay/unpay, list/create, estimate templates, recurring/batch, other private endpoints, webhook and provider recovery remain to be reviewed; the shared helper does not prove their independent entry/response predicates. Historical mappings not provided; no historical records reassigned. Priority 22 remains PARTIAL pending final candidate gates and method-level closure evidence. Broader marker retention and uniqueness audit remains PARTIAL.

## Alternate document and native session audit increment

Parent `892dbb4ef76e69153c4670432cce417c867a20fc` all four gates PASS (200 frontend regressions, 75 backend tests, eleven acceptance components, rollback). Candidate method coverage: quote/invoice list/create GET/POST; alternate send/accept/convert/pay/unpay POST; estimate template GET/POST/PATCH/DELETE; recurring GET/POST/PATCH/DELETE/generate; batch POST; native webhook and reversal recovery session selectors. Selected duplicate and stale assertions added; pending cumulative validation. Further review: unique client/lead recipient provenance, list results containing duplicate records, delivery acknowledgement after external acceptance, recurrence identity retention, and all other enumerated private methods. Historical ownership evidence still requires authorized independent account/profile mapping and reassignment history, sanitized isolated copies and applicable provider records; no inferred assignments. Financial marker retention not fully certified: previous isolated boost evidence verified; payment grant and reversal marker paths reviewed, full coupon/refund/referral/admin/lead lifecycle and cleanup review pending. Priority 22 PARTIAL.

## Recipient and delivery authorization increment

Exact parent `42df2f40cb36f3d97a535255bae9cf66a585da89` all four gates verified (207 frontend, 75 backend, 11 acceptance components, rollback). Candidate: shared globally unique logical user ID and verified email, unique lead identity, client documents GET/POST, detail read via shared helper, dashboard deliver POST. External quote/invoice send POST persists deterministic same-revision/request claim and provider acceptance receipt; accepted replays complete history without duplicate provider call, unknown outcome is held. Remaining: independent historical recipient proof, complete list and direct participant projection audits across other modules, provider acknowledgment recovery for unknown outcomes, authorization of all remaining enumerated private methods. Native recovery and new administrator/referral claims now exact-recipient bound or fail closed where provenance is missing. New tests pending cumulative validation. Priority 22 remains PARTIAL; do not treat route discovery or shared helper coverage as all-method certification.


## Account and delivery authorization increment

Parent `4bc166c51cb267497688d7ea4d0804e9eda5d617` 4/4 terminal PASS, 219 frontend, 75 backend, eleven acceptance components and rollback. Candidate admin account GET/PUT requires unique user and profile identity, exact selected document predicates, preserves allowed patch fields and rejects stale matches. Import reviewed as insert-only with existing-email skip and allowlisted fields; new tests verify marker injection cannot replace existing profiles. Signup is insert-only; client profile still needs exact duplicate/stale binding audit. Demo seed reset endpoint disabled; one-time disposable-only initialization guard removes destructive operations. Document send POST adds owner-bound accepted receipt reconciliation and controlled same-request resend after matching durable receipt/history; unknown outcomes fail closed. Other private methods and independent provenance remain open. Candidate validation pending, no full priority-22 closure.


## Homeowner profile and migration increment
Parent bb5c4e8: three gates passed, rollback failed at initial industries HTTP 500. Candidate homeowner GET/PUT denies duplicate account/profile identity, uses exact BSON document and revision, refuses deterministic ID collision, creates only a new profile. Focused duplicate/stale/marker preservation tests added. Migration writer scope narrowed to allowlisted exact profile fields; no complete method-level closure claimed. New exact SHA validation pending.

## CRI-01E / CHAT-05 profile identity increment
PR #11 shared owner and history lookup rejects duplicate profile/owner IDs and alias collisions, requires exact BSON identity; profile detail GET/PUT/PATCH and recharge route exact filters and stale response covered by candidate regressions. NCR-019/067 remain partial pending CI, full method audit, skill join recovery and historical provenance. Earlier evidence preserved.

## Notification controls increment
New preference GET/PATCH requires authenticated unique client/pro account, exact BSON identity and current role/email/status/token version; unknown keys rejected and writes conditional. Receipt worker exact POST independently authenticates scheduler secret, requires production activation flags; other methods private. Candidate tests pending; NCR-019/029 remain partial.

## Method-level incremental evidence — cumulative 2026-12-06 EST
Exact e4c4579 all eight terminal workflows passed. Source increments 534d37f and ae0a55f include the following newly qualified or pending methods; the complete method-level audit is not claimed.

| Method / route | Authorization predicate and evidence | Status |
|---|---|---|
| GET/PATCH/DELETE /jobs/[id] | Unique logical job; exact BSON _id and owner, status, assignment, revision CAS; current unique professional; denial of duplicate and illegal transition; 47736326521 focused PASS | Source/isolated, cumulative pending |
| PATCH /schedule/appointments/[id] | Unique appointment and own calendar; exact CAS, current participant-bound intent and explicit offset; 47736326521 | Source/isolated |
| GET /schedule/slots | Owner or client, exact unique professional for client availability | New correction pending |
| PATCH/DELETE /schedule/slots/[slotId] | Unique slot and owned professional; exact BSON _id + booking state + revision; duplicate rejection and valid record tests | New correction pending |
| POST /pro/documents/deliver | Existing document-owner and recipient checks; first dashboard quote intent only, no direct replay; 47736326521 | Source/isolated |
| POST /chat/messages | Current unique room membership, exact sender, stored recipient and room identities, purchased-contact guard; private intent excluded from output; 47736326521 | Source/isolated |
| POST /internal/lifecycle-email-worker and /internal/communication-email-worker | Exact scheduler POST, secret + production-only gates, source-bound verified recipient, scoped outbox claim | Source/isolated; operational scheduler/provider open |
| Review recovery | Original review/profile/job record binding; unbound history excluded from automatic recovery; no rating rewrite when attribution uncertain; conflicting recipient notice not acknowledged; 47736326521 | Source/isolated; original records require private review |

Preserve remaining route inventory as open until each applicable method and alternate native path has exact evidence. No actual managed DB inspection beyond existing read-only gate evidence, no historical records reassigned.
