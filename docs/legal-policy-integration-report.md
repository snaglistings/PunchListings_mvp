# Current scope amendment — registration-only mandatory consent

Owner-approved change: homeowners and professionals must accept all three current policy versions on self-registration. Existing accounts of all roles are not blocked at login, navigation, protected API access or subsequent publication. Public legal pages, admin publishing, historical user acceptance fields and archived policy versions remain intact. The historical implementation description below describes the earlier global-gate behavior and is retained as evidence, not current requirements.

The former PolicyGate module now exports only the shared registration checkboxes. Root layout no longer mounts a gate or polls legal status. Login returns a compatibility flag of false; /api/auth/me and getUserFromRequest validate sessions independently of consent. Existing middleware/private route classification is retained and checks /api/auth/session, which performs only token and active-account/revocation validation. Native FastAPI uses the same authentication-only status endpoint; 401/503 behavior and endpoint-specific role/ownership checks remain. /api/legal and /api/tos retain explicit voluntary acceptance for compatibility, with required:false; there is no automatic consent write or prompt. Signup validation, historical evidence preservation and CMS versioning remain unchanged. Administrator labels are informational rather than access restrictions.

New tests verify registration rejection, preserved historical evidence, continued login across roles and policy publication, native/private authentication, revoked and suspended sessions, cross-account rejection, signup UI and no global policy polling. The real integration test now runs in the guarded disposable staging acceptance launcher, alongside the existing browser and financial tests. All four exact candidate gates are required; no production data migration or deployment.

---

# Legal-policy recovery and repository synchronization

Date: December 4, 2026

## Outcome and release boundary

The complete remote history was merged with the local runtime-recovery history.
The recovered implementation and additional enforcement fixes passed isolated
production-build, API, browser, startup/shutdown, and real MongoDB recovery tests.

PR: https://github.com/snaglistings/PunchListings_mvp/pull/5

**PR #5 must remain draft and unmerged. Production publishing is not authorized.**
Final human review and approval are still required before merging or publishing.
Isolated staging validation described below is complete; no production deployment
or production-database migration was performed.

## Exact source and destination

| Item | Reference |
| --- | --- |
| Repository | `https://github.com/snaglistings/PunchListings_mvp.git` |
| Verified remote branch and PR head before integration | `fix/core-application-integrity` at `b781497038321e2445f8c9364cd312c602cb44e6` |
| Original local branch/head | `fix/core-application-integrity` at `8e0d2497237051fc32d0075ae8aa99e0a171f365` |
| PR target at verification | `main` at `7ad0f3b0a20307a0ddff4b70836e7c7be9ed7965` |
| Local backup branch | `backup/legal-policy-local-20261204-194139` |
| Controlled integration branch | `integration/legal-policy-sync-20261204-194139` |
| Two-parent merge commit | `06dfbe3720fc9e3dc4da0946593fce743c4fe244` |
| Initial validated application-fix commit | `68e5e2dfa5c6511122d047a1fa72da3cbb8eeffd` |
| Validated legacy-evidence correction | `4c794b81fe1848690e9ccaceb7dd412c2a9c60b2` |
| Delivery branch | `fix/core-application-integrity`, updated normally from the integration branch |

The final delivery commit also contains this report and the durable consent
requirements. Its exact hash is recorded in the final handover message and PR
comment, avoiding a self-referential hash inside this document.

There were **5 local-only and 27 remote-only commits** at the outset. The merge
has the original local head and verified remote head as its two parents.
Ancestry checks confirmed that both complete histories remain included. This was
not a single-commit cherry-pick, reset, squash, or forced history replacement.

## Conflict resolution and retained local functionality

The only Git merge conflict was `start.sh`. Both sides introduced database
monitoring, so concatenating them would have started two recovery loops.

Resolution:

- Preserved the local launcher lock, verified PID/start-time/lock-inode identity,
  clean ownership handover, and refusal to take over unrelated listeners.
- Retained process-group cleanup of frontend, backend, and the one database
  monitor, with the original service's exit code and service-name diagnostics.
