# Traceline privacy policy

Traceline is an Atlassian Forge app. It runs on Atlassian's platform and sends no data anywhere
else: the manifest declares no external egress.

## What it stores

In the app's own Forge storage, on the Atlassian site where it is installed:

- for each requirement: a fingerprint (SHA-256) of its summary and description, when that last
  changed, and its approvals (the approver's Atlassian account ID and the time);
- for each test: recorded results (version, result, time, and the account ID of who recorded it);
- for each defect: a residual-risk rationale, its author's account ID, the time and the severity;
- for each issue given a role through Traceline: the role, the safety class, who set it and when;
- for each project: the approver role name and the account IDs of its approvers and testers.

Display names are read from Jira when a page is shown and are not stored.

## Who can see it

People who can use Traceline on that site, through its pages, panels, Rovo agent and MCP tools.
Nobody else, including the developer, has access to an installation's data.

## Removing it

A project administrator can remove people from the approvers and testers in Traceline's
settings. Traceline does not yet act on Atlassian's notices about closed accounts: an approval or
test result recorded by a closed account keeps its account ID. Uninstalling the app ends its
access; Atlassian manages the app's storage after that.

## Contact

Open an issue at https://github.com/acirema792/traceline/issues.
