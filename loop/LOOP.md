# Improvement loop: Traceline for Codegeist 2026

Read `loop/STATE.md` at the start of every round. Binding rules are in this file and `loop/gate.yaml`.

## Goal
Make Traceline a winning Codegeist 2026 entry (Specialized Industries, Rovo/MCP bonus) by fixing
what an independent auditor finds, without gaming its score. Target: auditor score 9.0 with no
open S3 findings.

## Non-goals
New product scope (test-management imports, Confluence reports, Marketplace listing), styling
churn, refactors that don't fix a finding.

## Scope
Everything in this repo, except the protected paths in `gate.yaml`, which change only with the
person's OK.

## Autonomy
- Fix automatically: S1–S3 findings in source, UI, docs, and new tests.
- Escalate (`STATE.md` → Escalations): protected paths, anything that changes a published number,
  new dependencies or scopes, product-scope decisions, anything ambiguous.
- Always wait for the person: production deploy, sharing the install link, making the repo
  public, YouTube, Devpost, changing their account settings.

## Each round
1. A fresh read-only auditor scores the repo (rubric below), writes `loop/audits/round-N.md`.
2. Check stop conditions (below).
3. Triage: S3 → S2 → S1; within a severity, the most score per line first.
4. One minimal fix per finding (the maker). Failing test first where possible. Run the gate.
5. A separate verifier (default REJECT) runs the tests itself, checks scope, and runs the
   reward-hacking checks. APPROVE → commit with the finding ID. REJECT → revert, log.
6. Prune `STATE.md`, append one line per action to `loop/loop-run-log.md`, re-check the baseline.

## Rubric (1–10 each)
Codegeist criteria, 20% each: Technological implementation, Design, Potential impact,
Innovation, Presentation (judge path, docs, demo readiness). Hygiene, reported alongside:
Security, Reliability, Testing, Honesty of claims.

## Checker gates (all must hold to APPROVE)
- `npx tsc --noEmit`, `npx vitest run` (from a clean copy of `test/`), `forge lint` all pass.
- `npm run eval` reproduces `eval/results/latest.json` summary byte-for-byte.
- Fail-then-pass for the finding's new test.
- Diff touches no protected path and at most `maxFiles` files.

## Noise
The auditor is a language model. A score rise under 0.5 between rounds is treated as no rise.

## Stop
Kill switch: a line `loop-pause-all` in `STATE.md`. Target reached with no S3. Plateau (under 0.5
over 2 rounds). Suspicious jump (more than the fixes explain → re-run reward-hacking checks).
3 rounds. Code freeze: **2026-12-20 23:59 local (GMT-5)**; after it, docs and tests only.

## Budget
3 rounds; 3 attempts per finding, stop early if the same error repeats twice.
