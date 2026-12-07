# Controlled live Groq qualification — design for separate owner approval

Status: design only. No credential configuration, workflow dispatch, live calls, deployment or managed database provisioning authorized by this document.

## Objective and boundaries
Qualify one approved live provider transaction through the same guarded classification adapter, strict response schema, current synthetic Trade/Skill catalog, atomic usage reservations and token accounting. Browser and native authentication behavior are independently qualified in the isolated application. A standalone adapter smoke is not full end-to-end live application acceptance.

Do not add GROQ_API_KEY to either currently running Replit workspace. Existing managed staging and isolated app database guards reject live credentials. Keep those guards unchanged; never impersonate production, switch APP_ENV to production to evade them, or use the original or managed staging database for this experiment.

## Proposed isolated design (not implemented or activated)
- Use a separate short-lived, owner-controlled runner, not either application workspace. Pin the exact reviewed Git commit and dependency lock. No public HTTP listener, scheduler, payment, email, SMS, storage, or managed database connections.
- Use a fresh disposable Mongo instance reachable only on loopback or an isolated private container network. Provision only synthetic Trade/Skill rows and the reviewed AI usage schema/indexes; a synthetic account identity is created solely in this database. Refuse any non-disposable URI or database name and any existing unrelated collections. No import or restore from production. Do not accept arbitrary user descriptions, file uploads or external catalog input.
- Implement a dedicated, non-web qualification entry point reviewed in a separate change. Keep runtime configuration guards intact. Refactor the provider adapter to accept a narrowly scoped, explicitly approved live-test context rather than pretending the runner is a staging or production app. Validate the exact database identity, fixed synthetic fixture, approved commit and expiry before constructing HTTP transport. No network in dry-run or normal CI.
- Obtain a new Groq key limited to a dedicated test project, delivered directly from owner-controlled secret storage to the runner, never in arguments, output, Git, or application workspace settings. Restrict egress to the provider's fixed HTTPS endpoint; no redirect, no proxy, no arbitrary hostname.
- One provider attempt maximum (including retries), one synthetic request, input and output limits checked before dispatch. Disable retries for this test. Use the provider's project quota/budget facilities where available. Owner approves a numeric cost ceiling and verified current model rates; if budget cannot be bounded conservatively, do not execute. Reserve the attempt before network dispatch and never repeat an ambiguous or failed call without a new approval.
- Enforce a short-lived, single-use approval record bound to commit, runner, database identity, model, exact fixture hash, attempt cap, spending ceiling and expiration. The execution process checks approval and atomically consumes it before network dispatch. An ordinary flag or API key is insufficient. Approval and key access remain under owner control.

## Proposed fixture and acceptance
Synthetic trade ID test-trade-plumbing, skill ID test-skill-pipe-repair, job description "Repair a leaking pipe." No customer information. Expected response is an allowed trade ID with only associated skill IDs, allowed timing, no budget or credit pricing. An empty, malformed, inactive or conflicting classification fails acceptance without substituting a default.

Verify: one recorded global and account attempt; one provider response or explicit unknown outcome; actual usage tokens where returned; matching timestamp and usage evidence from Groq console; no lead, payment, credit or customer writes. Capture only commit SHA, synthetic fixture hash, test record, provider response status, counts, token totals, rate source/date, cost estimate and actual billed usage when available. No raw prompts, responses, secrets or account identity in shared evidence.

## Shutdown and retention
Disable test authorization, revoke the dedicated key, close the network and stop the disposable runner. Export sanitized evidence to private owner-controlled storage; verify export and retain approved evidence before any separately authorized disposal. No automatic deletion of application usage records. Verify normal staging and production activation flags remain false. Do not mark production provider validation complete solely on the basis of this smoke test.

## Required approvals
1. Exact candidate passes corrective CI, provisioning, isolated acceptance and rollback.
2. Owner approves design, provider terms/privacy, test budget, dedicated environment and separate implementation review.
3. Owner explicitly authorizes one execution after the new entry point and dry-run denial tests pass.
4. Independent review of evidence, followed by separate integration/production activation decisions.

Current disposition: HOLD. No live test was run.


## Implemented offline qualification checkpoint
The dedicated non-web entry point is now `backend/groq_live_qualification.py`. Default `--mode dry-run` returns sanitized fixture hash/model/one-attempt configuration without database or network access. `--mode mock` is restricted to the dedicated GitHub Actions loopback Mongo service, requires disabled live flags and absent provider credentials and application database configuration, refuses an existing database, and exercises the actual shared classification core with an HTTP mock transport. Both successful and 429 outcomes consume exactly one attempt, with no retries or live dispatch. `--mode live` explicitly exits 2 before key access, database connection or provider transport construction; no owner approval is inferred from ordinary flags. The proposed live authorization consumption, provider budget enforcement and real transport remain a separate implementation/review gate. Do not treat offline qualification as authorization or capability to send a real request.

Qualification at a968dcceff4018becbd60ed155ad5e38071f7303: workflow 47756641735, job 146421416843, nine tests passed. Tests cover original adapter behavior plus offline denial, wrong database refusal, environment refusal, one-attempt mock success and no-retry rate limiting. Actual live calls: zero.


## Signed approval and spending preflight implementation
The offline guard `backend/groq_live_approval.py` verifies an Ed25519 signature against a separately trusted owner public key. The signed record binds approval ID, exact commit, runner and disposable database identity, fixed fixture hash, model, one attempt, issue/expiry times, tariff verification timestamp, rate ceilings and budget. Lifetime is at most 15 minutes; tariff verification must be within 24 hours. A private 0700 owner-controlled persistent journal consumes each approval ID through exclusive file creation, 0600 receipt, file fsync and directory fsync before mock dispatch. Preserve the journal across restarts; deletion, rollback or copying to independent journals defeats replay protection. Production runner journal durability, trust-anchor provisioning and access control must be independently qualified before actual live execution.

Cost preflight uses integer microdollars, a conservative 131072 input-token bound and 1024 output-token cap. At illustrative ceilings of $0.17 and $0.36 per million input/output tokens respectively, reserve 22651 microdollars ($0.022651); proposed maximum owner budget is 50000 microdollars ($0.05). Lower budgets, stale tariff verification, changed identity, invalid signatures and replay are denied. Model listing: https://console.groq.com/docs/models ; check the actual account tariff and provider terms directly before signing, since model card and general listing may differ and tariffs can change. These are estimated token costs, not a provider billing guarantee. Provider quota and any additional fee controls still require verification. No price or budget is owner-approved by this implementation.

The signed mock wrapper consumes the approval before invoking the shared classifier with one mock attempt. Normal application flags and database guards remain unchanged. The live CLI path still explicitly refuses all execution. No private signing key is provisioned or persisted by CI; fixtures generate ephemeral test keys. Actual live transport, trust-anchor configuration, budget verification and one separately approved execution remain blocked.
