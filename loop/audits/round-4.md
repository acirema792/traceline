# Round 4 (2026-12-16): field panel, mutation sweep, judge ergonomics

Base: f732950 (126 tests). Applied the Dec 2026 lessons: blind field panel, mutation sweep of protections, an offline tamper path for judges.

## Blind field panel
Method: 16 public repos that call themselves Codegeist 2026 entries were swept (GitHub, 2026-12-15); 10 were picked by a stated rule (Specialized Industries fit, a Rovo agent, and two of: install link, video, seeded demo with stated numbers, measured results). One neutral packet of about 150–220 words each, plus ours; names stripped; order shuffled. Five fresh judges, each with a different persona (Forge platform VP, Rovo developer evangelist, Forge platform engineer, regulated-industry quality lead, hostile skeptic), scored only the packets on the five Codegeist criteria (20% each). Shipped work only; no video counts as missing. The rival packets and judges' notes stay outside this public repo.

Our scores (Tech / Design / Impact / Innovation / Presentation = total):
| Judge | Scores | Total | Category rank | Best Agents pick |
|---|---|---|---|---|
| Platform VP | 9 / 7 / 8 / 7 / 3 | 6.8 | 4th | yes |
| Developer evangelist | 9 / 8 / 8 / 7 / 4 | 7.2 | 3rd | yes |
| Platform engineer | 9 / 8 / 8 / 7 / 3 | 7.0 | 2nd | yes |
| Quality lead | 9 / 8 / 9 / 7 / 4 | 7.4 | 2nd | yes |
| Hostile skeptic | 9 / 8 / 8 / 8 / 3 | 7.2 | 2nd | yes |
Mean 7.1 (field leader 8.4, next two 7.0). Noise: about ±1 per judge (shared model).

Gaps named for us: no video (5/5 judges, Presentation 3–4 against 8–9 for the leader); test results typed in the panel, no Xray or CI import (3/5); a crowded medtech traceability idea, Innovation 7 (several judges); no users or pilots (2/5).

## Mutation sweep
Protections listed in loop/protections.json; each removed alone in a scratch copy, full suite run (loop/mutation/sweep.py). Records in loop/mutation.json.
- First run, on f732950, 54 protections: 46/54 killed. Survived: E03, E14, S03, S05, S14, S17, N04, N07. E21 was killed only by the storage timing test on a busy machine; by a test of the guard: 45/54.
- Verifier 4 found two refusals in src/service.ts missing from the list (C4 reject); a search of the file found 15 more. All 17 added (S20–S36); run before their tests: 7 killed, 10 survived.
- One test per untested protection (19 in all), each labelled "(mutation XNN)", each checked fail-then-pass by the verifier.
- A test now fails if a refusal in src/service.ts has no mutant in the list.
- Kill rule tightened (C4 second reject): failures of the README/coverage checks and of the storage timing test never count as kills.
- Final run on the round-4 tree under that rule: 71/71 killed, 149 tests.
- Not covered yet: two refusals in src/index.ts (F39).

## Judge ergonomics
- eval/judge.ts: offline tamper test (clean release READY 1/1; 10 single changes kept from READY 10/10; a judge's own change by path).
- README: "Verify it yourself in 3 commands", "What isn't finished", literal entry vs Traceline, a Live-or-tested column with proof per module.
- JUDGES.md: offline path for judges without a Jira site.

## Verification (verifier 4, default REJECT)
| Change | Attempts | Verdict |
|---|---|---|
| C1 offline tamper test | 2 (misspelled path accepted) | APPROVE |
| C2 README and JUDGES.md | 2 (AI row overclaimed "no issue text"; class A exception; live evidence broader than FACTS) | APPROVE |
| C3 first mutation fixes, 9 tests | 1 | APPROVE |
| C4 mutation section, 71 protections, tripwire | 3 ("every permission check" false; "every refusal in the server code" false and the coverage test inflated kills) | APPROVE |
Global: 149 tests, tsc clean, eval unchanged (36/36 verdicts, 35/36 exact), no protected path touched, no test line removed.

## Findings opened
- F37 S1: test results typed in the panel; no CI or Xray import (panel, product scope).
- F38 S1: the storage timing test asserts wall time and fails on a busy machine.
- F39 S2: two refusals in src/index.ts have no mutant and no test.
- S3 (verifier): the coverage test matches lines, not mutant ids (S36 is reachable through S31's line).
