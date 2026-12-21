# Facts: every claim Traceline makes, and its source

[test/facts.test.ts](test/facts.test.ts) fails if the README drifts from these sources.

Evidence tiers: **reproducible** (a script or test in this repo), **verified live** (seen on a
Jira Cloud developer site, recorded below), **not claimed**.

| # | Claim | Source | Tier |
|---|---|---|---|
| F1 | 36 pre-registered cases: 36/36 correct verdicts, 35/36 exact (verdict and every rule), 0 false READY | `eval/results/latest.json` → `summary`; `npm run eval` | reproducible |
| F2 | Planted gaps blocked: Traceline 19/19, "requirements and tests all Done" 0/19, "every requirement has a test link" 2/19 | same, `gapsBlocked` | reproducible |
| F3 | Clean and look-alike releases cleared: 11/11 | same, `cleanCleared` | reproducible |
| F4 | Missing-information cases never called READY: Traceline 6/6, baselines 0/6 and 2/6 | same, `unknownNeverReady` | reproducible |
| F5 | The one miss, G07, is an error in the case, not the engine (below) | `eval/cases.json` G07 | reproducible |
| F6 | The cases were committed before the runner and its first results, and never edited | `git log --diff-filter=A -- eval/cases.json eval/run.ts` (below) | reproducible |
| F7 | The GlucoDose sample has 12 requirements, 12 tests, 6 hazards and 4 defects (34 issues) | `src/sample/glucodose.ts`; `test/service.test.ts` | reproducible |
| F8 | In the sample's release 2.4.0, every requirement and test is Done and every requirement has a test linked, yet it is BLOCKED with 12 gaps to close | `test/service.test.ts` ("states the same gap count…", "reproduces every expected verdict…") | reproducible, and verified live |
| F9 | 14 rules decide; none involves a language model | `RuleId` in `src/engine/types.ts`; `src/engine/evaluate.ts` imports nothing but types | reproducible |
| F10 | The Rovo agent's gap count is the engine's, not the model's | `reportText` in `src/service.ts` states `Gaps to close: N`; prompt forbids counting | reproducible (text), verified live (agent) |
| F11 | Only approvers can approve; authors can't approve their own class B or C requirement; only project or Jira admins can name approvers | `src/service.ts`; `test/service.test.ts` "rules enforced on the server", "project settings" | reproducible |

Not claimed: regulatory certification of any kind, accuracy on real customer data, test
execution (Traceline records results, it doesn't run tests).

## F5: the miss

G07 ("Requirement edited after its test passed") expected `APPROVAL_STALE` as well as
`STALE_VERIFICATION`. In the case's own data the approval is dated *after* the edit, so the
approval is current and the engine is right not to flag it. The case is left as committed, and the
miss stays in the table, because editing a pre-registered case after seeing the result would make the
set development data.

## F6: commit order

```
c74a04e 2026-12-10T18:48:56-05:00  eval/cases.json added (36 cases, expected outcomes)
3bb8b91 2026-12-10T18:49:34-05:00  eval/run.ts and eval/results/latest.* added (first read)
```

Check it with `git log --diff-filter=A --format='%h %cI' -- eval/cases.json eval/run.ts`. (Hashes
changed on 2026-12-11 when the commit email was set to a GitHub no-reply address before
publishing; the dates and contents did not.)

The engine (`src/engine/evaluate.ts`) has three commits since the first read, and two of them added
a rule:

- 9789c79 (2026-12-10) appended `gapsToClose`, a count used for display.
- 7e4b26f (2026-12-16, engine 0.2.0) added `APPROVED_BEFORE_VERIFIED`.
- 8590d80 (2026-12-16, engine 0.3.0) added `SCOPE_REMOVED`.

The cases were never edited after they were committed (`git log -- eval/cases.json` shows one
commit). The results committed with each new rule have the same scores as the first read.

## Verified live

Production environment, installed on a Jira Cloud developer site from the judges' installation
link (the development install was removed first), site in English:

| What | Build | When (UTC) | Result |
|---|---|---|---|
| Install from the installation link; create the samples GLU4 and GLU5 | after round 2 (version not recorded) | 2026-12-11 03:08–03:44 (logged in 504462c) | Installed; both samples' 2.4.0 BLOCKED with "12 gaps to close" |
| Workflow validator on GLU5's "Any status → Done" transition | 2.2.0 (fe27d1f) | 2026-12-11 03:37–03:44 (after fe27d1f, logged in 504462c) | A task in 2.4.0 was refused with the BLOCKED message |
| Release gate on GLU5 2.4.0 | 2.3.0 (b5fab1b) | 2026-12-11 20:05 | BLOCKED, "12 gaps to close", 6 traced and 6 with gaps |

Development environment, build b32f39f (the round-2 fixes up to then; d0fb088 and 362e59f came
later), 2026-12-11 02:55–03:05 UTC, on a site switched to English:

| What | Result |
|---|---|
| Release gate on GLU3 2.4.0 (fresh sample) | BLOCKED, "12 gaps to close", 6 traced and 6 with gaps |
| Workflow validator on GLU3's "Any status → Done" transition | A task in 2.4.0 was refused: "Traceline: GLU3 2.4.0 is BLOCKED: 12 gaps to close, 0 requirements inconclusive", followed by the first three gaps. Without a fix version: "set the Fix version to the release being approved" |
| Ask the Traceline agent in Rovo "Is GLU3 release 2.4.0 ready to ship?" | "Verdict: BLOCKED", "Gaps to close: 12", hazards first; every key it cites is in the result |

Earlier build (before the round-1 and round-2 fixes), 2026-12-11 00:30–01:50 UTC, Spanish site:

| What | Result |
|---|---|
| Create the sample from the Traceline page | Seven steps; project, 2 releases, 34 issues, links, roles, records. When the key GLU was held by a project in the trash, the sample used GLU2 |
| Release gate on 2.4.0 | BLOCKED, "12 gaps to close", 6 traced and 6 with gaps; the trace matrix matches the expected verdicts |
| "Why a status check misses this" | "every issue in this release is Done and every requirement has a test linked" (on a Spanish-language site, where Done is "Finalizada"). That wording overstated it: hazards and open defects in the release are not Done. Since 2026-12-11 the banner says "every requirement and test in this release is Done" |
| Approve GLU2-2 in the panel | Recorded; APPROVAL_STALE cleared; STALE_VERIFICATION stayed |
| Edit GLU2-12's summary in Jira | The trigger re-fingerprinted it; the panel then showed "Changed after its test passed" and "Changed after approval" |
| Ask the Traceline agent in Rovo | BLOCKED, "Gaps to close: 13" (matching the page after the two changes above), every gap covered, only keys from the result cited |
| Approvers settings | Editable for a Jira admin; saving kept the sample's verdict at 13 gaps |

Found and fixed while doing this (each with a test that failed before the fix):
- Jira answers several writes with an empty body; parsing it as JSON failed the sample setup.
- A project in Jira's trash still holds its key, although reading it returns 404.
- The "status check" baseline compared status names to "Done"; it now uses the status category.
- The agent first said "Gaps: 12" when the page said 13: it was counting lines itself.
- A project created by the app gave its Jira-admin creator no project-admin permission.
