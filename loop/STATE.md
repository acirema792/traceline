# Loop state

Round: 4 (field panel, mutation sweep, judge ergonomics; verified; waiting on the person for the video and Devpost submit)
After round 4 (person approved "fix both"): F38 closed (the speed test counts read waves, 5 against a limit of 8, and requires exactly 32 reads at once, instead of timing; a sequential phase gives 38 waves, a cap of 1, 10, 31, 33 or 64 fails; verifier attempt 1 rejected the version without the exact cap). F39 closed (R01, R02 with tests; both survived before them).
After round 4 (person: "go beyond what's expected"): F40, the signed release record, approved by verifier 4 at attempt 3 (two rejections, both fixed). Deployed to production 2.4.0 on 2026-12-16 (person: "YES, DEPLOY"); verified live on GLU4 (practice): sign, compare after a summary edit (GLU4-1 named), and the Rovo agent's signed-record line. GLU5 untouched.
Updated: 2026-12-16 UTC

## Baseline (tripwires)
- `npx tsc --noEmit`: OK
- `npx vitest run`: all pass (151 after the F38/F39 fixes)
- `npm run eval`: 36 cases, 36/36 verdicts, 35/36 exact, 0 false READY; gaps blocked 19/19 (status-only 0/19, link-only 2/19); clean cleared 11/11; unknown never READY 6/6
- `npx tsx eval/judge.ts`: control READY 1/1; tampered releases kept from READY 10/10
- Mutation sweep (`loop/mutation/sweep.py`): 73/73 protections caught (first run on f732950: 46/54, 45 by a test of the guard; 17 server refusals added after verifier 4, 2 resolver refusals added for F39). A surviving mutant is an S2 finding; a refusal in src/service.ts or src/index.ts without a mutant fails a test. Kills from the README/coverage checks don't count.
- Live: production 2.4.0 (c447e94, signed record), GLU5 2.4.0 BLOCKED with 12 gaps (FACTS.md "Verified live").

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
- F42 S3: getRecord tells whether a record exists for a release you can't fully see; findings can name keys outside the gate (no content). Documented.
- F37 S1 (panel, product scope): test results are typed in the panel; no Xray or CI import (named by 3/5 judges). Needs a decision: a CI webtrigger is a new authenticated surface.

## Waiting on the person
- Round 5 (skeptical-judge review, 6.0): F43 approval-before-verification needs (a) FACTS.md "13 rules decide", (b) ENGINE_VERSION 0.1.0 -> 0.2.0 with `npm run eval` rewriting eval/results (same 36/35), (c) re-sealing eval/records/sample-record.json with a new throwaway key (key id changes in README/JUDGES/verify-record.ts). F44 (CI result comments) and F45 (records never deleted) approved by the verifier. Sweep 125/125. Not committed (main would be red without (a)); not deployed.
- After deploy: live check of the comment trigger on GLU4, including the EDIT_ISSUES permission search as the app.
- FACTS.md (protected): add the signed record's numbers (8/8 forgeries, 105/105 protections) and its live check. Needs the person's OK.
- F41 S3 (engine): ties between same-timestamp runs or approvals, and duplicate links, are broken by input order, so a signed verdict can differ from the live page. Fix touches the engine and must be re-measured on the eval (protected): needs the person's OK.
- Record the video on GLU5 (video-script.md, outside the repo), upload to YouTube as Public, add the URL to Devpost. The panel puts this first: every judge scored Presentation 3–4 without it.
- Devpost: country, survey questions, eligibility boxes, then Submit (the person's click), by 2026-12-21. Then `git tag submission`.
- MCP tools called from an external MCP client: needs the person's OAuth.
- A practitioner interview, if one can be had (never invented).
- F37: build a CI/Xray import or leave it stated as not finished.
- F1 residual policy; F10 keep the manage scopes (recommendation: keep).

## Watch list
- Check time on the live site (~8 s for 34 issues).

## Closed directions
- F29 closed at attempt 4 (person-approved past the cap); verifier J APPROVE.
