# Traceline

[![tests](https://github.com/acirema792/traceline/actions/workflows/tests.yml/badge.svg)](https://github.com/acirema792/traceline/actions/workflows/tests.yml)

**"Done" is not proof.** A dosing formula is reworded after its test passed. Every ticket still says Done, so the
insulin app ships with a rule nobody tested. Traceline is a release gate inside Jira that catches it.

For every requirement in a release, Traceline checks the whole chain: requirement → risk control → a test that
passed *on this version* → an approval by someone allowed to give it. **Code decides; Rovo explains.**

**[Try it in your browser](https://acirema792.github.io/traceline/#cases)** (four cases, ten seconds each, no account)
· [Judge guide](JUDGES.md) · [Every number and its source](FACTS.md) · [What isn't finished](#what-isnt-finished)

![The browser playground: a clean release is READY; edited after sign-off it is BLOCKED; tested and approved again it is READY; with a test nobody can see it is INCONCLUSIVE](docs/img/cases.gif)

> On 36 pre-registered cases (expected verdicts committed before the scorer and its first results): **36/36 correct verdicts, 0 false READY**.
> A "requirements and tests all Done" gate blocked **0 of 19** planted gaps; Traceline blocked **19 of 19**.
> ([eval/results/latest.md](eval/results/latest.md), rerun with `npm run eval`)

![19 releases with planted gaps: a check that everything is Done let all 19 through, Traceline blocked all 19](docs/img/gaps.svg)

**Who it is for:** the quality lead or release manager who signs that a regulated release is complete, and the
engineers who need to know what to fix before that. **Why it matters:** in the FDA's analysis of medical device recalls from 1992
to 1998, 192 of the 242 attributed to software (79%) came from changes made after the software was first released
([source and details](#the-problem)).

**Built on Atlassian Forge:** a project page, an issue panel, a workflow validator that makes Jira itself refuse the
release, a Rovo agent with three actions (two read, one creates a fix task), event triggers and app storage. No external server
([what each part does and how it was checked](#whats-in-the-app)).

## In Jira

![Traceline on the GlucoDose sample: release 2.4.0 is blocked with 12 gaps to close, although every requirement and test is Done](docs/img/release-gate.png)

In the GlucoDose sample, **every requirement and test is Done and every requirement has a test linked**, and the
release still has **12 gaps**: a requirement edited after its test passed, a test run only on the
previous version, a class C requirement approved by its own author, and more. A status board says
ship. Traceline says **BLOCKED**, names each gap with the issue keys that prove it, and gives the
next step.

**Three ways in, from zero setup to the full app:**

| Time | Where | What it takes |
|---|---|---|
| 0 minutes | **[The playground](https://acirema792.github.io/traceline/)**, in your browser | Nothing: no Jira, no account, no install. The same engine and signed-record verifier as the app; break a release or tamper with a record and see what catches it |
| 2 minutes | The command line ([below](#verify-it-yourself-in-4-commands-offline-no-jira-no-keys)) | Node 20+ and a clone of this repo |
| 5 minutes | **The Jira app** | A Jira Cloud site where you're an admin ([a free developer site works](https://www.atlassian.com/try/cloud/signup?developer=true)), the installation link on the Devpost page, then **Apps → Traceline → Create the GlucoDose sample project** |

## For judges: five minutes

| Minute | Do this | What you should see |
|---|---|---|
| 1 | Install from the link on the Devpost page, then open **Apps → Traceline** in Jira's sidebar (no project needed) | **Create the GlucoDose sample project** |
| 2 | Click it (needs Jira admin; about a minute, seven steps shown) | "Sample project GLU is ready", then **Open Traceline in GLU** |
| 3 | Read the banner and the **Gaps to close** tab | **2.4.0 is blocked: 12 gaps to close**, and "Why a status check misses this" |
| 4 | Open **GLU-2**, open the **Traceline** panel (apps button under the title), click **Approve for release** | The approval is recorded; the stale-test gap stays, because approving doesn't re-run a test |
| 5 | Ask Rovo (your site needs Rovo turned on; everything else works without it): switch to the **Traceline** agent and ask "Is GLU 2.4.0 ready to release?" | **BLOCKED**, "Gaps to close" with the page's number, fixes in safety order, citing only real keys |
| 6 | Still in Rovo, say "Create the fix task for GLU-2" and press **Confirm selected** | A new Jira task with the exact gap and next step. The release is still **BLOCKED**: the agent can hand out work, never evidence |

Step-by-step setup, what the sample changes on your site, and more things to try:
[JUDGES.md](JUDGES.md). Every number on this page and where it comes from: [FACTS.md](FACTS.md).

### Verify it yourself in 4 commands (offline, no Jira, no keys)

```bash
npm ci
npm test                                # the full suite
npx tsx eval/judge.ts                   # tamper test: one small change at a time to a clean release
npx tsx eval/verify-record.ts --demo    # sign a release record, then try 8 ways to forge it
```

`eval/judge.ts` starts from the eval's clean release (READY) and changes one thing at a time, the way a
person could in Jira: edit a requirement one minute after its approval, link a test with "relates to",
record the pass on last month's version, let the author approve their own class B requirement. The
clean release stays **READY (1/1)**; every changed one is kept from READY (**10/10**), each with the
rule that caught it. Try your own change, for example
`npx tsx eval/judge.ts requirements/0/changedAt '"2026-11-21T09:01:00Z"'`. A legitimate change, such
as the author approving their own class A requirement, still comes out READY.

### Sign the release, then catch what changed after sign-off

A go/no-go meeting ends with someone saying "ship it". Traceline turns that into a **signed release
record**: every requirement, test run, approval, link and the verdict, hashed into a chain and signed
with the installation's Ed25519 key (held in Forge's secret store, apart from app data). Only a named
approver can sign. What the signature *means* comes from the code, not the signer: a READY release is
"Approved for release", anything else is an "Evidence snapshot" of why it wasn't.

Then two things a status board can't do:

- **Compare with Jira now.** One click (or the Rovo agent, unasked) lists what changed since the
  signature: "GLU-101: text changed (last edit 2026-12-11) since the record", "GLU-201: new run FAIL
  on 2.4.0", "Verdict: READY with 0 gaps when recorded, BLOCKED with 1 gap now".
- **Check it without Jira.** The record is plain JSON. `npx tsx eval/verify-record.ts record.json --key <id>`
  says VALID, or NOT VALID and which entry broke; without a key id it never says VALID. Try it on the
  committed [eval/records/sample-record.json](eval/records/sample-record.json): change a value in the
  evidence and it names the entry; change the signer or date and the signature fails. The verifier
  also runs the engine again on the signed evidence, so **not even the key holder can sign failing
  evidence as READY**; a record that leaves something out shows up when compared with Jira. `--demo` tries 8 forgeries (a moved test run, a
  swapped approver with every hash recomputed, a changed signer or date, a removed hazard, a flipped
  verdict, a FAIL re-signed as READY with the real key, a whole record forged with another key) and
  catches **8 of 8**. The last one is caught only against the key id the app shows, and the page says so.
- **Only for people who can see it.** A record holds summaries, people and defect rationales, so the
  page shows it only to someone who can read the project and every issue in it now, and otherwise
  refuses without naming any of them. The agent then says nothing about it, not even that one exists.

### Test results from CI, through Jira

A click on **Record pass** is the fallback, not the source of evidence. CI reports through Jira
itself: the pipeline's Jira account, named as a tester in Traceline's settings, comments on the
test issue

```
Traceline result: FAIL on 2.4.0 (build 1843, commit 9f3c2e1)
```

and Traceline's comment trigger records that run against that account, at the time Jira gave the
comment, with the build and commit. The trigger re-reads the comment from Jira and trusts only
Jira's word for who wrote it; a comment by anyone not named as a tester, on an issue that isn't a
test, or for a version the project doesn't have records nothing, and Forge delivering the event
twice still makes one run. As in the panel, the commenter must also be someone Jira lets edit the test. The comment stays on the test issue as the record of the result, and no
data leaves Atlassian (the build keeps Runs on Atlassian eligibility). The gate, the validator and the
Rovo agent see the new run on the next check.

[scripts/junit-to-jira.ts](scripts/junit-to-jira.ts) turns any JUnit XML report (Jest, Vitest,
pytest, JUnit, Maven, Gradle, Go) into those comments: every case naming a test issue key counts,
any failing case fails that test, skipped cases count for nothing. Try it offline:
`npx tsx scripts/junit-to-jira.ts eval/ci/glucodose-junit.xml --project GLU --version 2.4.0 --build 1843 --dry-run`.
In CI, set `JIRA_BASE_URL`, `JIRA_EMAIL` and `JIRA_API_TOKEN` for the CI account and drop `--dry-run`.

A judge can do the same by hand: on the sample's **GLU-13**, comment
`Traceline result: FAIL on 2.4.0 (build 1)`, then click **Re-check**: GLU-1 loses its pass and the
release gains a gap, 12 to 13 on a fresh sample (as the named tester the sample made: the person who created it).

### Break a protection: what catches it

Each of 166 protections (every rule in the engine, every refusal in the server code
`src/service.ts`, `src/index.ts` and `src/record/sign.ts`, the guards on hidden issues and edits,
every check in the signed record and its verifier, every check on CI result comments, every guard on taking a requirement out of a release, the Apps page's sample checks, and the browser playground's crypto stand-ins) is removed alone in a scratch copy, and the whole suite runs
([loop/mutation/sweep.py](loop/mutation/sweep.py), list in [loop/protections.json](loop/protections.json)).
The first run, on the round-3 code, covered 54 of them and caught **46 of 54**; one of those only
through a timing test, so 45 by a test of the guard itself. The independent verifier then found
two refusals the list had left out; a search of `src/service.ts` found 15 more, and all 17 were added, then the 2 in the Forge resolvers. The signed record's first 16 checks caught 15 of 16 on their first
run: the check that the signed verdict matches its own evidence had no test of its own. The CI
result comments and the approval-before-verification rule caught 8 of 11 on their first run: the
rule had no engine test yet, and a quoted result line inside a sentence wasn't tested. In the scope-removal rule's review, 6 of its
new guards had no test that caught them (among them "a check writes onto a fresh read, so a concurrent
acceptance survives"), and two mutations were broken (one could never be caught, one changed nothing);
all were fixed before the final sweep. On the Apps page, the check that seeding has finished before the sample is offered had no test until the independent verifier found it. The 32 protections that no test exercised,
such as "approving reads the issue as the user" and "the workflow validator also blocks
INCONCLUSIVE", now each have a test that fails without the guard: **166 of 166**
(159 in the full sweep of 17 December; the 7 guards on the agent's fix task on 22 December)
([loop/mutation.json](loop/mutation.json)). A test fails if a refusal in any of those files has no
entry in the list.

## What isn't finished

- No customers or pilots yet. GlucoDose is fictional, and nobody in a regulated team has used it unaided.
- Test results come from CI through Jira comments, or from the Traceline panel; importing them directly from Xray or Zephyr is not built.
- Approvers and testers are per-project lists of people, not Jira groups or project roles.
- The MCP tools are unit-tested and deployed, but have not been called from an external MCP client.
- Traceline is one control among several, not a quality system. A regulated team would have to validate it for its own intended use first, and there is no validation kit yet.
- There is no exception path for an urgent fix: the release stays BLOCKED, and the deviation has to be recorded in your own quality system.
- Requirements kept outside Jira (in Confluence, for example) aren't seen. Test results from before the install aren't imported.
- The 36 evaluation cases are the author's own, and no outside party has audited them.
- One project per check; hazards linked by Relates or Blocks that the checker can't see are not counted (see Limits).

## A literal entry, and what Traceline does instead

| Part | How a literal entry would build it | What Traceline does |
|---|---|---|
| "Is it ready?" | All issues Done, or a matrix that shows a link exists | Checks what each link means: *verifies* (not *relates to*), a pass **on this version**, **after** the last edit |
| Approval | An "Approved" status or checkbox anyone who can edit the issue can set | Stored by the app, only from a named approver; for class B and C, one who isn't the author (read from Jira's history); voided when the text changes |
| Edits after sign-off | Not noticed | Each requirement's text is fingerprinted; an edit makes earlier passes and approvals stale at once |
| Dropping a failing requirement | Move it to the next release (or delete it) and the release looks clean | A `SCOPE_REMOVED` gap in its place until an approver accepts the removal with a reason |
| The release decision | A comment or a status change: "approved by Priya" | A signed, hash-chained record of the exact evidence, checkable offline, compared with Jira on demand: what changed after sign-off, entry by entry |
| Missing information | Ignored, so the release looks fine | **INCONCLUSIVE, never READY**: hidden requirements, tests, defects and hazards (except a hidden hazard linked only by Relates or Blocks: see Limits), unreadable history, deleted approvers |
| The AI part | The model reads the issues and says "looks ready" | Code decides the verdict and the gap count; the Rovo agent explains from the engine's result: rule codes and issue keys, with summaries and names passed only as quoted data. It can create a fix task when you confirm; it can't approve, record a test, add a link or change the verdict |
| Enforcement | A report someone may read | A workflow validator: Jira itself refuses the release transition while gaps remain |

## The problem

Teams building medical-device software under IEC 62304 have to show, for each release, that
every requirement is verified and every hazard's risk control is verified, with an approval
trail. Change is where that breaks: in the FDA's analysis of 3,140 medical device recalls from 1992 to
1998, 242 were attributed to software, and **192 of those (79%) to defects introduced when the software
was changed after its initial production and distribution**
([General Principles of Software Validation, section 2.4](https://www.fda.gov/media/73141/download)).
In Jira the pieces exist (issues, links, fix versions, statuses) but nothing checks the
chain. "Done" means someone moved a card. A test linked with "relates to" looks the same as one
that verifies. A requirement can be edited the day after its test passed, and the old pass still
shows green. The gap surfaces at audit time, or later.

Traceline is for the quality lead or release manager who has to sign that the release record is
complete, and for the engineers who need to know exactly what to fix before that.

## How it decides

A pure, deterministic engine ([src/engine/evaluate.ts](src/engine/evaluate.ts)) evaluates a
snapshot of the release. No language model is involved in any verdict.

| Rule | A requirement or hazard has a gap when… |
|---|---|
| `NO_TEST` | No test is linked with **verifies** ("relates to" doesn't count) |
| `TEST_NOT_PASSED` | A verifying test's latest run on this version failed, was blocked, or never ran |
| `TEST_WRONG_VERSION` | The only passing run was on another version |
| `STALE_VERIFICATION` | The requirement's text changed after its test passed |
| `NO_APPROVAL` | Nobody approved it |
| `SELF_APPROVAL` | Class B or C, approved by its own author |
| `APPROVER_NOT_AUTHORIZED` | The approver isn't in the project's approver group |
| `APPROVAL_STALE` | The text changed after the approval |
| `APPROVED_BEFORE_VERIFIED` | The approval is older than the first pass on this version that covers the current text: it was given before the test passed, or carried over from an earlier release |
| `OPEN_ANOMALY_NO_RATIONALE` | An open Major or Critical defect affects it with no residual-risk rationale |
| `NO_RISK_CONTROL_LINK` | A hazard has no requirement that **mitigates** it |
| `HAZARD_CONTROL_UNVERIFIED` | A hazard's control requirement isn't fully traced |
| `SCOPE_REMOVED` | A requirement Traceline saw in this release was taken out of it (fix version changed or cleared, or the issue deleted), and no approver has accepted the removal with a reason since |
| `UNREADABLE` | Traceline can't see something it needs, so it says **INCONCLUSIVE**, never READY |

What makes the verdict hard to fake:
- **Approvals and test runs live in app storage, not in editable fields.** Approvals are recorded only
  through the Traceline panel, and test runs through the panel or a named tester's CI comment. The server checks the rules: only approvers can approve, an
  author can't approve their own class B or C requirement, only named testers who can edit the
  test can record its result, and a run must name a real version. Each run shows who recorded it.
  Approvers and testers are set per project under **Approvers**, and only someone Jira says
  administers the project can change them. A new project has none, so nothing counts as approved
  or tested until an admin names them.
- **Requirement text is fingerprinted** (SHA-256 of summary and description). When a requirement
  changes, a trigger records the time, and every earlier pass and approval becomes stale.
- **Taking a requirement out is a decision, not a shortcut.** Traceline remembers which
  requirements each release held when it was checked. Moving a failing requirement to the next
  release, or deleting it, used to make the gate greener; now it opens a `SCOPE_REMOVED` gap in its
  place until an approver accepts the removal with a written reason (for class B and C, an
  approver who didn't write it, as for approvals; for a requirement deleted before Traceline saw it
  leave, only the reporter and creator from the last check are known: editors are recorded only
  when Traceline sees a requirement leave while it can still be read). Putting it back drops the
  acceptance, so taking it out again needs a new one. A requirement merely hidden from the person
  checking is never recorded as removed, and one the release search briefly leaves out (search lag)
  is read directly before it is called removed.
- **Missing information is never READY.** An unreadable test, an approver whose account is gone,
  a hazard whose control is outside the release, or a requirement in the release that the person
  checking can't see (or a defect linked to it), or a requirement whose Jira history couldn't be
  read gives INCONCLUSIVE with the reason.
- **Roles and safety classes are app records too.** Marking an issue as a requirement writes an
  issue property for search, but the check reads the app's record, so editing the property can't
  drop a requirement or lower its class. A requirement Traceline tracked before it had a role
  record is held at class C until its role is set in the panel. Only an approver who didn't write
  it can unmark a requirement or lower its class.
- **An author is anyone who wrote the text:** the creator, the reporter, and anyone Jira's own
  history shows editing the summary or description. None of them can approve a class B or C
  requirement, or lower its class or unmark it.

The Rovo agent and the MCP tools call the same engine. The action result states the verdict and
the gap count; the agent's instructions forbid changing either or citing keys that aren't in the
result.

The agent has one write: **Create fix task**. Rovo shows what it will create and waits for you to
confirm. Traceline then runs the check again and creates the task as you, with your Jira permissions,
only for an issue that has a gap. The task has no fix version, no link and no Traceline role, so it can't
move the verdict; asking twice doesn't create it twice. It isn't offered as an MCP tool.

## What's in the app

| Surface | Forge module | What it does | Live or tested | Proof |
|---|---|---|---|---|
| Release gate | `jira:projectPage` | Verdict banner, gaps with next steps, trace matrix, how it decides; **Approvers** (project or Jira admins only) | Live on production | [FACTS.md](FACTS.md), "Verified live" |
| Issue panel | `jira:issuePanel` | Mark an issue as requirement, test, hazard; approve; record a run; write a defect rationale | Approve verified live (earlier build); marking roles, recording runs and rationales unit-tested | [FACTS.md](FACTS.md), "Verified live"; `test/service.test.ts` |
| Rovo agent | `rovo:agent` + 3 `action`s | Answers "is it ready, and what do we fix first?" from the engine's result, then creates the Jira task for a gap when you ask and confirm | Verified live; the fix task on production 2.10.0 (2026-12-22, practice copy) | [FACTS.md](FACTS.md), "Verified live"; `test/fix-task.test.ts` |
| MCP tools | `rovo:mcp` | The two read actions as MCP tools ([skill](skills/traceline/SKILL.md)) | Deployed and unit-tested; not yet called from an external client | `test/handlers.test.ts` |
| Edit tracking | `trigger` on issue updates | Re-fingerprints a requirement when its summary or description changes | Summary edit verified live (earlier build); description edit unit-tested | [FACTS.md](FACTS.md), "Verified live"; `test/service.test.ts` |
| Signed record | `jira:projectPage` tab + Forge secret store | Seals the release evidence with the installation's key; compares a record with Jira now | Live on production 2.4.0: signed, compared after an edit, and named by the Rovo agent, on the practice copy GLU4 (2026-12-16) | `test/record.test.ts`, `eval/verify-record.ts` |
| Results from CI | `trigger` on `avi:jira:commented:issue` + `scripts/junit-to-jira.ts` | A named tester's `Traceline result:` comment on a test issue records a run with build and commit; the script turns JUnit XML into those comments | Live on production 2.5.0: a FAIL comment on the practice copy's GLU4-13 recorded "CI build 1843 @ 9f3c2e1" and the gate showed GLU4-1 "Test not passing" (2026-12-16); script dry run offline | `test/ci.test.ts`, `eval/ci/glucodose-junit.xml` |
| Scope memory | Forge storage per release + `SCOPE_REMOVED` rule | Remembers each release's requirements; a requirement moved out or deleted is a gap until an approver accepts the removal with a reason | Live on production 2.6.0 and 2.7.0 (2026-12-16, practice copy GLU4): moving GLU4-8 from 2.4.0 to 2.3.0 kept the gate at 12 gaps (the requirement's own gap became "Taken out of the release"); accepting with a reason gave 11; putting it back gave 12 again with no removal left. On 2.7.0 a reason typed in one fast burst arrived whole (2.6.0 kept only the last character) | `test/scope.test.ts` |
| Workflow gate | `jira:workflowValidator` | Can block a transition while the issue's release has gaps | Live on production | [FACTS.md](FACTS.md), "Verified live" |

Storage is `@forge/kvs` (app-owned). Everything runs on Atlassian's Forge platform; there is no
external server and no data leaves Atlassian.

## What's real and what's sample

| | Status |
|---|---|
| Engine, rules, verdicts | Real, deterministic, unit-tested |
| Jira reads (issues, links, versions, users) and writes (sample, roles) | Real Jira REST API through Forge |
| Approvals, test runs, rationales | Real, stored by the app, rules enforced on the server |
| GlucoDose project | **Sample**: a fictional insulin dosing app. People marked "(sample)" don't exist |
| Test execution | Traceline doesn't run tests. Results come from CI as a tester's result comment on the test issue (JUnit converter included), or are recorded in the panel |

## Limits

- One project per release check. Requirements, tests and hazards must be in the same project.
- Test results come from CI through result comments, or from the panel; there is no direct import from Xray or Zephyr. A result counts only as first written: a comment edited into (or out of) a result line records nothing new, and deleting it later doesn't remove the run. A result line quoted or in a code block doesn't count, nor do two result lines in one comment. Restricted comments (visible to a role or group only) aren't read. Two deliveries of the same event at the same instant could, in principle, record a run twice.
- Approvers and testers are lists of people per project, not Jira groups or project roles yet.
- Workflow validator: add it to your release-approval transition yourself. It blocks any issue
  without a fix version, so it doesn't belong on every "Done". Unit-tested, and verified live on
  the sample's Done transition (FACTS.md).
- Edits to a test's own text don't yet make its earlier passes stale; only requirement edits do.
- Signed records: the key lives in this installation's Forge secret store, so a record proves which
  installation sealed it and which approver was signed in, not a personal signature (no passkey yet).
  Two approvers signing the same release in the same second can get the same record number; the
  list keeps the last write. Records are never deleted; past 100 for one release, signing is refused. A record made by an older engine version can't have its verdict
  re-derived, so the verifier says so instead of VALID. A record naming an issue that was later
  deleted, or that no one can read any more, is no longer shown to anyone in the app (the file still
  verifies offline).
- Signed records, still open: when two test runs or two approvals share the exact same timestamp,
  or a link is duplicated, the engine breaks the tie by input order, so the signed verdict can differ
  from the live page for that release (found by the verifier; the fix is in the engine and would be
  re-measured on the eval first). Asking the page for a record you can't see says it exists, without
  showing it. Findings in a record can name issue keys outside the release, though never their content.
- Taking a requirement out of the release counts only after Traceline has checked the release
  with it in: a requirement removed before the first check isn't known (Jira's own fix-version
  history isn't read yet). Taking a hazard out isn't flagged by `SCOPE_REMOVED`. Renaming the version
  starts its scope afresh (its test runs, keyed by version name, then need re-running anyway).
  Renaming the project key also starts the scope afresh, and there test runs, approvals and roles
  stay valid, so a requirement removed before the rename isn't flagged after it. That rename needs
  a Jira admin, is in Jira's audit log, and also detaches signed records and approver lists. Each
  check and each acceptance applies its change to a fresh read just before writing, but storage
  has no compare-and-set here: two writes in the same instant can still lose one change. The release's scope is one
  stored value; at the 500-requirement scale with long summaries it nears the storage value limit,
  and a write that fails blocks the check (it never passes it). A hazard still linked to a requirement in the release is checked either way, if the
  person checking can see it; one they can't see counts only through a Mitigates link.
- Issues marked only through the issue property (before roles were app records, or through the
  API) have no role record. Once Traceline has seen one as a requirement it stays a class C
  requirement, even if the property later says test, until an approver who didn't write it sets
  its role in the panel. A hazard Traceline has seen in a check stays a hazard the same way: if its
  property later says requirement, it is checked as both, and only an approver who didn't write it
  can set it to test or unmark it in the panel. Editing the property can block a release; it can't
  make one READY.
- When Jira's history of a class B or C requirement can't be read, the reason shown is the
  general "could not be read".
- A residual-risk rationale stays valid if a closed defect is reopened at the same severity.
- Approver lists are kept per project key; a project that reuses a deleted project's key inherits
  its approvers.
- Large releases: a check reads every issue in the fix version, and Jira's history of each approved
  class B or C requirement. Simulated with assumed Jira latencies: about 3 s for 50 requirements,
  9 s for 200, 22 s for 500, near Forge's time limit. Opening the issue panel runs the same check.
- Closing a defect, lowering its priority, or removing its "affects" link changes the verdict
  without a record in Traceline (Jira's own history keeps it). So does deleting the link to a failing
  test when another linked test passes, or to a hazard's control outside the release when
  another control is verified.
- An open defect that affects a requirement in the release blocks it, until it has a rationale, when its
  Jira priority is Highest, Blocker or Critical (read as Critical), or High or Major (read as Major). Any other name, such as a custom "P0" or "Urgent", is read as Minor and doesn't block.
- Only issues marked in Traceline as requirements, tests or hazards, and defects linked with
  **affects**, are checked. An unmarked issue with no Verifies, Mitigates or Affects
  link, or a bug with no Affects link, is ignored.
- Whoever first marks a requirement chooses its safety class. Lowering it later needs an approver who
  didn't write it, but a class A set at the start, even on a hazard's control, lets the author approve
  it if they are an approver.

## Develop

```bash
npm install
npm test           # engine, adapter (against a fake Jira) and service rules
npm run typecheck
npm run eval       # rewrites eval/results/latest.{json,md}
forge deploy -e development && forge install
```

Node 24 and Forge CLI 16 or later. [eval/cases.json](eval/cases.json) was committed before
[eval/run.ts](eval/run.ts); see [FACTS.md](FACTS.md) for the commit order.

## Licence

MIT. See [LICENSE](LICENSE).
