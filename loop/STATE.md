# Loop state

Round: 1 (audit done, fixing)
Updated: 2026-12-11 00:56 UTC

## Baseline (commit f2c902e)
- `npx tsc --noEmit`: OK
- `npx vitest run`: 74 passed
- `forge lint`: no issues
- `npm run eval`: 36 cases, 36/36 verdicts, 35/36 exact, 0 false READY; gaps blocked 19/19 (status-only 0/19, link-only 2/19); clean cleared 11/11; unknown never READY 6/6
- Live (dev site, development build): sample creation, verdict, approve, edit → stale, Rovo agent, approvers: all verified (FACTS.md)

## Scores
| Round | Score | Notes |
|---|---|---|
| 1 | 6.6 (hygiene 5.5) | MAX_REACHABLE 7.4 under constraints; 4 S3, 6 S2, 7 S1 |

## Open findings (round 1; details in loop/audits/round-1.md)
- F1 S3 role/class in editable issue property → fix: app-owned role record
- F2 S3 recordRun has no permission check → fix: EDIT_ISSUES on the test
- F3 S3 seeding as app for any user → fix: require Jira admin
- F4 S3 validator/trigger untested; README claims a unit test → fix: move to service, test
- F5 S2 sequential calls, slow → parallelize
- F6 S2 truncated search / hidden issues can give READY → INCONCLUSIVE
- F7 S2 author = reporter only → creator, reporter and text editors
- F8 S2 summaries injected into agent text → quote and mark as data
- F9 S2 rationale only on "Bug"; never expires on severity rise
- F12, F14, F11(README part), F13(Text nesting) S1: fix
- F15, F17 S1: deferred (note in README limits)
- Verifier round 1: APPROVE F3, F4, F6, F9, F5. Attempt 2: APPROVE F7, F8, F5 cap; REJECT F1 (property still trusted), README. F1 attempt 3 APPROVED (verifier D), with version quoting and README. Round 1 closed: every finding verified or escalated.
- F12 team-managed URL: no change needed (the sample is always a company-managed software project; "Open Traceline in GLU2" verified live).

## Round 2 (2026-12-11)
- Audit: OVERALL 6.7 (R1 6.6). Under the 0.5 noise rule: plateau for code-only work. MAX_REACHABLE 7.2 under constraints; ~7.8 with the person's steps (install link, English video, public repo, live validator, MCP client).
- Person approved (2026-12-11): production + install link, public repo, Devpost draft, English Jira, validator on GLU3, escalations F11/F13/F16/F2 (tester list), video in their own voice.
- Done: repo public (github.com/acirema792/traceline), production shared, validator + page + Rovo verified live on current build.
- F2 attempt 2 and search limit: APPROVED (verifier F). Residual S3: page cap can trip before the issue cap at page size ≤4; testerIds that isn't a list saves as empty.
- Open: F23 (cache authors, panel traces one requirement) and F24 code part deferred; MCP from a real client not tried.

## Round 3 (2026-12-11)
- Audit 7.1 (R2 6.7; +0.4, below the 0.5 noise rule). MAX_REACHABLE 7.3 code/docs, ~7.8 with the video and an MCP client.
- F29 (S2) fixed in attempt 4 (person approved a 4th try after 3 rejections); verifier J APPROVE.
- Open: F30 FACTS contradictions (protected, needs OK), F31 overclaims, F32 stale STATE/baselines comment, F33 entry points untested, F34 count leak, F35 validator scope; new F36 (hidden Relates/Blocks-linked hazard ignored, pre-existing, documented).

## Escalations (for the person)
- F1 residual (cap reached, S2, fail-safe): issues marked only via the property before F1, or via the API, are held as class C requirements once seen, even if later re-marked as tests through the property. Fix would be a one-time migration writing role records from current properties; needs a decision on which side to trust. Documented in README limits.
- F2 policy: who may record a test result. Now: anyone Jira lets edit the test (EDIT_ISSUES). Alternative: a named tester list per project, or not counting runs recorded by an author of the requirement. Recommendation: keep EDIT_ISSUES and show who recorded each run.
- F10: manage:jira-project / manage:jira-configuration exist only for the sample (protected manifest permissions). Recommendation: keep (the one-click sample is the judge path), documented in JUDGES.md.
- F11: FACTS.md wording "held-out" (protected). README wording fixed; FACTS needs the OK.
- F13: package.json has a dead `demo` script and unused @forge/events (protected).
- F16: fake Jira never paginates, one fetch for user and app (protected test machinery).
- Constraint: the development site's UI is in Spanish; the video must be in English. Needs the person's account language switched, or a fresh English site.
- Constraint: no installation link yet. Needs a production deploy and "Start sharing" in the developer console (the person's OK).
- Constraint: the workflow validator has not run on a live transition. Needs the person's OK to add it to the sample project's workflow.
- Constraint: MCP tools not yet called from an external MCP client. Needs the person to connect one (their OAuth).

## Watch list
- Check time on the live site (~8 s for 34 issues).

## Closed directions
(none)