- Kept the local database helper as the single recovery implementation.
  The remote watchdog entry point delegates to it for compatibility.
- Incorporated the remote local-versus-external database check: an external
  database configuration does not launch a local database/watchdog.
- Serialized recovery attempts, preserved existing database files and appended
  logs, bounded repeated recovery, and refused to initialize a missing data
  directory during runtime recovery.
- Added an optional production start mode solely to run the built app through
  the same supervisor during isolated validation. Development remains default.

The original Next.js/FastAPI/local-MongoDB architecture and ports were retained.
`frontend/.env`, `backend/.env`, project secrets, and package manifests were not
changed. `.replit` was restored byte-for-byte after temporary staging workflow
configuration. No user database was reset or deleted.

## Policy functionality recovered and verified

- Recovered `PolicyGate.js`, `/api/legal`, `legal-policies.mjs`, and policy tests
  from the full source history.
- Client and professional signup use three separate, initially unchecked
  confirmations. The create-account button stays disabled until all are checked.
- The server rejects missing, partial, boolean-only, and outdated submissions.
  Submitted versions are checked against the current text/version of each policy.
- Existing clients, professionals, moderators, sub-administrators, and
  administrators all require current acceptance. Administrative roles are not
  exempt.
- Acceptance is derived from the authenticated session. Supplying another user
  identifier cannot record consent on that account.
- Current versions, acceptance dates, and historical evidence are preserved;
  seeded accounts are not assigned fictional historic acceptance.
- Older accounts without a history array retain exact copies of their previous
  acceptance fields before those fields are replaced. This preserves original
  dates, versions, and metadata without counting stale evidence as current
  consent. A compare-and-set update makes preservation and replacement atomic;
  repeated or concurrent current-version submissions are idempotent.
- Administrators can publish each policy through CMS. Publication retains the
  previous content and requires renewed acceptance, including from the publisher.
  Stale edit versions and concurrent first-publication conflicts are rejected.
- Administrator user reporting displays separate policy status, accepted
  version, and date. The expanded report is usable without nested-button
  hydration errors.
- Public legal pages, sign-in/signup, account recovery, consent recording, and
  sign-out are not blocked by the global gate.
- Temporary policy-service failure shows a retryable state without destroying
  the session. Declining policies signs the user out without recording consent.

## Legacy and native API enforcement audit

The audit covered the 144 Next API route files and native FastAPI handlers.

| Boundary | Enforcement |
| --- | --- |
| Existing shared session/RBAC guards | A valid token alone is insufficient; the stored user must have current acceptance. Existing role/ownership checks remain in place. |
| Older Next private handlers | Middleware applies the current-acceptance check even when a handler omitted the shared session guard. New private paths fail closed by default. |
| Public reads | An explicit method/path allowlist retains public catalogs, masked profiles/search data, public CMS/legal content, health, and other public read routes. Write methods do not inherit that exemption. |
| Identity/recovery/consent endpoints | Remain reachable so a user can sign in, recover access, review, accept, or decline. Their existing credential, reset-token, and session checks still apply. |
| Legacy `/api/tos` | Delegates to the same versioned consent handler; old booleans cannot fabricate acceptance or overwrite current evidence. |
| Native classification/checkout/status | Direct access to FastAPI also checks the shared policy authority; bypassing Next's proxy does not bypass consent. |
| Native checkout ownership | Checkout requires the authenticated professional's own profile; status lookup requires the user's own transaction/profile before contacting Stripe. |
| Stripe webhook | Remains independently authenticated by its signature, not by a browser session or policy checkbox. |
| Refresh tokens | Revoked token versions cannot mint a new access session. |

The API boundary enforces consent, not a blanket authorization redesign.
Existing handler role and record-ownership checks remain necessary. Further
record-level hardening of older handlers is separate work; accepting policies
must never be treated as permission to access every account's records.

## Additional regression fixes

Full regression testing found that the profile-edit allowlist discarded
professional auto-match settings. Restored narrowly allowlisted auto-match
fields, including the historical `skills`-to-`services` input conversion.
Privilege fields such as credits and roles remain excluded.

