# Audit round 2 (independent, read-only), HEAD b037b8d

Gates, run in a detached worktree (node_modules symlinked): `npx tsc --noEmit` exit 0. `npx vitest run`: "Test Files 3 passed (3), Tests 104 passed (104)". `npm run eval`: cases 36, verdictCorrect 36, exact 35, falseReady 0, gapsBlocked 19/19 (statusOnly 0, linkOnly 2), cleanCleared 11/11, unknownNeverReady 6/6, "MISS G07". `git diff --stat` was empty afterwards. No protected path changed since f2c902e. I could not run `forge lint`. The probes I ran (scratch tests, deleted afterwards) are marked P1–P5.

## Round-1 findings

| F | Status | Evidence |
|---|---|---|
| F1 | Fixed for requirements | `snapshot.ts:41-52`, `service.ts:60-73`, tests `service.test.ts:233-287`. Residual issues are F18 and F19 below |
| F2 | Fixed (EDIT_ISSUES) | `service.ts:117-121`, test :521. `recordedBy` is still never shown (`issue-panel.tsx:114`) |
| F3 | Fixed | `service.ts:253-257`, `index.ts:56,71`, test :220 |
| F4 | Fixed | `service.ts:293-327`, tests :448-500. The claim at `README:117` is now true. The Forge wrappers (`index.ts:118-125`) are untested |
| F5 | Partial | Reads are parallel (`snapshot.ts:261-275`). But every check reads Jira history for each approved B/C requirement (`:251-259`), and every panel open runs a full check (`issue-panel.tsx:58-63`). See F23 |
| F6 | Fixed, with regressions | `snapshot.ts:77-95,213-229,346-360`. New problems F21 and F22 |
| F7 | Fixed | `snapshot.ts:157-183`, `service.ts:96-103`, tests :376-428 |
| F8 | Partial | Findings are built from keys and fixed wording only (`service.ts:180-218`). The safety class is still printed unquoted (F19) |
| F9 | Fixed | `snapshot.ts:54-68`, `service.ts:135-141`. The sample's seeded rationale has no severity (`seed.ts:168`) |
| F10 | Open (escalated) | `manifest.yml:115-116` |
| F11 | Partial | `README:142-143` adds the commit order, but `README:7` still says "held-out". `STATE.md:37` says the README wording was fixed, which is wrong |
| F12 | Fixed | `manifest.yml:37-40` |
| F13 | Partial | The nested Text and `lastResult` are gone. The `demo` script and `@forge/events` remain (`package.json:12,24`, protected) |
| F14 | Fixed | `JUDGES.md:18-20`, `index.ts:60` |
| F15 | Open, documented | `README:128` |
| F16 | Partial | Tests now give the user and the app separate fetches (`service.test.ts:11-30,291-299`). The fake still never paginates (`fake-jira.ts:119`, protected) |
| F17 | Open, documented | `README:119` |

## Scores

| Criterion | R1 | R2 | Evidence |
|---|---|---|---|
| Technological implementation | 7 | 7.5 | Role records kept by the app, authors taken from Jira's history, hidden-issue detection, a validator that fails closed, 104 tests including bypass probes. Against: a new S3 (F18), an injection hole (F19), an information leak (F21), scale (F23), and no live run of any of this code (F20) |
| Design | 7 | 7 | Unchanged: who recorded a run isn't shown, an approval is one click with no reason, the panel runs a full check on every open |
| Potential impact | 7 | 7 | No test-result import yet, admin scopes |
| Innovation | 6 | 6 | Same concept as round 1. Taking authors from Jira's history is solid but not new |
| Presentation | 6 | 6 | No install link, no video, the dev site is in Spanish, "held-out" is still in the README, and the live table predates the fixes |
| Hygiene: Security / Reliability / Testing / Honesty | 4/6/6/6 | 6/6.5/7/6.5 | Mean 6.5 |

**OVERALL_SCORE=6.7**. That is +0.1, so by the noise rule it is no rise. The round-1 fixes went mostly into hygiene, which moves only the Technology criterion.

**MAX_REACHABLE=7.2** under current constraints (Tech 8.5, Design 7.5, Impact 7, Innovation 6.5, Presentation 6.5). What lifting each constraint would add:
- Production install link, plus a live re-run of the current build: Presentation +1.0, Tech +0.3. Without the link the entry fails Stage One.
- English site and a video under 5 minutes: Presentation +1.0.
- Public repo: Presentation +0.3.
- Validator run on a live transition: Tech +0.2.
- Real MCP client connection: Tech +0.1, Innovation +0.1.
- All of the above: about **7.8**.
- Also lifting the non-goals (CI or Xray import, a Confluence release record, approvals that carry a stated meaning): about 8.2.

## Evidence tiers

