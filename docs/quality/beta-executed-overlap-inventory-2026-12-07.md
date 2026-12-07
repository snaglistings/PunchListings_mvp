# Executed immutable overlap and deletion inventory — Phase 12
Actual terminal successful GitHub job [146961488723](https://github.com/snaglistings/PunchListings_mvp/actions/runs/47914755993/job/146961488723). Candidate 9a499765a96f770b067c511b2b425abea1cae303; common base 7ad0f3b0a20307a0ddff4b70836e7c7be9ed7965; separate NCR c01cf3dd4183114929fb07386da5604b63f7f356. Extracted all 101 path records from the actual job log and checked against its summary. No missing path records. This is a lexical comparison of significant NCR added lines, not proof of semantic equivalence, coverage of removed behavior, or complete authorization review.

| Tree classification | Count |
|---|---:|
| candidate_only | 215 |
| identical_change | 183 |
| overlap | 101 |
| unchanged | 293 |
| NCR-only | 0 |

## All overlapping paths
| Path | NCR blob | Candidate blob | NCR lines screened | Exact lines absent | Review disposition |
|---|---|---|---:|---:|---|
| `.github/workflows/corrective-action-ci.yml` | `b08b022a08fc853a2dc82ed8fe076cdb06772a4f` | `ea29adc7b70651bc2e9975dc8b9d41f4e77c4994` | 58 | 1 | Semantic review required |
| `backend/payment_ledger.py` | `a81e4316e5a419e0091cd8e69b94bf89ab66093d` | `5817fb6a3440ea06695763560ed459e57c18de65` | 145 | 1 | Semantic review required |
| `backend/policy_access.py` | `8f99c98202f541335dbca9cc208be704f2cecfd0` | `b5290d082e0f333fe3b5296f1ee692be272e79b0` | 18 | 0 | All screened additions present; contextual review open |
| `backend/server.py` | `c0c1b3f429cbbf014ffad1bdc72a4ed5267cbdaf` | `2f6e2bb49839117a875d10be02cc59a4fda64dc6` | 145 | 8 | Semantic review required |
| `backend/tests/policy_test_support.py` | `210e1d6a9b3a0b353339c5a2b017008f76e62724` | `72a59a417210d97936314c2bfce99267afba0411` | 22 | 0 | All screened additions present; contextual review open |
| `backend/tests/test_auto_match_photos.py` | `1e8a231d90dffa43d9b30e96cb8ba4c2e2f39fe8` | `16b8356e6a8d2971390aebb7a38b072e2c326b71` | 19 | 4 | Semantic review required |
| `backend/tests/test_policy_access.py` | `bf53ecae498c3de3610ccb8368cf7152c564f4b3` | `7b19230ac41f3b72ae9e60197b890cf941963f72` | 48 | 0 | All screened additions present; contextual review open |
| `backend/tests/test_session10_features.py` | `4ca80a37c75e54701fd489480b801d6eb0ec18c1` | `bf838a3b55a031731c32c89c204fd041d366ed19` | 38 | 0 | All screened additions present; contextual review open |
| `backend/tests/test_session9_features.py` | `0adf3205b61dfc50133b25e7761d2648e4b23163` | `4dd9576087eceecae91e5626fc055243b474f615` | 32 | 1 | Semantic review required |
| `backend/tests/test_stripe_endpoint_lifecycle.py` | `29a6bfb16ca749828ce85c34712a5d0e5e2ff08e` | `5d61fb5c9883aa568e664ae1dbb80a3a747e0977` | 123 | 0 | All screened additions present; contextual review open |
| `docs/quality/NCR-2026-12-04.md` | `f8cfee2ea6afc5293cda94f93c7f5ac45bbcd535` | `7d46d42996db91a35e201d7b6f96da3725936987` | 313 | 75 | Semantic review required |
| `docs/quality/priority-22-route-inventory.md` | `e38ad0719f0a0adf223dcd7fdf38733f51ef7676` | `7157fc9efd21fa10d9a717959259cb275dc71bfc` | 172 | 0 | All screened additions present; contextual review open |
| `frontend/app/admin/dashboard/page.js` | `e60770431626e4deecea51cb3dc5967497534d85` | `084928202678826dbf960ce34427a43c4f46dae8` | 6 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/admin/referral-reconciliation/route.js` | `dc796226f9a22b5d3782b2e5bedb2c064d71c685` | `e1732aff4e4da20e4f8357291af1cf86b8218243` | 85 | 4 | Semantic review required |
| `frontend/app/api/admin/users/[id]/route.js` | `f4b3f375a69a9b7b0406559034ac8581430e2c73` | `b98c525e61ea8fcca5e875bdb92ec75eda38ad94` | 48 | 1 | Semantic review required |
| `frontend/app/api/admin/users/import/route.js` | `1425d561d1040848d29abdc25071dcdfe5ce2eb2` | `c2c477fad41affa67b504c29d94fe78d492efd51` | 13 | 2 | Semantic review required |
| `frontend/app/api/auth/forgot-password/route.js` | `9592e9efe1de0461e770133617dd0bacc95a0645` | `57c2518122c06eae98d70f0adbe2116d40cbe60b` | 17 | 1 | Semantic review required |
| `frontend/app/api/auth/login/route.js` | `075815ef48dd38c9ff2bc9c4c8adcb7b0f981b1c` | `15f64cc12992e5050423e58e9353e3d6e2aa515a` | 8 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/auth/refresh/route.js` | `6e61e853074697cd22e706ffba25aeb2633dfd49` | `cc8f844193b74bddb3d4cd9cfba7e6f203d87bec` | 3 | 2 | Semantic review required |
| `frontend/app/api/auth/reset-password/route.js` | `d57be19b4e7ddd88861c2a2c11353cc4641912b9` | `b76b2cea7fae8bc20cae97563f7dc7ac18ead731` | 14 | 2 | Semantic review required |
| `frontend/app/api/auth/signup/route.js` | `8fc84742d322e9e2715fd816a82a45cf398a346c` | `446715f25197584030e7bcc56e578cf041a709b5` | 15 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/auth/verification/route.js` | `836835792b1bcf793881704029ca158470153db6` | `2c871d640af8bb95d9d3b2af37aed2f437c0748f` | 70 | 11 | Semantic review required |
| `frontend/app/api/client/documents/route.js` | `ee53f2c6c741d5ace8c113bc89cae4c3c23c02ea` | `984e164b478b09bef8e6a84482451c53fab4e28d` | 45 | 1 | Semantic review required |
| `frontend/app/api/credits/auto-recharge/route.js` | `be571a8ba4d21c680c46061b9c05bddeee354763` | `94b40df173013559a2c6a40b4f15a56390552d00` | 19 | 5 | Semantic review required |
| `frontend/app/api/disputes/[id]/route.js` | `d20dc3a413e72382177ac1b737fa2f5435c3c1fd` | `55f120e8a1c8a11c4caa55d396bfd2c00668da78` | 13 | 3 | Semantic review required |
| `frontend/app/api/disputes/route.js` | `65b5a50f93f079154c7891de16b6e415de122fb0` | `2b982c60cec445661afaaf5c11cef59ab166abf5` | 20 | 3 | Semantic review required |
| `frontend/app/api/invoices/[id]/send/route.js` | `a439002b8ff0b0a6d54395d4cca905e209eb8087` | `a0138b0ca9f62b83cd6f70741399fd0f79cab65e` | 44 | 1 | Semantic review required |
| `frontend/app/api/jobs/[id]/route.js` | `b3f45d0297a745cba5efc62871d61cd8aa77ddf6` | `787be8e86164a2fce62cca36483a2b1957b994a7` | 28 | 21 | Semantic review required |
| `frontend/app/api/jobs/route.js` | `6d937be4220dcffa5440eca73511a3ba9eada02f` | `b79e39171f0499abdd82e46990b9f487e97490da` | 8 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/leads/[id]/request-photos/route.js` | `c7a845d565b896855eaa5001dd2a4d6e1637e8f7` | `ada35dd67122570863a9e61684ffb3d3893a0ab5` | 7 | 7 | Semantic review required |
| `frontend/app/api/leads/[id]/route.js` | `cb35627f4e5d6d5f10c3c5eb7f33a04aa97098f9` | `9d0aeaeb9ebe27e65c54a260dfd1cff41a6644bf` | 6 | 3 | Semantic review required |
| `frontend/app/api/leads/[id]/score/route.js` | `72a9c0c7c2c8bd2037b1b7ba13490267f1dd88b2` | `9ae88c647f0ac1f14318bc616dd09a27746e6c63` | 3 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/leads/[id]/verify-email/route.js` | `ee0593f97c768296a1dd8a847ed7cf44cc56819f` | `7b51d466f811a3b3c8b5c624dbc3604d2f87aae3` | 2 | 2 | Semantic review required |
| `frontend/app/api/leads/route.js` | `e09be4f3b89461e98f380ad43da09f19851749db` | `726029d0b577c945834f98895cf621da0234ead4` | 28 | 4 | Semantic review required |
| `frontend/app/api/migrate/route.js` | `e3a42c7820aade0ca411b27a73ccf9d7b92ef151` | `eb1271758754460cf6874a68f47a907937aebfd5` | 13 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/notifications/[id]/read/route.js` | `9d236987e8876afa0d3015096f994c952fa4c4a7` | `e37abb7e375ff44a0026f862602566686051c419` | 5 | 2 | Semantic review required |
| `frontend/app/api/pro/documents/deliver/route.js` | `56177f0a6ca29273a6711d0b8855fb46c3376e79` | `db860187787e6d81cc0f6c9128536f1e8352c106` | 24 | 1 | Semantic review required |
| `frontend/app/api/pros/[id]/google-reviews-import/route.js` | `cdf77e9a2c99ceaa070940c07d76a05a30aec0b7` | `aa7fcb573b5694001ec4078701e6b43ee7347e63` | 6 | 1 | Semantic review required |
| `frontend/app/api/pros/[id]/route.js` | `2c45c4c8861843afa92ebe02ca7a249124e38f52` | `31ad48b6abf211845e143c20695ed3b2db3c6896` | 18 | 7 | Semantic review required |
| `frontend/app/api/push/subscribe/route.js` | `1f73ec1c9bded3e42da24c34cab012fdb8239217` | `46d50629d864f67c1322b071a0b9e41d002c9d11` | 0 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/push/test/route.js` | `2580a1a73df95699b65d8e93e60d40d0bfdf19d5` | `734512285a2994b7039637cff3e29f7d417f1a81` | 0 | 0 | All screened additions present; contextual review open |
| `frontend/app/api/quotes/[id]/accept/route.js` | `3077e0311bb6104c6b0cc0f6321e8a8862105a51` | `a2a68ca8d2e303972ff9de00c34115b9e9841f27` | 29 | 2 | Semantic review required |
| `frontend/app/api/quotes/[id]/send/route.js` | `b416e7bd2d6a7d01e837d25c346ee88ef5b091df` | `dff3cb5f6a8645e4a43fa350390ccefd54a95b7a` | 44 | 1 | Semantic review required |
| `frontend/app/api/reviews/route.js` | `d3d9d1ee7c6b83080c0bb41e0f89ffd06b0d8756` | `c230f39392bc931c7e72017699f736d8328f2bb9` | 40 | 6 | Semantic review required |
| `frontend/app/api/schedule/appointments/[id]/route.js` | `cfe6cd5fb2512ef81339bf83450b4ff0cd9b2765` | `87c60cf6ad63c64b9e3b87ecb3945c748a88c46a` | 49 | 7 | Semantic review required |
| `frontend/app/api/schedule/appointments/route.js` | `69e498e4aca14d18be91597507359d07d6f0cbb4` | `6e513f63125ec4f0d1a4afad7cc019a9e89b185e` | 54 | 6 | Semantic review required |
| `frontend/app/api/schedule/slots/[slotId]/route.js` | `5a5b629fd18d6f25f7346dddf8a6d3a6b8a881b5` | `a218b9d78ab8654582d72bdb9d37e72d8df2fe8f` | 26 | 7 | Semantic review required |
| `frontend/app/api/schedule/slots/route.js` | `266e2389248a8559e8115222c241a96a669aadbd` | `992bdcc16c6a54389385f0acc645842f6d86a56a` | 29 | 1 | Semantic review required |
| `frontend/app/client/dashboard/page.js` | `5a435dc81ffc5bb068217d77fc56a4bc9b72a288` | `65a9e3a9dfa3834f9d8f78b2da45124373f07984` | 31 | 0 | All screened additions present; contextual review open |
| `frontend/app/page.js` | `d224c0d12c28d816d77b73f203022e509f3670c7` | `5e2895444cbe87f9a320159611dcd5b28a2c7346` | 13 | 0 | All screened additions present; contextual review open |
| `frontend/app/pro/dashboard/page.js` | `77059e908e5df95a8c1dbd407f0cfa126b18bf79` | `680df20556258808fb14115e9b92eada1939246f` | 10 | 1 | Semantic review required |
| `frontend/components/AccountVerification.js` | `d769dae0c7da4d3f99a6b509c3560a87d339eaee` | `c52f962a5aad3bdb3e38ed4075655f4177324c76` | 35 | 0 | All screened additions present; contextual review open |
| `frontend/components/AuthForm.js` | `16e8ddb001c0408fb5bd9f8dbc4fb0673ef024ed` | `dc253da6688d58601e0bbd0dd4df3ef0a3b0b63b` | 15 | 0 | All screened additions present; contextual review open |
| `frontend/components/ClientMapTab.js` | `46e9f32e234e3c094f40aea5658b8488f898a175` | `a12ad4fddf77acd9c85b701605b90886c0559b48` | 2 | 0 | All screened additions present; contextual review open |
| `frontend/components/Header.js` | `25f657a9a1fe678aeeedbef2c63ea6896124aec8` | `4cb697cfc6ba4690470004e7fad0a12ed8e4c025` | 42 | 1 | Semantic review required |
| `frontend/components/MapView.js` | `ba825181fcef76eaa32c0b27c811d26ea04ec935` | `4960f1e81c162f7c6af1dd39c3466e432fabb87b` | 3 | 0 | All screened additions present; contextual review open |
| `frontend/components/admin-dashboard/SystemStatusTab.js` | `4ceeb7fc9889c557447e113c2d3454b5b4c0de71` | `ec43e43e25df560059f4c0baa8871ba851dcabaf` | 31 | 1 | Semantic review required |
| `frontend/lib/api-helpers.js` | `61d9975f5fca2edfa41545e2830617fd507dbde5` | `7c22ae702c760cae7f04b05181d513fd8695ee2f` | 10 | 1 | Semantic review required |
| `frontend/lib/core-integrity.mjs` | `b5071bc05612b138e28a290bd71acf4816cb84e3` | `03b128b755f527f162cabe4bded7017216eb3b7d` | 49 | 11 | Semantic review required |
| `frontend/lib/document-workflow.mjs` | `0e63cf3470257e7f6416af75544afc054fa25740` | `1bdb51a2109e56dd139f65824833b105e4bd2802` | 71 | 0 | All screened additions present; contextual review open |
| `frontend/lib/email.js` | `02ef513732a1a86acbe4488029cafa70042d6f15` | `688352c3cc081cf8a9d190fde2ee2aece1082021` | 29 | 3 | Semantic review required |
| `frontend/lib/financial-discrepancies.mjs` | `16792f9da64d0be7d68ec3eaa4ffbaec5d32eccf` | `2081f452cfafddc9df409586d79af96e5ca2380c` | 242 | 0 | All screened additions present; contextual review open |
| `frontend/lib/jwt.js` | `0f0fac87e5b4ed2bc4891df94c0b8e7be4ecd0b5` | `ebf75a91e26ed625929fc6aa9ac45f9e37a89181` | 10 | 1 | Semantic review required |
| `frontend/lib/landing-media-storage.js` | `5eb4a75b1b1fbcb06ea80de6502dfddbd562400a` | `46721b9b425d118bd35f642e493410b06463e5d4` | 3 | 0 | All screened additions present; contextual review open |
| `frontend/lib/lead-purchase-ledger.mjs` | `71ee0d6b3fb070cd71cbc5e329b4348b11a4abcc` | `ee9281bce584fc99273fef2d9994582c552f8fc6` | 161 | 18 | Semantic review required |
| `frontend/lib/migrate-bootstrap.js` | `93cbde04d6470897ed4cae6fd6c95dba6f077b76` | `61df0a993a1784ceb8c315e7e76946497df72750` | 5 | 1 | Semantic review required |
| `frontend/lib/mongodb.js` | `8f2bb084d5a91aa171c3483d17e2aef4d59144fe` | `0a6b2449cca80fc89e0e60bb8a41fe3dae208dbb` | 20 | 5 | Semantic review required |
| `frontend/lib/policy-boundary.mjs` | `9bfbc8e56bf28a1d6f42febc9a884d68e32b72e9` | `654c36e968ce96f272cf1e7d931921f9a836c909` | 29 | 2 | Semantic review required |
| `frontend/lib/queue-bootstrap.js` | `1f09b2ffc9ef3d7c059ed06ecbade640aa57de84` | `e9543dd1213ccb9d093f4ac93f79600f40c400b5` | 33 | 0 | All screened additions present; contextual review open |
| `frontend/lib/referral-ledger.mjs` | `fdbf1ff6aa8915ce9f587eef249109c116bf87de` | `b518dc441811b6c0ef40340baa6432750f5aba5d` | 71 | 1 | Semantic review required |
| `frontend/lib/referral-recovery.js` | `f42fc609841539bd7e5f0af98dfe7b45e0e3935c` | `887f5adf5f3089ddc78f4837342fc300140e71cd` | 21 | 1 | Semantic review required |
| `frontend/lib/review-recovery.mjs` | `d4a05988d3912ad50dab0f4c6f552aadcfe1d919` | `54401a34104c405524cb0e2b502d81e128a89d61` | 20 | 6 | Semantic review required |
| `frontend/lib/schedule-security.mjs` | `2417c27d15d5f9cc964b36413d1fc496c7da1f3d` | `618ed76e96d1ed3ca3e698177d5e9fd9f9a1c96a` | 29 | 3 | Semantic review required |
| `frontend/middleware.js` | `aafa410b5302ed2cbfae50e49df610827f69b3ef` | `34c15ee3b56717c8116e38c92870d331d4eed2ae` | 22 | 1 | Semantic review required |
| `frontend/tests/admin-import-security.test.mjs` | `07d6706ac13ca8979e0768fc1ce21dd0ca7617b6` | `7a6b63794a58d93ab6f58571d234e6dbb9d5b06c` | 33 | 1 | Semantic review required |
| `frontend/tests/admin-security-regression.test.mjs` | `0633cd5733262ccb4487b98b8e0f59515d1e58e9` | `b825f38ba80d9d6ce52a5f4ab6d35de58922a859` | 51 | 2 | Semantic review required |
| `frontend/tests/admin-user-security.test.mjs` | `fcbe8ee6f006fbc80673b945b9c4f3bf11fdfd3f` | `a8022e05e32e8a0b08920d7120fd6c84bc84ab68` | 42 | 2 | Semantic review required |
| `frontend/tests/auth-job-transitions.test.mjs` | `72cf2af7ef5563ea2f2be58518d51c1e803741c9` | `d287cdcd6cf48b6f8906eb4e8829c9d863c655b5` | 27 | 6 | Semantic review required |
| `frontend/tests/build-isolation.test.mjs` | `20f110e51e6780930e163218c439e53b70113809` | `84298cde034b193cf965da0c9a69f85c0afbea21` | 157 | 1 | Semantic review required |
| `frontend/tests/core-endpoints.test.mjs` | `208bf72850aca106a3ec8bf214208c607c33addc` | `19ba2e2e08bd64f2b9948807b3d00dd88cb0b5cf` | 152 | 7 | Semantic review required |
| `frontend/tests/core-integrity.test.mjs` | `0f86a2880b94b78ed83d91c4c088f4e0a1a49158` | `23ccf42394a971d49a82cbab823d4223f2ebda70` | 10 | 1 | Semantic review required |
| `frontend/tests/credit-history-identity.test.mjs` | `e44df6dc2f111ce7c272ad9d37172037b1a0346e` | `3e9aa273643612a5c85d1b6c4d221a49f0517051` | 41 | 2 | Semantic review required |
| `frontend/tests/document-delivery.test.mjs` | `459a57dbca5f4ebd5a3744909cc7da9dde64fc6b` | `6ce58a15cb097df4f5b6ca675ad8d9ab86d8730c` | 134 | 1 | Semantic review required |
| `frontend/tests/document-lifecycle.test.mjs` | `b1b0c43fa6117f0735da7b0e0be0f3a1169f5a2e` | `72f16783f3ebb9334f33d46842ba74b2e6d928c9` | 146 | 2 | Semantic review required |
| `frontend/tests/email-reliability.test.mjs` | `d715bd619d462089cde1542111c15662ae150ea8` | `05475e1a36f6189f26995e6465e6d93c4273712f` | 29 | 1 | Semantic review required |
| `frontend/tests/landing-media.browser.mjs` | `ca0363e01cc4d2d16193c0d93e1c0df4efe810a9` | `1a5dbb3bf209bff11257912fd85ae442f99c9e21` | 35 | 0 | All screened additions present; contextual review open |
| `frontend/tests/legal-policy.integration.mjs` | `bd33070276c3bc9c5120b752bf19b4fc8190b9ed` | `44894b9c2fa524e6105555b8847449be57405209` | 119 | 1 | Semantic review required |
| `frontend/tests/notification-auth.test.mjs` | `c8007679c33d53f013877fafc3d068f9150a4064` | `c39b05d8c6e5891681cf60f3b6c0fa707c5a39e1` | 14 | 2 | Semantic review required |
| `frontend/tests/password-recovery.test.mjs` | `2236e0e26d9553aef65302f8d02c6c77469106ce` | `2f7dc7cc6944e0006ba3e41f06a5e85ef8413c0a` | 65 | 5 | Semantic review required |
| `frontend/tests/policy-boundary.test.mjs` | `3d6a98a8266c222689d1d626040fb11ef3d63d9a` | `444d8a6df2abecd04d2b8e8727f92579260525b2` | 37 | 0 | All screened additions present; contextual review open |
| `frontend/tests/recharge-preference-ownership.test.mjs` | `0173ca0214b4a37ac85cddd56246de4af6a9642c` | `41d8ad49c6700a00919dfbfd6085b29e97a09eb5` | 32 | 2 | Semantic review required |
| `frontend/tests/refund-runtime-staging.mjs` | `d9a74e7a49300fe7427eae3097eb1080b2b2699f` | `a52d91a1f32b885175640af2c9899d09224eecf7` | 63 | 2 | Semantic review required |
| `frontend/tests/refund-staging.mjs` | `4982aa88c80075369e2ff6471c3ac316d795ee5e` | `563774e476850dfad95c4e8300beee4228883971` | 257 | 2 | Semantic review required |
| `frontend/tests/registration-session.test.mjs` | `83f1526c384c102a7cb8addb885d45038d3acb0c` | `247a27c2cc2dfd4b914130d68db7eb8f2a99f3c5` | 39 | 4 | Semantic review required |
| `frontend/tests/review-recovery.test.mjs` | `c7b597ff29e6a4b42c5a40c5ff008f8f5ab28eeb` | `8954bb2b22599486cbb3a2e496813152b7b6a4e9` | 12 | 5 | Semantic review required |
| `frontend/tests/review-security.test.mjs` | `549de63cc760d120efcd243df6e5b5b491eb725b` | `a879eff17dea6160698a31e273f1f163c862358f` | 38 | 3 | Semantic review required |
| `frontend/tests/schedule-security.test.mjs` | `8f09c2cd6515fd3d7f7b76b3087a1f7611db39af` | `ecb8e54c780ba531570318c578d9ae8871ec2af3` | 48 | 5 | Semantic review required |
| `frontend/tests/suspended-session.test.mjs` | `c14a3f52c7531c91092e309dd227acd774754678` | `3ba64a9988fae295f309cae7c5ab08a81f718a6a` | 19 | 4 | Semantic review required |
| `scripts/run-policy-staging.sh` | `9b00d7b6bbff2c110404d183394340244e8d842d` | `976d90143e87fd79df83f419a03dd40d6a03d68d` | 84 | 2 | Semantic review required |
| `scripts/tests/test_startup_lifecycle.py` | `9beb76589099f95c7110634bc5ea2ebabc795421` | `dba3399eccc7b6959dba1a2d6084e68251fbdde9` | 130 | 1 | Semantic review required |
| `start.sh` | `2851058624f149de3a391067d310701211633748` | `2af81bd5ca464075c79147760fec5276de772631` | 171 | 1 | Semantic review required |

## Actual tracked application deletion/replace inventory
Native API route modules: 173. Direct literal user-collection delete/replace calls: 0. Broad delete/replace matches: 35. Dynamic collection aliases, indirect calls and external processes are not excluded by this lexical inventory. No account erasure feature is authorized.
| Path | Line |
|---|---:|
| `frontend/app/api/admin/industries/route.js` | 116 |
| `frontend/app/api/admin/landing-media/[id]/route.js` | 103 |
| `frontend/app/api/admin/landing-media/upload/route.js` | 63 |
| `frontend/app/api/admin/landing-media/upload/route.js` | 75 |
| `frontend/app/api/admin/landing-media/upload/route.js` | 121 |
| `frontend/app/api/admin/skills/[id]/route.js` | 71 |
| `frontend/app/api/admin/skills/[id]/route.js` | 72 |
| `frontend/app/api/cms/route.js` | 72 |
| `frontend/app/api/estimate-templates/[id]/route.js` | 28 |
| `frontend/app/api/invoices/[id]/route.js` | 93 |
| `frontend/app/api/migrate/route.js` | 95 |
| `frontend/app/api/migrate/route.js` | 151 |
| `frontend/app/api/migrate/route.js` | 157 |
| `frontend/app/api/migrate/route.js` | 244 |
| `frontend/app/api/migrate/route.js` | 313 |
| `frontend/app/api/migrate/route.js` | 332 |
| `frontend/app/api/migrate/route.js` | 374 |
| `frontend/app/api/migrate/route.js` | 614 |
| `frontend/app/api/migrate/route.js` | 640 |
| `frontend/app/api/migrate/route.js` | 641 |
| `frontend/app/api/migrate/route.js` | 642 |
| `frontend/app/api/pro/notes/[id]/route.js` | 36 |
| `frontend/app/api/pro/projects/[id]/route.js` | 46 |
| `frontend/app/api/pro/templates/[id]/route.js` | 47 |
| `frontend/app/api/pros/[id]/google-reviews-import/route.js` | 38 |
| `frontend/app/api/pros/[id]/route.js` | 159 |
| `frontend/app/api/quotes/[id]/route.js` | 93 |
| `frontend/app/api/recurring-invoices/[id]/route.js` | 34 |
| `frontend/app/api/schedule/slots/[slotId]/route.js` | 10 |
| `frontend/lib/calendar-lock.mjs` | 10 |
| `frontend/lib/google-business-oauth-handlers.mjs` | 45 |
| `frontend/lib/google-link-handlers.mjs` | 57 |
| `frontend/lib/google-oauth-state.mjs` | 39 |
| `frontend/lib/google-signup-handlers.mjs` | 41 |
| `frontend/lib/push-server.js` | 52 |

## Targeted semantic review and corrections
- Jobs route: retained client ownership, terminal-state protections, assigned-professional immutability and allowed status checks; candidate adds exact record, unique professional identity, conditional update and durable lifecycle email intent rather than direct provider dispatch. In-app notifications retained. Not a blanket workflow certification.
- Contact verification: candidate adds unique account/profile lookup, challenge binding, one-use and exact-record write predicates. Identified remaining BSON/string ID collision from String coercion, corrected at d4517dc; regression 1216a28 distinguishes two types and matching BSON identity. New code not yet terminal-qualified.
- Previous account deletion acceptance failed because MongoDB insertOne mutated the original input with its generated _id; 79f84ea uses a fresh object for first insertion and checks that replacement input has no _id. Existing deletion and replacement rejection assertions retained.
- Dedicated Groq job was blocked by general pytest integration guard before test collection; c6f0afe adds exact module allowlist and reuses dedicated mock-only environment guard. This is not permission to run arbitrary tests with relaxed isolation. ad4d673 extends concurrency to monetary bound (3 of 20 allowed at 1000 microUSD with 3500 daily cap).
- All remaining overlapping paths require semantic signoff or separately documented equivalence; no merge or production approval. No original or managed data changes.