Older Python integration tests assumed pre-consent demo sessions,
unauthenticated administration/document writes, public ownership identifiers,
fixed historical seed counts, reusable service names, and fabricated email
success. Updated the tests to use explicit accepted sessions, real owner profile
identifiers, independently created fixtures, and actual server-derived actor
roles. Unconfigured document email delivery must return 503 without recording
a false successful send. No authentication rule was relaxed to satisfy a test.

## Verification results

| Check | Final result |
| --- | --- |
| Full frontend regression suite | **89 passed**, 0 failures/skips |
| Full backend regression suite | **70 passed**, 0 failures/skips |
| Startup/handover/recovery suite | **10 passed** |
| Real policy API integration | **9 groups passed** |
| Real browser acceptance | **8 journeys passed**, no page exceptions |
| Production build | **Passed**; all routes and middleware compiled |
| Real isolated MongoDB crash/recovery | **Passed**, including retained data and appended logs |
| Restored managed development preview | Running; `/api/health`, `/api/legal?status=1`, `/signup` returned 200 |
| Merge/config checks | Both histories retained; `git diff --check` passed; original `.replit` restored |

Policy integration exercised missing/stale confirmations, both registration
roles, all five existing roles, cross-account protection, the legacy consent
URL, role restrictions, all three publications, historical content, and
administrator version/date reporting.

The legacy-evidence regression starts with an account that has dated
`acceptedTos`, `acceptedPrivacy`, and `acceptedGuidelines` values but **no**
history array. It submits two concurrent acceptances, retries, and verifies that
the exact original values survive once each. It then republishes each of the
three policies, reaccepts after each, and checks that the original dates,
versions, metadata, and snapshot counts remain intact. A separate unit
regression verifies preservation of boolean/unverified legacy data without
promoting it into current consent.

Browser journeys exercised:

1. Existing client must select all three unchecked confirmations.
2. Acceptance survives reload.
3. Public legal and account-recovery pages remain accessible.
4. Both signup forms enforce independent confirmations; phone-width layout fits.
5. A transient policy failure is retryable and preserves the session.
6. Administrator publication triggers renewed acceptance.
7. Administrator user reporting exposes individual acceptance status.
8. Declining signs out without recording acceptance.

Startup tests cover ownership handover, PID identity mismatch, bounded recovery,
healthy/no-duplicate behavior, full termination of sibling services/watchdog,
and preservation of an unexpected child's nonzero exit status.

The real MongoDB test allocated **port 42491**, used a new retained data
directory under ignored `generated-artifacts/`, journaled a sentinel, killed
only that verified fixture daemon, observed an operation error, restarted via
the watcher, and read the same sentinel through the existing driver connection.
The normal MongoDB daemon and its data directory were not stopped for this test.

The production-build run temporarily replaced development mode only for
staging. The full backend suite and final policy/browser journeys ran against
that production build, not an accidentally mixed development cache.

### Commands and staging isolation

```sh
node --experimental-vm-modules --experimental-default-type=module --test frontend/tests/*.test.mjs
python3 -m unittest discover -s scripts/tests -v
REACT_APP_BACKEND_URL="https://${REPLIT_DEV_DOMAIN}" python3 -m pytest backend/tests -q
cd frontend && npm run build
# Run the next two against the isolated staging workflow only:
cd frontend && node tests/legal-policy.integration.mjs
cd frontend && node tests/legal-policy.browser.mjs
cd frontend && node --experimental-default-type=module tests/local-mongo.integration.mjs
```

Staging launcher: `scripts/run-policy-staging.sh`. Its database is
`policy_staging_20261204_194139`, not `punchlistings`. Provider credentials are
masked only in that child process so tests cannot send real email/SMS, invoke
paid AI, or create real payments. It does not modify secret stores or `.env`
files. Synthetic browser-fixture credentials were removed after use. Test data
and generated logs/screenshots are not committed; no database was deleted.

For production-mode staging, build first and temporarily configure the managed
workflow to run:

