# Loop state

Round: 4 (field panel, mutation sweep, judge ergonomics; verified; waiting on the person for the video and Devpost submit)
Updated: 2026-12-16 UTC

## Baseline (tripwires)
- `npx tsc --noEmit`: OK
- `npx vitest run`: all pass (149 after round 4)
- `npm run eval`: 36 cases, 36/36 verdicts, 35/36 exact, 0 false READY; gaps blocked 19/19 (status-only 0/19, link-only 2/19); clean cleared 11/11; unknown never READY 6/6
- `npx tsx eval/judge.ts`: control READY 1/1; tampered releases kept from READY 10/10
- Mutation sweep (`loop/mutation/sweep.py`): 71/71 protections caught (first run on f732950: 46/54, 45 by a test of the guard; 17 server refusals added after verifier 4). A surviving mutant is an S2 finding; a refusal in service.ts without a mutant fails a test. Kills from the README/coverage checks and the timing test don't count.
- Live: production 2.3.0 (b5fab1b), GLU5 2.4.0 BLOCKED with 12 gaps (FACTS.md "Verified live"). Round 4 changed no app code, so no redeploy.

## Scores
| Round | Score | Notes |
|---|---|---|
| 1 | 6.6 | MAX_REACHABLE 7.4 under constraints; 4 S3, 6 S2, 7 S1 |
| 2 | 6.7 | Plateau on code-only work (below the 0.5 noise rule) |
| 3 | 7.1 | MAX_REACHABLE 7.3 code/docs, ~7.8 with the video, Devpost submitted and an MCP client call |
| 4 | field 7.1 | Blind panel of 5 judges, 11 entries, Codegeist criteria: mean 7.1 (leader 8.4); category rank 2nd (3 judges), 3rd, 4th; Best Agents pick 5/5. Presentation 3–4 for lack of a video is most of the gap to the leader. |

## Open findings
- F34 S1: a user with no access learns the release exists and its requirement count. Optional fix in snapshot.ts.
- F35 S1 design: the validator covers only its transition, not Jira's "Release version"; one person can be tester and approver.
- F36 S2: a hidden hazard linked by Relates or Blocks is ignored (pre-existing; stated in README Limits and the literal-entry table).
- F23 S2: a check reads every issue (the panel too); documented.
- F24 S2 partial: defect field edits change the verdict untracked; documented, code part deferred (product decision).
- F26 partial: an approval carries no stated meaning.
- F15, F17 open by decision, documented.
- F39 S2 (verifier 4): two refusals in src/index.ts (the Forge resolvers) have no mutant and no test: line 29 "Cannot read versions" and line 75 the sample-creation lock (one admin cannot drive another admin's sample creation). Mutating either leaves all tests green. Stated in the README. Next round: add both to protections.json with tests, extend the coverage test to index.ts.
- F38 S1 (test reliability): the storage timing test (speed, audit F5) asserts wall time < 300 ms and fails on a busy machine (one false kill in the first sweep, one aborted sweep baseline). Proposed: drop the wall-clock line and keep its concurrency assertions (most >= 10, <= 32), which already prove parallel reads. Changing an existing assertion needs the person.
- F37 S1 (panel, product scope): test results are typed in the panel; no Xray or CI import (named by 3/5 judges). Needs a decision: a CI webtrigger is a new authenticated surface.

## Waiting on the person
- Record the video on GLU5 (video-script.md, outside the repo), upload to YouTube as Public, add the URL to Devpost. The panel puts this first: every judge scored Presentation 3–4 without it.
- Devpost: country, survey questions, eligibility boxes, then Submit (the person's click), by 2026-12-21. Then `git tag submission`.
- MCP tools called from an external MCP client: needs the person's OAuth.
- A practitioner interview, if one can be had (never invented).
- F37: build a CI/Xray import or leave it stated as not finished.
- F38: approve replacing the timing test's wall-clock assertion.
- F1 residual policy; F10 keep the manage scopes (recommendation: keep).

## Watch list
- Check time on the live site (~8 s for 34 issues).

## Closed directions
- F29 closed at attempt 4 (person-approved past the cap); verifier J APPROVE.
