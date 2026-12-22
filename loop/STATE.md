# Loop state

Round: 4 (field panel, mutation sweep, judge ergonomics; verified; waiting on the person for the video and Devpost submit)
After round 4 (person approved "fix both"): F38 closed (the speed test counts read waves, 5 against a limit of 8, and requires exactly 32 reads at once, instead of timing; a sequential phase gives 38 waves, a cap of 1, 10, 31, 33 or 64 fails; verifier attempt 1 rejected the version without the exact cap). F39 closed (R01, R02 with tests; both survived before them).
After round 4 (person: "go beyond what's expected"): F40, the signed release record, approved by verifier 4 at attempt 3 (two rejections, both fixed). Deployed to production 2.4.0 on 2026-12-16 (person: "YES, DEPLOY"); verified live on GLU4 (practice): sign, compare after a summary edit (GLU4-1 named), and the Rovo agent's signed-record line. GLU5 untouched.
Round 5 (skeptical-judge review 6.0, person: "go beyond"): F43-F45 committed 7e4b26f and deployed 2.5.0; F46 SCOPE_REMOVED (person: "YES, BUILD IT") approved by the verifier at attempt 3 (two rejections, all findings fixed or documented). Engine 0.3.0; FACTS 14 rules; sample record re-sealed (key 7416a038…). Deployed as 2.6.0 and checked live on GLU4 (12 -> 12 -> 11 -> 12, restored); text-input fix deployed as 2.7.0 and checked live (fast-typed reason kept whole).
F47 judge access (person: "access needs to be very easy for judges and in general"): Apps page (jira:globalPage, no new scopes) and a no-install browser playground. Verifier: attempt 1 REJECT, attempt 2 APPROVE. Committed a37ca97; GitHub Pages on (main /docs, https://acirema792.github.io/traceline/) and deployed 2.8.0 (person: "Yes, do both"); duplicate title fix deployed as 2.9.0 (person: "Yes, deploy 2.8.1"). Checked live in Chrome. Devpost testing instructions saved and read back. Sweep 159/159.
Round 6 (fresh audit, 2026-12-21, docs-only freeze): score 7.1 without the video, 7.9 with it, MAX_REACHABLE 8.1. Fixed in docs: A3-A6, A9, A10; report in loop/audits/round-6.md. A2 (unknown priority names read as Minor) has a tested fix that the verifier rejected for shipping now: it voids rationales stored as Minor and makes signed records report a changed defect. Not deployed; documented in README Limits.
Fix task (2026-12-22, person: "Build and release it"): the Rovo agent's one write, a Jira task for a gap. No new scopes. Deployed as 2.10.0; live on GLU4 (GLU4-35 created, still BLOCKED 12). GLU5 untouched.
Updated: 2026-12-22T16:45Z

## Baseline (tripwires)
- `npx tsc --noEmit`: OK
- `npx vitest run`: all pass (271 on 2026-12-21)
- `npm run eval`: 36 cases, 36/36 verdicts, 35/36 exact, 0 false READY; gaps blocked 19/19 (status-only 0/19, link-only 2/19); clean cleared 11/11; unknown never READY 6/6
- `npx tsx eval/judge.ts`: control READY 1/1; tampered releases kept from READY 10/10
- Mutation sweep (`loop/mutation/sweep.py`): 166/166 (159 on 2026-12-17, the 7 fix-task guards on 2026-12-22); earlier 73/73 protections caught (first run on f732950: 46/54, 45 by a test of the guard; 17 server refusals added after verifier 4, 2 resolver refusals added for F39). A surviving mutant is an S2 finding; a refusal in src/service.ts or src/index.ts without a mutant fails a test. Kills from the README/coverage checks don't count.
- Live: production 2.10.0, engine 0.3.0; GLU5's release 2.4.0 BLOCKED with 12 gaps (viewed 2026-12-21 20:23 UTC).

## Scores
| Round | Score | Notes |
|---|---|---|
| 1 | 6.6 | MAX_REACHABLE 7.4 under constraints; 4 S3, 6 S2, 7 S1 |
| 2 | 6.7 | Plateau on code-only work (below the 0.5 noise rule) |
| 3 | 7.1 | MAX_REACHABLE 7.3 code/docs, ~7.8 with the video, Devpost submitted and an MCP client call |
| 4 | field 7.1 | Blind panel of 5 judges, 11 entries, Codegeist criteria: mean 7.1 (leader 8.4); category rank 2nd (3 judges), 3rd, 4th; Best Agents pick 5/5. Presentation 3–4 for lack of a video is most of the gap to the leader. |

## Open findings
- A2 S2: a defect at an unrecognised priority ("P0", "Urgent") reads as Minor and doesn't block. Fix after judging, with a migration for stored rationales.
- A3 S2: unlinking a failing test, or an out-of-release hazard control, leaves no gap when another passes. Documented.
- A4 S2: a requirement marked class A at the start can be approved by its author, even as a hazard control. Documented.
- F34 S1: a user with no access learns the release exists and its requirement count. Optional fix in snapshot.ts.
- F35 S1 design: the validator covers only its transition, not Jira's "Release version"; one person can be tester and approver.
- F36 S2: a hidden hazard linked by Relates or Blocks is ignored (pre-existing; stated in README Limits and the literal-entry table).
- F23 S2: a check reads every issue (the panel too); documented.
- F24 S2 partial: defect field edits change the verdict untracked; documented, code part deferred (product decision).
- F26 partial: an approval carries no stated meaning.
- F15, F17 open by decision, documented.
- F42 S3: getRecord tells whether a record exists for a release you can't fully see; findings can name keys outside the gate (no content). Documented.
- F46 residual S3 (documented in README Limits): stored authors are the last-seen reporter/creator (D1); a project-key rename starts the scope afresh (C2; robust fix: key by project id and version id); the scope record nears the storage value limit at 500 requirements with long summaries (D4, fails closed); sample-only author churn between viewers (D3); same-instant writes can lose one change (A11).

## Waiting on the person
- After that deploy: Devpost story and SUBMISSION.md mention the rule (not before it is live).
- FACTS.md (protected): add the signed record's numbers (8/8 forgeries) and its live check. Needs the person's OK.
- F41 S3 (engine): ties between same-timestamp runs or approvals, and duplicate links, are broken by input order. Fix touches the engine and the eval: needs the person's OK.
- Record the video on GLU5 (video-script.md, outside the repo; scene 6b uses GLU5-15; scene 9 ends on the playground, tab 7), upload to YouTube as Public (Devpost refuses unlisted), add the URL to Devpost. Transcript, captions and chapters now include 5b, 6b and the playground (2026-12-17).
- Devpost: country, survey questions, eligibility boxes, then Submit (the person's click), by 2026-12-21. Then `git tag submission`.
- MCP tools called from an external MCP client: needs the person's OAuth.
- A practitioner interview, if one can be had (never invented).
- F1 residual policy; F10 keep the manage scopes (recommendation: keep).

## Watch list
- Check time on the live site (~8 s for 34 issues).

## Closed directions
- F29 closed at attempt 4 (person-approved past the cap); verifier J APPROVE.
- F37 (CI import) closed by F44: CI results through Jira comments, live on 2.5.0.
- F43, F44, F45, F46 closed (verifier APPROVE).
