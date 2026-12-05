# Corrective action status — December 4, 2026 (EST)

Branch: fix/ncr-2026-12-04. Release blocked; PR #5 not merged. Latest code revision at preparation: ed1f24c9453a05ae27b0a3fa10465866e8144c49.

## Verified baseline

[CI 47456467802](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47456467802), f4703c17b4a3c3f8f1acd839766a4062084e67f6: 147 frontend + 17 supervisor/isolation + 13 backend policy = 177 passing tests, zero frontend failures/skips, production build passed. This is not full integration or browser acceptance.

## Current work and priorities

| Priority | Action | Status / evidence |
|---|---|---|
| P0 | Login, refresh and job transition regressions | d412251 committed; CI pending |
| P0 | Isolated staging runtime | ed30f0e workflow committed; acceptance queued, not passed |
| P0 | Full backend integration | Same workflow; execution not verified |
| P1 | Review summary and notification recovery | da00d3b committed; polling-driven retry; CI pending |
| P1 | Completed-job review eligibility | ed1f24c committed; CI pending |
| P1 | Persistent NCR update | Updated alongside this report |
| P0 | Final acceptance and NCR closure | Blocked |

## Next actions

1. Inspect newest corrective CI and isolated acceptance runs, repair installation/runtime/test failures, and rerun against exact head.
2. Exercise booking concurrency and interrupted recovery against real isolated MongoDB; test the complete browser workflow (policy suite alone is not sufficient).
3. Continue legacy authorization review; verify all job mutation paths preserve eligibility and reconcile historical reviews. Address polling-driven recovery starvation and non-monotonic rating changes.
4. Review dependency vulnerabilities, operational diagnostics, notification reliability and rollback readiness.
5. Record verified artifacts and obtain final release acceptance. Do not merge or deploy before release gates pass. Twilio remains mock; live provider validation and legal review are separate outstanding gates.

### Verified corrective CI and isolated runtime evidence

At `018e10aef35ba61ad1fcc54342d0a005abe84da6`, [CI 47457213547](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47457213547) passed 151 frontend tests (zero failures/skips), 17 supervisor/isolation tests and 13 backend policy unit tests (181 total), registry and production build. [Isolated acceptance 47457213545](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47457213545) successfully provisioned MongoDB and started both services; full backend suite executed, 63 passed and 7 failed due to document origin rejection; all eight legal-policy browser journeys passed with zero uncaught errors. Overall acceptance failed. Correction `ed622744a5ca809740aee864ff644516bf27ee66` narrowly permits the exact staging loopback origin with isolated DB and mock providers; production HTTPS and password-reset rules unchanged. Updated obsolete simulated-SMS assertions and added origin regression coverage. Revalidate latest revision, including updated document-delivery fixture import. Full backend acceptance, wider browser workflows, real booking concurrency/recovery, final approval and NCR closure remain open. No production deployment or live SMS.

### Expanded isolated acceptance — verified December 4, 2026 (EST)

Revision `9381325cd5575a9733cb014e2cf7d624102f1379`. [Corrective CI 47458377117](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47458377117): 153 frontend, 17 supervisor/isolation, 13 backend policy unit tests passed (183 total); zero frontend failures or skips; production build passed (23.2s). [Isolated acceptance 47458377015](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47458377015): 70/70 backend tests passed, eight legal-policy browser journeys passed with zero uncaught errors. Real MongoDB: 12 same-slot attempts and 10 overlapping direct appointments exercised, exactly one success in each group, no residual lock. Interrupted-lock writes denied; offline reconciliation dry run, abandoned claim release, committed appointment preservation and lock removal passed. These are fixture-based recovery checks, not proof of all production failure modes. Media administrator image/video multi-upload, edit/save, preview and reload persistence passed with disposable local storage. Public browser suite aborted with `route.continue: Route is already handled!` at landing-media.browser.mjs:89. Exit statuses: backend=0, policy browser=0, calendar=0, recovery=0, media browser=1. Overall acceptance failed. Corrective change synchronizes the intercepted request, drains its response and waits for handlers before removing routing. No assertions removed. Revalidation required. Live storage, AI, email and SMS provider acceptance not implied. Final release and NCR closure blocked; no production changes.

### Successful cumulative acceptance — December 4, 2026 (EST)

Exact tested revision `0b5336cf680be1a3cf5ae4fbbb22a89d259129e8`. [Corrective CI 47462888897](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47462888897): 153 frontend tests, zero failed/skipped; 17 supervisor/isolation tests; 13 backend policy unit tests; registry portability and production build passed (33.6s). [Isolated acceptance 47462888796](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47462888796), job 145492469470: 70 backend tests, eight policy browser journeys with no errors, real MongoDB calendar concurrency, interrupted lock rejection, offline reconciliation dry run and recovery, media admin uploads/edit/preview/persistence, public live catalog selection and ZIP search, isolated AI 503 without fabricated classification, video autoplay/viewport pause, reduced motion/mobile layout/search, dark mode all passed. All five component exits zero. No live providers or production data used. Rollback exercise is distinct from calendar recovery and remains unverified. Release still blocked by production infrastructure/backup restore evidence, legal wording approval, Resend domain/key and actual email delivery, deferred Twilio registration/consent/live delivery (keep mock), real storage/AI and other applicable live integration evidence, outstanding ownership/reliability review and final reviewer approval. No merge/deploy or blanket NCR closure.
