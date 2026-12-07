# Historical NCR summary — preserved prior classifications

## Original summary before December 6 reconciliation
| ID | Finding / acceptance target | Priority | Historical status | Historical evidence / remaining action |
|---|---|---|---|---|
| NCR-001 | Repository synchronization | P0 | Tested | Merge report; both histories retained |
| NCR-002 | Missing policy files | P0 | Tested | Recovered and exercised in integration report |
| NCR-003 | Runtime changes reconciliation | P0 | Tested | Single watcher retained |
| NCR-004 | Combined build validation | P0 | CI passed | Production build at 879c954; isolated staging pending |
| NCR-005 | Branch protection | P1 | Open | Owner settings unverified |
| NCR-006 | Build identifier | P2 | Implemented, validation pending | Admin System Status API and tab; deployment SHA must be supplied |
| NCR-007 | Unexpected shutdown | P0 | Investigation required | Original trigger unknown |
| NCR-008 | Mongo outage | P0 | Tested | Isolated sentinel recovery reported; original cause unknown |
| NCR-009 | Competing launchers | P0 | Tested | Handover tests reported |
| NCR-010 | Sibling shutdown on service exit | P1 | CI passed | 14 supervisor tests at 879c954; full runtime recovery pending |
| NCR-011 | Database readiness | P1 | CI passed | Readiness unit coverage at 879c954; staging probe pending |
| NCR-012 | Persistent exit diagnostics | P1 | CI passed | Supervisor regression at 879c954; retention across workspace replacement not guaranteed |
| NCR-013 | Combined recovery test | P0 | Tested | Isolated Mongo recovery reported |
| NCR-014 | Local DB production dependency | P1 | Blocked by external dependency | Managed infrastructure decision |
| NCR-015 | Malformed login JSON | P1 | Tested | Prior regression; latest suite reported |
| NCR-016 | Services error object crash | P1 | Tested | Prior regression; latest suite reported |
| NCR-017 | DB request stalls | P1 | Tested | Bounded driver configuration |
| NCR-018 | Notification outage polling | P2 | Tested | Backoff in Header; other paths need review |
| NCR-019 | Legacy authorization | P0 | Implemented, partial CI passed | Admin and template controls tested at 5737109; scheduling 735704b and tests 135c84a awaiting CI; remaining legacy audit open |
| NCR-020 | Terms signup | P0 | Tested | Policy integration report |
| NCR-021 | Privacy signup | P0 | Tested | Policy integration report |
| NCR-022 | Guidelines signup | P0 | Tested | Policy integration report |
| NCR-023 | Existing acceptance | P0 | Tested | All five roles exercised |
| NCR-024 | CMS publication | P1 | Tested | Versioning exercised |
| NCR-025 | Admin acceptance review | P1 | Tested | Browser reporting exercised |
| NCR-026 | Reacceptance | P1 | Tested | Three publications exercised |
| NCR-027 | Historical evidence | P1 | Tested | CAS concurrency regression reported |
| NCR-028 | Legal wording review | P1 | Blocked by external dependency | Business/legal review |
| NCR-029 | Policy API bypass | P0 | Tested | 144 Next routes and native boundary reviewed; new paths must be checked |
| NCR-030 | Resend rejection | P1 | Blocked by external dependency | Actual rejection details needed |
| NCR-031 | Domain authorization | P1 | Blocked by external dependency | Resend console evidence |
| NCR-032 | API key permissions | P1 | Blocked by external dependency | Provider evidence |
| NCR-033 | Homeowner email | P1 | Open | Real delivery and code confirmation |
| NCR-034 | Professional email | P1 | Open | Real delivery and code confirmation |
| NCR-035 | Email diagnostics | P2 | CI passed | Email reliability regression at 879c954; actual delivery unverified |
| NCR-036 | Password reset | P1 | CI passed | Password recovery regressions at 879c954; live inbox test pending |
| NCR-037 | Twilio sender | P1 | Open — deferred by owner | Runtime config unverified; live SMS release gate remains |
| NCR-038 | SMS 503 | P1 | Open — deferred by owner | Provider code and registration needed; live SMS release gate remains |
| NCR-039 | A2P approval | P1 | Open — deferred by owner | Twilio approval; live SMS release gate remains |
| NCR-040 | Sender campaign association | P1 | Open — deferred by owner | Twilio console evidence; live SMS release gate remains |
| NCR-041 | Homeowner SMS | P1 | Open — deferred by owner | Live delivery and code confirmation; live SMS release gate remains |
| NCR-042 | Professional SMS | P1 | Open — deferred by owner | Live delivery and code confirmation; live SMS release gate remains |
| NCR-043 | HomePro score | P2 | Open — deferred by owner | End-to-end test; live SMS release gate remains |
| NCR-044 | SMS diagnostics | P2 | Open — deferred by owner | Provider code redacted; live SMS release gate remains |
| NCR-045 | SMS opt-in | P1 | Open — deferred by owner | Separate unchecked consent; live SMS release gate remains |
| NCR-046 | SMS consent evidence | P1 | Open — deferred by owner | Destination/version/timestamp; live SMS release gate remains |
| NCR-047 | SMS terms disclosure | P1 | Open — deferred by owner | CMS publication review; live SMS release gate remains |
| NCR-048 | SMS privacy disclosure | P1 | Open — deferred by owner | CMS publication review; live SMS release gate remains |
| NCR-049 | STOP handling | P1 | Open — deferred by owner | Provider configuration and signed callback; live SMS release gate remains |
| NCR-050 | HELP handling | P1 | Open — deferred by owner | Provider configuration; live SMS release gate remains |
| NCR-051 | Campaign accuracy | P1 | Open — deferred by owner | Match actual sending scope; live SMS release gate remains |
| NCR-052 | Opt-in screenshot | P1 | Open — deferred by owner | Browser evidence; live SMS release gate remains |
| NCR-053 | Brand classification | P1 | Open — deferred by owner | Business registration; live SMS release gate remains |
| NCR-054 | Manifest 404 | P2 | CI passed | Manifest regression and build at 879c954; browser retest pending |
| NCR-055 | Dev recompilation | P2 | Investigation required | Memory threshold restart reported |
| NCR-056 | Chunk loading | P2 | Open | Production browser retest |
| NCR-057 | Duplicate polling | P2 | Investigation required | Multiple requests not proof of duplicates |
| NCR-058 | Browserslist | P3 | Open | Routine dependency maintenance |
| NCR-059 | Production runtime build | P1 | Tested | Baseline build and staging report |
| NCR-060 | Homeowner verification | P1 | Open | Live provider acceptance |
| NCR-061 | Professional verification | P1 | Open | Live provider acceptance |
| NCR-062 | Estimate delivery | P1 | Open | Live workflow |
| NCR-063 | Revision workflow | P1 | CI passed | Document lifecycle and amount validation at 879c954; staging pending |
| NCR-064 | Estimate approval | P1 | Open | Live workflow |
| NCR-065 | Invoice conversion | P1 | CI passed | Conversion regression at 879c954; staging pending |
| NCR-066 | Invoice delivery PDF payment status | P1 | CI passed | Batch and recurring validation regression at 879c954; staging pending |
| NCR-067 | Cross-account documents | P0 | CI passed | Document privacy and ownership regression at 879c954; record-level audit incomplete |
| NCR-068 | Frontend suite | P0 | Verified on a2d571a | 154 passed, zero failures/skips; 47464821221 |
| NCR-069 | Backend suite | P0 | Verified on a2d571a | 70 passed; 47464821212 |
| NCR-070 | Production build | P0 | Verified on a2d571a; font correction pending | Prior intermittent next/font error; new system typography requires validation |
| NCR-071 | Isolated staging | P0 | Verified on a2d571a | All five components exit zero |
| NCR-072 | Recovery integration | P0 | Verified isolated on 7beb663 | Actual supervisor independently restarted real services; Mongo outage and fixture preservation passed; production infrastructure separate |
| NCR-073 | Browser acceptance | P0 | Verified on a2d571a | Policy and media browser passed |
| NCR-074 | Final review | P0 | Open | No approval |
| NCR-075 | Rollback | P1 | Isolated fixture exercise verified | 47464821305; production backup restore remains open |
