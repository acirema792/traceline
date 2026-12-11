# Loop state

Round: 3 (audit done; F29–F33 fixed and verified; waiting on the person for the video and Devpost submit)
Updated: 2026-12-11 21:30 UTC

## Baseline (tripwires)
- `npx tsc --noEmit`: OK
- `npx vitest run`: all pass (126 after F33)
- `npm run eval`: 36 cases, 36/36 verdicts, 35/36 exact, 0 false READY; gaps blocked 19/19 (status-only 0/19, link-only 2/19); clean cleared 11/11; unknown never READY 6/6
- Live: production 2.3.0 (b5fab1b), GLU5 2.4.0 BLOCKED with 12 gaps (FACTS.md "Verified live")

## Scores
| Round | Score | Notes |
|---|---|---|
| 1 | 6.6 | MAX_REACHABLE 7.4 under constraints; 4 S3, 6 S2, 7 S1 |
| 2 | 6.7 | Plateau on code-only work (below the 0.5 noise rule) |
| 3 | 7.1 | MAX_REACHABLE 7.3 code/docs, ~7.8 with the video, Devpost submitted and an MCP client call |

## Open findings (details in loop/audits/round-3.md)
- F34 S1: a user with no access learns the release exists and its requirement count (no keys or summaries). Optional fix in snapshot.ts.
- F35 S1 design: the validator covers only its transition, not Jira's "Release version"; one person can be tester and approver.
- F36 S2: a hidden hazard linked by Relates or Blocks is ignored (pre-existing; stated in README Limits).
- F23 S2: a check reads every issue (the panel too); documented.
- F24 S2 partial: edits to defect fields (close, priority, "affects" link) change the verdict untracked; documented, code part deferred (product decision).
- F26 partial: who recorded a run is shown; an approval still carries no stated meaning.
- F15, F17 open by decision, documented (config keyed by project key; test-text edits don't stale a pass).

## Waiting on the person
- Record the video on GLU5 (video-script.md, outside the repo), upload to YouTube as Public, add the URL to Devpost.
- Devpost: country, survey questions, eligibility boxes, then Submit (the person's click), by 2026-12-21.
- MCP tools called from an external MCP client: needs the person's OAuth.
- F1 residual policy (S2, fail-safe): legacy property-only roles; see README Limits.
- F10: manage:jira-project / manage:jira-configuration kept for the one-click sample (protected manifest). Recommendation: keep.

## Watch list
- Check time on the live site (~8 s for 34 issues).

## Closed directions
- F29 closed at attempt 4 (person-approved past the cap); verifier J APPROVE.
