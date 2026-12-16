import type { RuleId } from '../engine/types';

export const RULE_LABEL: Record<RuleId, string> = {
  NO_TEST: 'No verifying test',
  TEST_NOT_PASSED: 'Test not passing',
  TEST_WRONG_VERSION: 'Tested on another version',
  STALE_VERIFICATION: 'Changed after its test passed',
  NO_RISK_CONTROL_LINK: 'Hazard without a control',
  HAZARD_CONTROL_UNVERIFIED: 'Risk control not verified',
  NO_APPROVAL: 'Not approved',
  SELF_APPROVAL: 'Approved by its author',
  APPROVER_NOT_AUTHORIZED: 'Approver lacks the role',
  APPROVAL_STALE: 'Changed after approval',
  APPROVED_BEFORE_VERIFIED: 'Approved before it was verified',
  OPEN_ANOMALY_NO_RATIONALE: 'Open defect, no rationale',
  SCOPE_REMOVED: 'Taken out of the release',
  UNREADABLE: 'Could not read',
};

export const RULE_FIX: Record<RuleId, string> = {
  NO_TEST: 'Link a test with "verifies" (a "relates to" link is not verification).',
  TEST_NOT_PASSED: 'Fix the failure and record a passing run on this version.',
  TEST_WRONG_VERSION: 'Run the test against this version and record the result.',
  STALE_VERIFICATION: 'Re-run the test against the changed requirement.',
  NO_RISK_CONTROL_LINK: 'Link the requirement that controls this hazard with "mitigates".',
  HAZARD_CONTROL_UNVERIFIED: 'Close the gaps on the control requirement listed.',
  NO_APPROVAL: 'Ask an approver to approve it from the Traceline panel on the issue.',
  SELF_APPROVAL: 'Ask an approver other than the author to approve it.',
  APPROVER_NOT_AUTHORIZED: 'Ask someone in the approver group to approve it.',
  APPROVAL_STALE: 'Ask for a fresh approval of the current text.',
  APPROVED_BEFORE_VERIFIED: 'Ask for a fresh approval now that the test has passed on this version.',
  OPEN_ANOMALY_NO_RATIONALE: 'Fix the defect, or record why its residual risk is acceptable.',
  SCOPE_REMOVED: 'Put it back in the release, or have an approver accept the removal with a reason (Gaps to close).',
  UNREADABLE: 'Check that you, or the app, can see the issue.',
};

export const VERDICT_APPEARANCE = {
  TRACED: 'success', GAP: 'removed', INCONCLUSIVE: 'moved',
  READY: 'success', BLOCKED: 'removed',
} as const;
