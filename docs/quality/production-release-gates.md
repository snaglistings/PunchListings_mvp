# Controlled production release gate — PunchListings

Status: HOLD. Applicable NCRs: 005, 011, 014, 019, 028–036, 060–075. No release authorization by this document.

| Gate | Evidence required | Owner / disposition |
|---|---|---|
| CFG-BACKUP-001 | Independent Windows 10 Pro recovery outside Replit; checksums of inner archives, actual restore log exit 0, collection/document/index/fingerprint comparison, media manifest verification, encrypted private storage, dated signed acceptance | Micah Rowland, Quality Engineer and Software Developer; HOLD |
| Managed staging | Separate staged identity, no live credentials, approved backup file, exact manifest digest, provisioner reviewed/unblocked only after owner acceptance, synthetic fixtures, both runtime readiness checks and isolated acceptance/rollback on actual managed staging | Owner-controlled configuration; online cluster but only infrastructure_checks |
| Historical accounting | Private read-only original snapshot and ledger export; join profile identity and provider transaction evidence; whole-number credits; reconcile verified grants, purchases, refunds, chargebacks, bonuses and adjustments with wallet balance, per-account unexplained variance, document invoice discrepancies; preserve historical rows; independently approve any migration opening entries | Prior reported 393 credits unresolved; current amount unverified |
| Stripe qualification | Separate test-mode credentials and webhook secret via secure configuration; actual signed test checkout with amount/currency/mode/owner, duplicate delivery, async, refund and reversal evidence; no live credential activation | Owner-approved test setup only |
| Resend qualification | Confirm sender/domain in provider console, restricted sending key, test-recipient permission, verification/reset and receipt/transactional inbox delivery plus provider accepted IDs, preference and retry/uncertain behavior | Owner-approved test only |
| Final release | Exact cumulative revision, all CI gates terminal PASS, completed authorization and notification scope, managed environment validation, original data migration rehearsal and rollback, operational monitoring, legal and owner acceptance, explicit promotion authorization | No approval |

Never put credentials, original customer data, financial exports or private backup archives in GitHub. Review only redacted counts and signed acceptance references. Do not initialize real Atlas or mutate original records until separately authorized. SMS remains deferred/mocked; live SMS release scope requires separate approval. Before promoting, verify current branch settings and exact deployment revision. A source change or an isolated test does not close an externally dependent gate.
