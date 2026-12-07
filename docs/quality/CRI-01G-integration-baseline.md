# CRI-01G — cumulative release candidate baseline
Disposition: HOLD. Initial integration branch pinned to main 7ad0f3b0a20307a0ddff4b70836e7c7be9ed7965; qualified PR #5 application snapshot imported as the first source increment; no release merges. Governing issue #10 and prior NCR register preserved.
| PR | Source SHA | Decision |
|---|---|---|
| #1 | 78f45bfeb3faef22418ecbaac3fc11f2e1b54655 | Compare requirements against canonical PR #5 settlement, do not import duplicate writer. |
| #3 | e924b5dabacf63da3a5bcdb0b868d5ce65d2cbd2 | Ancestor of #4; verify email functionality once. |
| #4 | 66f13ef8829f63c7c942d0d9bb2288b9448f555a | Port missing notification features, retain owner/verification/preference guards; exclude old settlement proof. |
| #5 | c01cf3dd4183114929fb07386da5604b63f7f356 | Qualified corrective baseline (4 prior exact-head workflows passed); preserve all existing financial and build protections. |
| #6 | 1a2b29475454d67747f613a3ed88ec373af6d942 | Ownership equivalent/newer on #5; verify on cumulative candidate. |
| #7 | 127d75994f278663fbccf032df299506ca6410cc | Import catalog/explicit match and CAS predicates without replacing newer accounting/refund security. |
| #8 | 5e407d3099e0d9f85cc3a2285578ea1b2a25c300 | Both exact-head workflows pass (47715222903 / 47715227027); browser consent behavior qualified; compilation logs still showed blocked DB startup attempts on older branch. Preserve newer build guards. |
| #9 | 17e64d8209d7197cf4266153cc64912fe630201f | Preserve draft; verify current exact head, manifest and readiness after other source additions; actual Atlas provisioning HOLD. |
| #11 | 54fb60e80e3ac8a8b9334d0084d823539cd909b6 | Stacked receipt/outbox slice on #5; terminal validation pending. |
## Integration gates
Review exact current heads before integrating reviewed non-duplicative patches. Require test receipts with no live provider, transaction ownership and immutable ledger/marker retention, full notification queue and recipient authorization, explicit Trade/Skill and authoritative lead pricing, database inventory/index reconciliation and fail-closed build/runtime guards. Keep the 147-module route inventory open until method-level test evidence complete. Never send historic receipts or mutate original balances to reconcile. No real Atlas initialization, merges, deployments, paid Replit execution or automation changes. Run cumulative CI, isolated acceptance and rollback only once the actual candidate exists. Independent backup and provider approval are separate owner gates. This branch contains the verified PR #5 application tree plus these integration records. Other source packages and cumulative acceptance remain pending.

## First actual application increment — 2026-12-06
PR #5 c01cf3dd is a verified descendant of pinned main (362 commits ahead, zero behind, 284 changed paths); use its exact tree, not older competing PRs, as the initial cumulative source baseline. Preserve this manifest and append NCR evidence. No merge commit or release-branch mutation. The imported source tree was previously qualified by 47615860070/47615868006/47615860061/47615860066; qualification of this new branch itself is still pending. PR #11 receipt checkpoint 75dacad passed 47716102487/47716107373/47716107335; its newer ownership candidate 663b661 is under CI and is NOT imported yet. PR #8 source behavior already exists in PR #5; verify semantic equivalence and carry forward isolated browser coverage. PR #9 database guard and PR #7 marketplace still require conflict reconciliation. No actual Atlas initialization.

## Schema and marketplace increment
Source PR #7 catalog/migration helpers and their focused regression tests imported without running migrations or replacing purchase/refund ledgers. PR #9 schema definition imported and extended for nine collections needed by corrective accounting/verification and receipt outbox. Correct session-index treatment of unassigned pre-provider intents; include skill in pricing override uniqueness. Static source coverage tests added. This is not a completed provisioner or actual staging write. Readiness and fixture integration, all dynamic references, browser/financial qualification remain open.

## Qualified payment/notification source increment
Calendar schema correction 29eb94e passed 47718119052. Import PR #11 qualified source f504923 and evidence-only efd85cf; preserve cumulative schema/catalog files, merge NCR evidence append-only. Do not import newer unqualified bff5a5c. New dedicated cumulative acceptance/rollback/receipt CI workflows only for this candidate branch, existing workflows unchanged. Results remain pending and cannot qualify missing packages.

## Provisioner integration
Previous db06d3a cumulative four workflows passed. Integrated PR #9 provisioner/fixtures/guard modules against expanded schema with shared exact manifest digest, isolated tests and explicit managed provisioning block. Both running services still require reconciliation with the new guard; no actual Atlas or original database writes.

## Qualified notification and marketplace integration
20c7460 all five workflows terminal PASS. Apply PR #11 and #13 verified source and NCR evidence; reconcile policy/core tests and expanded job/dispute recovery indexes. Six cumulative workflows require new qualification. Managed initialization remains blocked.