```sh
PUNCHLISTINGS_START_MODE=production bash /home/runner/workspace/scripts/run-policy-staging.sh
```

Restore the normal workflow command afterward:

```sh
bash /home/runner/workspace/start.sh
```

### Intermediate failures and limits

- Final review caught a preservation gap after the initial PR update: older
  acceptance fields were replaced without first being copied into history.
  Completion was withheld. The atomic snapshot/compare-and-set correction and
  legacy-account/concurrency regressions above were added before final handover.
- The initial legacy backend run had 29 failures, 22 setup errors, and 4 skips.
  These were retained as a diagnostic baseline, corrected without removing
  tests, and the final run passed all 70 without skips.
- Repeated dev-server route compilation triggered Next's memory-threshold
  restart during an intermediate run. Final full regression used production
  mode and had no restart failures.
- Browser test waits were corrected to wait for loaded checkboxes and expanded
  user-report rows rather than the initial loading placeholder.
- The platform browser-testing helper was unavailable; direct Playwright with
  the installed Chromium performed the real signed-in browser checks.
- The public-page screenshot showed an unrelated 404 while fetching an existing
  background script. It did not prevent rendering or the acceptance journeys.
  Build output also notes the existing old Browserslist data. Neither was hidden
  by disabling security checks.
- External message, AI, and payment provider delivery was intentionally not
  exercised. The result verifies policy enforcement, not live-provider delivery
  or production infrastructure readiness.

## Modified files

Relative to original local head, application and test changes:

```text
backend/policy_access.py
backend/server.py
backend/tests/conftest.py
backend/tests/policy_test_support.py
backend/tests/test_auto_match_photos.py
backend/tests/test_policy_access.py
backend/tests/test_session10_features.py
backend/tests/test_session11_send_docs.py
backend/tests/test_session9_features.py
frontend/app/api/admin/users/route.js
frontend/app/api/auth/login/route.js
frontend/app/api/auth/me/route.js
frontend/app/api/auth/refresh/route.js
frontend/app/api/auth/signup/route.js
frontend/app/api/cms/route.js
frontend/app/api/legal/route.js
frontend/app/api/notifications/route.js
frontend/app/api/services/route.js
frontend/app/api/settings/route.js
frontend/app/api/tos/route.js
frontend/app/layout.js
frontend/components/AuthForm.js
frontend/components/Header.js
frontend/components/PolicyGate.js
frontend/components/admin-dashboard/CmsTab.js
frontend/components/admin-dashboard/UsersTab.js
frontend/lib/core-integrity.mjs
frontend/lib/jwt.js
frontend/lib/legal-policies.mjs
frontend/lib/mongodb.js
frontend/lib/policy-boundary.mjs
frontend/lib/seed.js
frontend/middleware.js
frontend/tests/build-isolation.test.mjs
frontend/tests/legal-policies.test.mjs
frontend/tests/legal-policy.browser.mjs
frontend/tests/legal-policy.integration.mjs
frontend/tests/local-mongo.integration.mjs
frontend/tests/policy-boundary.test.mjs
scripts/local-mongo.sh
scripts/mongo-watchdog.sh
scripts/run-policy-staging.sh
scripts/tests/test_startup_lifecycle.py
start.sh
```

This report and `.agents/memory/legal-consent-rules.md` document the handover
and the user's durable consent requirements. No dependency migration, database
replacement, UI redesign, force push, or secret-file overwrite was performed.

## Safe rollback and review

The original local runtime is retained at
`backup/legal-policy-local-20261204-194139` and its exact original head above.
If rollback is needed, create a **new** branch from that backup, validate it
separately, and use a reviewed revert/rollback PR. Do not reset the current
integration history or force-update the shared branch. A Replit checkpoint is
also available for a coordinated code/database rollback after explicit review.

The backup is a code reference, not permission to restore/delete database
records. No policy versions or user acceptance history should be deleted to
simulate a rollback.

Next human action: inspect PR #5 and this report, review policy wording and
enforcement, and explicitly approve any merge or production release separately.