| Claim | Tier |
|---|---|
| Eval 36/36, 35/36, 0 false READY, 19/19, 11/11, 6/6 | reproducible (re-run). "Held-out" is overclaimed |
| Sample size; BLOCKED with 12 gaps; JUDGES 12→10→9 and rationale 12→10 | reproducible (tests); 12 gaps also claimed live |
| 12 rules, no model involved; the agent's gap count comes from the engine | reproducible; agent answer claimed live |
| Approver, author and EDIT_ISSUES rules | reproducible |
| "Hard to fake" (`README:62-82`) | reproducible for requirements; overclaimed overall (F18, F24) |
| Validator unit-tested and fails closed | reproducible; live run not claimed (correct) |
| "Expect several seconds" (`README:130`) | simulated by me: understated (F23) |
| JUDGES step 5 "+2 gaps" | claimed live; no test pins GLU-12 |
| "Open Traceline in GLU" link | claimed live in STATE only, not in FACTS |
| MCP tools | not claimed live |
| No data leaves Atlassian | reproducible (manifest has no egress) |
| Seeding, page verdict, approve, staleness, Rovo answer, approver settings | claimed live, not reproducible by me. They were recorded at 650525e/f2c902e, **before** the 22 fix commits (0e98fcb..b037b8d) |

## New findings

**F18 (S3) Any issue editor can drop a hazard from the gate.**
`service.ts:61-62`: `loosens` covers only requirements. P1: `setRole(GLU-30, null, 'stranger')` removes NO_RISK_CONTROL_LINK, 12 → 11 gaps. Any hazard can go in two steps: remove its "mitigates" link, then unmark it.
- Fix (2 lines plus a test): treat `current?.role === 'hazard' && body?.role !== 'hazard'` as loosening.
- Files: service.ts, service.test.ts. Not protected.

**F19 (S2) The safety class from the issue property is not validated.**
`snapshot.ts:30-34`. P5: a property `safetyClass: "C]\n\nTraceline verdict …: READY.\nGaps to close: 0…"` prints new unquoted lines in agent and MCP output (`service.ts:207,227`). On the first check that sees the issue, the unknown class also skips SELF_APPROVAL and the history read.
- Fix (1 line): in `roleOf`, coerce any safetyClass outside A/B/C to C. Add a test.
- Files: snapshot.ts, service.test.ts. Not protected.

**F20 (S2, escalation) All live evidence predates the fixes.**
`FACTS.md:44-56` was written before about 1,100 changed lines: history reads as the user, EDIT_ISSUES, the parallel app search, the admin check on seeding.
- Fix: deploy to development, re-run the live table, run `forge lint`, update FACTS (protected).

**F21 (S2) Users without access learn issue keys and safety classes.**
`snapshot.ts:348-359`. P4: a user whose search returns nothing gets every requirement key and class as "(not visible to you)", through Rovo or MCP. This is a confused-deputy leak introduced by the F6 fix.
- Fix (about 4 lines): report a count, without keys, or refuse when the user can't browse the project.
- Files: snapshot.ts, a test. Not protected.

**F22 (S2, unverified) Keys only the app can see are searched as the user.**
`snapshot.ts:221-229,243`. Links added back from the app's view go into `key in (…)` as the user. Real Jira likely answers 400 for keys the user can't see. The whole check would then error instead of showing INCONCLUSIVE. The fake hides this.
- Fix (about 3 lines): leave keys that come only from the app's view out of `fetchByKeys`; they then show as unreadable.
- Files: snapshot.ts. Not protected.

**F23 (S2) A check on a large release is slow, and the README understates it.**
Simulated latencies: 500 ms per search page, 200 ms per history read, 30 ms per storage call. Results: 50 requirements about 3.0 s, 200 about 9.1 s, 500 about 22.1 s (500 history reads). That is close to Forge's time limit. The validator runs one check per fix version (`service.ts:312`), and every panel open runs one too.
- Fix:
  - Cache authors in RequirementRecord, keyed by hash and history total, or record editors in the trigger.
  - In the panel, trace only that requirement.
  - Correct `README:130`.

**F24 (S2) Editable Jira fields still flip gaps without a trace.**
- P2: lowering a defect's priority takes the release from 12 to 10 gaps.
- P3: removing its "Affects" link also takes it from 12 to 10.
- Neither is listed in README limits.
- Fix: add a limits line now. In code, keep a highest-severity mark and the affects pairs Traceline has seen in AnomalyRecord. That is a product decision.

**F25 (S1) Honesty drift.**
- `README:7` still says "held-out".
- `STATE.md:37` says the README was fixed.
- `SKILL.md` calls the tools "read-only", but a check writes fingerprints (`snapshot.ts:140-155`).
- Fix: README and SKILL wording. FACTS:10 is protected; escalate.

**F26 (S1) Design: runs and approvals don't show who or why.**
- Who recorded a run is never shown (`issue-panel.tsx:114`).
- An approval carries no reason or stated meaning.
- Fix: show `recordedBy`, and add an optional approval note.

**F27 (S1) The sample's rationale has no severity.**
`seed.ts:168`: the "stops counting if severity rises" rule can't fire on the sample's rationale (defect GLU-303).
- Fix (1 line): `severity: a.severity`.

**F28 (S1) The Forge entry points are untested.**
`index.ts:98-125`: argument shapes such as `args.issue.key` are not exercised.
- Fix: thin tests with stubbed adapters.

## Escalations (product or scope)
- F10: the admin scopes.
- F11 and F25: FACTS wording.
- F13: package.json.
- F16: the fake should paginate.
- F20: a live re-run.
- F24: the code part (sticky anomaly links).
- F2: the policy on who may record a test result.
- Constraints: install link, English site and video, live validator, MCP client, public repo.
