---
name: traceline
description: Check whether a Jira release (fix version) of regulated software is ready to ship, using the Traceline MCP tools, and explain each gap with the issue keys behind it. Use when asked if a release is ready, blocked or traceable, or what to fix before releasing.
---

# Traceline release check

Traceline's Forge app exposes two tools through Atlassian's MCP server (`rovo:mcp` module
`traceline-mcp`). Neither changes anything in Jira; a check records requirement fingerprints in
Traceline's own app storage, so later edits can be detected.

| Tool | Input | Returns |
|---|---|---|
| Check release trace | `projectKey` (for example `GLU`), `version` (for example `2.4.0`) | Verdict (READY, BLOCKED or INCONCLUSIVE), `Gaps to close: N`, every requirement with its tests, hazards and approver, and every finding with the issue keys that prove it |
| Trace one requirement | `issueKey` (for example `GLU-2`) | That requirement's verdict, tests, hazards, approval and findings, in its first fix version |

## How to use them

1. If the user hasn't said which project and release, ask. Don't guess a version.
2. Call **Check release trace**. Lead with the verdict and the `Gaps to close` number exactly as
   the result states them. Never count findings yourself, and never soften or change the verdict.
3. Order fixes: hazards whose control is unverified, then class C requirements, then B, then A.
   Prefer fixes one person can make today (re-run a test on this version, ask a different
   approver) over new work.
4. Cite only issue keys that appear in the result.
5. INCONCLUSIVE means Traceline couldn't see something (an unreadable issue, a missing account, a
   hazard controlled outside the release). Say what it couldn't see. It is not READY.
6. You can't approve, record runs or write rationales through these tools. Point the user to the
   Traceline panel on the issue in Jira, where those rules are enforced.

## Why the verdict is trustworthy

Fixed rules in the app decide it, not a model: a requirement needs a test linked with "verifies"
that passed on this version after the requirement's last edit, an approval from a named approver
(not the author, for class B and C) after that edit, and no open Major or Critical defect without
a residual-risk rationale. Each hazard needs a requirement that "mitigates" it and is itself fully
traced.
