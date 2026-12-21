# Round 6 audit (2026-12-21, commit 9e758af)

A fresh auditor that had not seen the build, working from a fresh clone. Offline checks and the public
playground only: the Jira app, Rovo and MCP were not opened, so live claims rest on the repo's records.

| Criterion | No video | With the scripted video |
|---|---|---|
| Technological Implementation | 8.5 | 8.5 |
| Design | 8 | 8 |
| Potential Impact | 8 | 8 |
| Innovation | 7 | 7 |
| Presentation | 4 | 8 |

OVERALL_SCORE=7.1 (7.9 with the video), MAX_REACHABLE=8.1. One auditor's judgement, about +/-0.5.

Passed: npm ci, 271/271 tests, eval 36/36 verdicts (35/36 exact), tamper judge 1/1 and 10/10,
forgeries 8/8; the live playground is byte-equal to docs/index.html.

| ID | Severity | Finding | Outcome |
|---|---|---|---|
| A1 | S2 | FACTS.md says the engine changed once since the first read; two later commits added rules | Open: protected file, waiting on the person |
| A2 | S2 | An open defect at an unrecognised priority name (P0, Urgent) reads as Minor: READY | Documented in Limits. A fix with failing-first tests was rejected by the verifier for now: it voids stored rationales and makes signed records report drift |
| A3 | S2 | Deleting the link to a failing test leaves no gap when another linked test passes | Documented in Limits |
| A4 | S2 | A requirement marked class A at the start can be approved by its author, even on a hazard's control | Documented in Limits |
| A5 | S1 | The submission text listed the scope-removal rule as future work | Fixed |
| A6 | S1 | The README said CI import is not built, against its own CI section | Fixed |
| A7 | S1 | The submission quoted some first-run mutation numbers but not the worst two | Fixed: only the first run and the final run are quoted |
| A8 | S1 | The video script said it "never says ready when it isn't" | Fixed: limited to the 36 cases |
| A9 | S1 | Unmarked issues and unlinked bugs in the release are ignored, and that wasn't stated | Documented in Limits |
| A10 | S1 | Small drift in test counts, versions and times | Fixed |
