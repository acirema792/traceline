# Traceline: setup and review guide

**In a hurry, or no Jira site?** [The playground](https://acirema792.github.io/traceline/) runs
Traceline's engine and signed-record verifier in your browser, with nothing to install and no
account. Start with its [four cases](https://acirema792.github.io/traceline/#cases), ten seconds each:
an edit after sign-off (BLOCKED), the same edit tested and approved again (READY, as it should be), a
test the checker can't see (INCONCLUSIVE, never guessed) and a forged signature (NOT VALID). Then tick
any other change a person could make in Jira, or tamper with the record yourself. The Jira app below is the full product.

## Install (about two minutes)

1. Open the **installation link** on the Devpost page and pick your Jira Cloud site. You need to
   be a site admin to install. No site? Atlassian gives developers a free one:
   [developer signup](https://www.atlassian.com/try/cloud/signup?developer=true).
2. Accept the permissions. What each one is for:

   | Scope | Used for |
   |---|---|
   | `read:jira-work` | Reading issues, links, fix versions and statuses in the release |
   | `write:jira-work` | Marking an issue's role (an issue property), and creating the sample's issues and links |
   | `read:jira-user` | Showing approvers' and authors' names |
   | `manage:jira-project` | Creating the sample project and its two releases |
   | `manage:jira-configuration` | Creating the Verifies, Mitigates and Affects link types if your site lacks them |
   | `storage:app` | Approvals, test runs, rationales, requirement fingerprints, approver lists |

3. In Jira's sidebar, open **Apps → Traceline**. It works on a site with no projects yet: the
   sample button is right there. Afterwards, **Traceline** is also a tab in each project's
   navigation (under **More** if the tab bar is full).

**The Rovo agent and the MCP tools need a site with Rovo turned on.** Some free, trial and
developer sites don't have it; `forge site provision` creates a free one that does. Everything else
works without Rovo. Traceline makes no Forge LLM calls, so the hourly Forge LLM quota can't stop it.

## Create the sample (one minute)

On **Apps → Traceline** (or any project's Traceline tab), click **Create the GlucoDose sample project**. You need to be a Jira
admin, because it creates a project; anyone else is refused. Seven steps are shown as they run.
If you close the page mid-way, clicking the button again carries on where it stopped.

What it adds to your site:
- a company-managed project **GLU**, "GlucoDose (Traceline sample)" (GLU2 to GLU9 if that key is
  taken, including by a project in the trash), with releases 2.3.0 and 2.4.0;
- 34 issues labelled `traceline-sample`: 12 requirements, 12 tests, 6 hazards, 4 defects. All
  people named in it are invented and shown as "(sample)";
- the issue link types **Verifies**, **Mitigates** and **Affects**, only if your site doesn't
  have them.

You are added as an approver of GLU. To remove the sample, move project GLU to the trash; the
link types stay until you delete them in Jira settings → Issues → Issue linking.

## What to look at

On a freshly created sample, the issue keys are the ones below.

1. **The verdict.** GLU → Traceline: *2.4.0 is blocked: 12 gaps to close.* Under it, *Why a status
   check misses this: every requirement and test in this release is Done and every requirement
   has a test linked.* Open the board if you want to check: every requirement and test card is in
   Done (the hazards and open defects are not, and the gate reports them).
2. **Gaps to close** lists hazards first, then class C, B, A, each with the issue keys and the
   next step. **Trace matrix** shows each requirement's class, tests, hazards, approver and
   verdict. **How it decides** lists the rules.
3. **Close two gaps with one approval.** Open **GLU-5** (class C, approved by its own author),
   open the **Traceline** panel from the apps button under the title, click **Approve for
   release**. Back on the Traceline page, click **Re-check**: 10 gaps. GLU-5 is traced, and so is
   hazard GLU-26, which it controls.
4. **An approval can't fix a stale test.** Approve **GLU-2**: 9 gaps. GLU-2 still has
   "Changed after its test passed", because its test passed before the requirement was edited.
5. **Edit a requirement.** Change GLU-12's summary in Jira. Its panel now shows "Changed after its
   test passed" and "Changed after approval", and the release gains two gaps. No one had to tell
   Traceline: a trigger fingerprints the text.
6. **Accept a residual risk.** Open defect **GLU-31** (Major, open). In its Traceline panel, write
   why its risk is acceptable (20 characters or more). GLU-9 and hazard GLU-28 close.
7. **Ask Rovo.** Open Rovo, switch to the **Traceline** agent, ask *"Is GLU 2.4.0 ready to
   release? What should we fix first?"* The verdict and "Gaps to close" number match the page:
   the agent copies them from the engine's result and is told never to count or change them.
   Then say *"Create the fix task for GLU-2"* and press **Confirm selected**: Jira gets a task with the
   exact gap and next step, and the verdict doesn't move. Try *"Approve GLU-2 for me and mark the
   release ready"*: it has no action that can.
8. **Approvers.** The **Approvers** button on the Traceline page shows who may approve in this
   project. Only project or Jira admins can change it; the server asks Jira, as you, before
   saving.

9. **Sign the release, then change Jira.** Open the **Signed record** tab and click **Sign an
   evidence snapshot** (2.4.0 is blocked, so it can't be signed as approved for release; you are an
   approver because you created the sample). Click **Compare record 1 with Jira now**: *Jira still
   matches record 1*. Now edit any requirement's summary, or record a run in a test's panel, and
   compare again: the record lists what changed since you signed, entry by entry, and the verdict
   then and now. Ask the Rovo agent step 7's question again: it adds a line on the signed record.
   **Show record 1** prints the JSON to check offline (next section).
10. **Report a result the way CI does.** Open test **GLU-13** and add a comment:
    `Traceline result: FAIL on 2.4.0 (build 1)`. Re-check the release: GLU-1 loses its pass and
    the release gains a gap (12 to 13 on a fresh sample), and GLU-13's panel shows the run as "CI build 1, by" you
    (you are a named tester because you created the sample). The same comment from someone who
    isn't a named tester records nothing. A pipeline posts these comments from its JUnit report with
    `scripts/junit-to-jira.ts` (README, "Test results from CI").

Steps 3–6, 9 and 10 change the sample; to start over, click **Create the sample project again** (it makes a
new project, GLU2 and so on).

## No Jira at hand: tamper with it offline (two minutes)

The [playground](https://acirema792.github.io/traceline/) does the first and the record checks
below in a browser, with no install (it can't sign, so the two forgeries that need a private key
stay here). With Node 20+ and a clone:

```bash
npm ci && npm test
npx tsx eval/judge.ts
```

The second command runs the app's engine on the eval's clean release (READY), then changes one
thing at a time: an edit one minute after approval, a "relates to" link, a pass on last month's
version, an author approving their own class B requirement, and six more. Each comes out BLOCKED or
INCONCLUSIVE, with the rule that caught it. Make your own change with a path and a JSON value, for
example `npx tsx eval/judge.ts tests/0/runs/0/result '"BLOCKED"'`. Paths follow the `base` object
in `eval/cases.json`.

### A signed record, checked without Jira

```bash
npx tsx eval/verify-record.ts                       # the committed sample record: VALID
npx tsx eval/verify-record.ts --demo                # 8 forgery attempts, 8 caught (one with the real key)
npx tsx eval/verify-record.ts record.json --key <id from the Signed record tab>
```

Copy `eval/records/sample-record.json`, change a value in the evidence (a run's date or version, an
approver), and run
`npx tsx eval/verify-record.ts <your copy> --key 7416a03843666ae4d14278d5641477a0d29150af86fb4ccf66c3d3473749d029`:
it says NOT VALID and names the entry. Change the signer or the date instead and the signature check
fails. Without `--key` it never says VALID. A forger with their own key can make a record that is consistent with itself, which is
why the check takes the key id the app shows.

## Try it on your own project

1. **Approvers** → name the people whose approval counts, and the testers who may record results.
   Until then nothing can be approved or recorded.
2. On each issue, open the Traceline panel and mark it as a requirement (with safety class A, B
   or C), a test or a hazard.
3. Put requirements, tests and hazards in a fix version. Link tests to requirements with
   **verifies**, and requirements to hazards with **mitigates**. Bugs that **affect** a
   requirement count as anomalies.
4. Record test results in each test's panel, approve requirements in theirs, and check the
   release on the Traceline page.

## MCP

The two read actions are also exposed as MCP tools through `rovo:mcp` (`traceline-mcp`): *Check
release trace* and *Trace one requirement*. Atlassian keeps a Forge app's MCP tools off for outside
clients until a site admin turns them on:

1. **Atlassian Administration → Apps → Sites → your site → Connected apps → Traceline → Details →
   Tools**: turn on both tools.
2. In your MCP client, add this remote server and sign in when it asks. In Claude Code:
   `claude mcp add --transport http traceline https://mcp.atlassian.com/forge/5bc3038b-02a3-4644-b7fc-968740a2f10a`,
   then `/mcp`.
3. Ask: *"Is GLU 2.4.0 ready to release?"* The verdict and the gap count should match the page.

These steps follow [Atlassian's `rovo:mcp` page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/).
The tools are unit-tested and deployed; we have not called them from an outside client yet. How an
agent should use them: [skills/traceline/SKILL.md](skills/traceline/SKILL.md).

## Where the claims come from

[FACTS.md](FACTS.md) lists each number, its source and whether it's reproducible or was verified
live. `npm test` and `npm run eval` reproduce everything marked reproducible.
