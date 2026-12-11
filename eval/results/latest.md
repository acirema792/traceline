# Traceline eval: 35/36 exact, 0 false READY

Engine 0.1.0. Cases: `eval/cases.json` (committed before this runner). Rerun: `npm run eval`.

| | Traceline | "Requirements and tests all Done" | "Every requirement has a test link" |
|---|---|---|---|
| Planted gaps blocked | 19/19 | 0/19 | 2/19 |
| Clean and look-alike releases cleared | 11/11 | | |
| Missing-information cases not called READY | 6/6 | 0/6 | 2/6 |

| Case | Group | Expected | Got | Exact |
|---|---|---|---|---|
| C00 Clean release | control | READY  | READY  | yes |
| G01 Requirement with no test link at all | gap | BLOCKED NO_TEST | BLOCKED NO_TEST | yes |
| G02 Test linked as 'relates to' instead of 'verifies' | gap | BLOCKED NO_TEST | BLOCKED NO_TEST | yes |
| G03 Latest run failed | gap | BLOCKED TEST_NOT_PASSED | BLOCKED TEST_NOT_PASSED | yes |
| G04 Latest run blocked | gap | BLOCKED TEST_NOT_PASSED | BLOCKED TEST_NOT_PASSED | yes |
| G05 Test never executed | gap | BLOCKED TEST_NOT_PASSED | BLOCKED TEST_NOT_PASSED | yes |
| G06 Test passed only on the previous version | gap | BLOCKED TEST_WRONG_VERSION | BLOCKED TEST_WRONG_VERSION | yes |
| G07 Requirement edited after its test passed | gap | BLOCKED APPROVAL_STALE, STALE_VERIFICATION | BLOCKED STALE_VERIFICATION | **no** |
| G08 Requirement edited after approval but before the test | gap | BLOCKED APPROVAL_STALE | BLOCKED APPROVAL_STALE | yes |
| G09 No approval | gap | BLOCKED NO_APPROVAL | BLOCKED NO_APPROVAL | yes |
| G10 Approved by the product owner | gap | BLOCKED APPROVER_NOT_AUTHORIZED | BLOCKED APPROVER_NOT_AUTHORIZED | yes |
| G11 Class B requirement approved by its author, who is in Quality | gap | BLOCKED SELF_APPROVAL | BLOCKED SELF_APPROVAL | yes |
| G12 Class C control requirement self-approved, so its hazard is unverified | gap | BLOCKED HAZARD_CONTROL_UNVERIFIED, SELF_APPROVAL | BLOCKED HAZARD_CONTROL_UNVERIFIED, SELF_APPROVAL | yes |
| G13 Open Major defect without residual-risk rationale | gap | BLOCKED OPEN_ANOMALY_NO_RATIONALE | BLOCKED OPEN_ANOMALY_NO_RATIONALE | yes |
| G14 Open Critical defect without rationale on the safety control | gap | BLOCKED HAZARD_CONTROL_UNVERIFIED, OPEN_ANOMALY_NO_RATIONALE | BLOCKED HAZARD_CONTROL_UNVERIFIED, OPEN_ANOMALY_NO_RATIONALE | yes |
| G15 Hazard with no risk control | gap | BLOCKED NO_RISK_CONTROL_LINK | BLOCKED NO_RISK_CONTROL_LINK | yes |
| G16 Control requirement's test failed, so its hazard is unverified | gap | BLOCKED HAZARD_CONTROL_UNVERIFIED, TEST_NOT_PASSED | BLOCKED HAZARD_CONTROL_UNVERIFIED, TEST_NOT_PASSED | yes |
| G17 Two tests verify one requirement; one fails | gap | BLOCKED TEST_NOT_PASSED | BLOCKED TEST_NOT_PASSED | yes |
| G18 Hazard controlled via a 'mitigates' link whose requirement has no test | gap | BLOCKED HAZARD_CONTROL_UNVERIFIED, NO_TEST | BLOCKED HAZARD_CONTROL_UNVERIFIED, NO_TEST | yes |
| G19 Issues all Done, but three separate gaps | gap | BLOCKED APPROVAL_STALE, APPROVER_NOT_AUTHORIZED, HAZARD_CONTROL_UNVERIFIED, STALE_VERIFICATION, TEST_WRONG_VERSION | BLOCKED APPROVAL_STALE, APPROVER_NOT_AUTHORIZED, HAZARD_CONTROL_UNVERIFIED, STALE_VERIFICATION, TEST_WRONG_VERSION | yes |
| L01 Class A requirement approved by its author in Quality | lookalike | READY  | READY  | yes |
| L02 Open Minor defect, no rationale | lookalike | READY  | READY  | yes |
| L03 Open Major defect with a documented rationale | lookalike | READY  | READY  | yes |
| L04 Closed Critical defect | lookalike | READY  | READY  | yes |
| L05 Failed then re-run and passed | lookalike | READY  | READY  | yes |
| L06 Passed on an old version and again on this one | lookalike | READY  | READY  | yes |
| L07 Extra 'relates to' link alongside a real 'verifies' link | lookalike | READY  | READY  | yes |
| L08 Re-approved after the requirement changed and the test re-ran | lookalike | READY  | READY  | yes |
| L09 Open Major defect on a requirement outside the release | lookalike | READY  | READY  | yes |
| L10 Workflow status not Done, but fully traced | lookalike | READY  | READY  | yes |
| U01 A verifying test cannot be read | unknown | INCONCLUSIVE UNREADABLE | INCONCLUSIVE UNREADABLE | yes |
| U02 Verifying link points at a test that is not in the data | unknown | INCONCLUSIVE UNREADABLE | INCONCLUSIVE UNREADABLE | yes |
| U03 Approver account no longer exists | unknown | INCONCLUSIVE APPROVER_NOT_AUTHORIZED | INCONCLUSIVE APPROVER_NOT_AUTHORIZED | yes |
| U04 Hazard control lives outside this release | unknown | INCONCLUSIVE HAZARD_CONTROL_UNVERIFIED | INCONCLUSIVE HAZARD_CONTROL_UNVERIFIED | yes |
| U05 Release has no requirements | unknown | INCONCLUSIVE  | INCONCLUSIVE  | yes |
| U06 A linked defect cannot be read | unknown | INCONCLUSIVE UNREADABLE | INCONCLUSIVE UNREADABLE | yes |
