// Traceline's normalized view of one release. Adapters (Jira, Confluence, the
// sample data) fill this in; the engine only reads it, so every verdict can be
// reproduced offline from a snapshot.

export type SafetyClass = 'A' | 'B' | 'C';

export interface Person {
  accountId: string;
  displayName: string;
  /** Project roles the person holds, read from Jira (e.g. "Quality"). */
  roles: string[];
}

export interface Requirement {
  key: string;
  summary: string;
  safetyClass: SafetyClass;
  /** Last change to the requirement's text or acceptance criteria (ISO 8601). */
  changedAt: string;
  authorId: string;
  /** Jira workflow status, kept only so baselines can be compared; the engine ignores it. */
  status?: string;
  /** False when the issue could not be read (permissions, deleted). */
  readable: boolean;
}

export type TestResult = 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN';

export interface TestRun {
  /** Release version the run was executed against. */
  version: string;
  result: TestResult;
  executedAt: string;
}

export interface TestCase {
  key: string;
  summary: string;
  /** Runs, any order. The engine uses the latest run for the release under check. */
  runs: TestRun[];
  status?: string;
  readable: boolean;
}

export interface Hazard {
  key: string;
  summary: string;
  /** Requirement keys that are the risk control measures for this hazard. */
  controlledBy: string[];
  readable: boolean;
}

export type LinkType = 'verifies' | 'mitigates' | 'relates';

export interface TraceLink {
  /** Test key for "verifies"; hazard key for "mitigates"; anything for "relates". */
  from: string;
  /** Requirement key. */
  to: string;
  type: LinkType;
}

export interface Approval {
  requirementKey: string;
  approverId: string;
  approvedAt: string;
}

export type Severity = 'Minor' | 'Major' | 'Critical';

export interface Anomaly {
  key: string;
  summary: string;
  severity: Severity;
  open: boolean;
  /** Requirement keys the defect affects. */
  affects: string[];
  /** Documented evaluation that the residual anomaly does not add unacceptable risk. */
  residualRiskRationale?: string;
  readable: boolean;
}

/**
 * A requirement Traceline saw in this release in an earlier check that is no longer in it (its fix
 * version was changed or cleared, or the issue was deleted). Taking a requirement out of a release
 * is a scope decision, so it counts as a gap until an approver accepts it with a reason.
 */
export interface RemovedRequirement {
  key: string;
  summary: string;
  safetyClass: SafetyClass;
  /** When a check first found it gone (ISO 8601). */
  removedAt: string;
  /** False when the issue can no longer be read (deleted, or moved out of reach). */
  readable: boolean;
  acceptance?: { approverId: string; acceptedAt: string; reason: string };
}

export interface ReleaseSnapshot {
  projectKey: string;
  version: string;
  /** Role whose members may approve requirements for release. */
  approverRole: string;
  requirements: Requirement[];
  tests: TestCase[];
  hazards: Hazard[];
  links: TraceLink[];
  approvals: Approval[];
  anomalies: Anomaly[];
  people: Person[];
  /** Requirements taken out of the release since Traceline first saw them in it. Missing means none. */
  removed?: RemovedRequirement[];
}

export type RuleId =
  | 'NO_TEST'
  | 'TEST_NOT_PASSED'
  | 'TEST_WRONG_VERSION'
  | 'STALE_VERIFICATION'
  | 'APPROVED_BEFORE_VERIFIED'
  | 'NO_RISK_CONTROL_LINK'
  | 'HAZARD_CONTROL_UNVERIFIED'
  | 'NO_APPROVAL'
  | 'SELF_APPROVAL'
  | 'APPROVER_NOT_AUTHORIZED'
  | 'APPROVAL_STALE'
  | 'OPEN_ANOMALY_NO_RATIONALE'
  | 'SCOPE_REMOVED'
  | 'UNREADABLE';

export type FindingKind = 'GAP' | 'INCONCLUSIVE';

export interface Finding {
  rule: RuleId;
  kind: FindingKind;
  /** The requirement (or hazard) the finding is about. */
  subject: string;
  /** Issue keys that back the finding, so the UI and Rovo can cite them. */
  evidence: string[];
  message: string;
}

export type RequirementVerdict = 'TRACED' | 'GAP' | 'INCONCLUSIVE';
export type ReleaseVerdict = 'READY' | 'BLOCKED' | 'INCONCLUSIVE';

export interface RequirementResult {
  key: string;
  summary: string;
  safetyClass: SafetyClass;
  verdict: RequirementVerdict;
  tests: string[];
  hazards: string[];
  approvedBy?: string;
  findings: Finding[];
}

export interface ReleaseResult {
  projectKey: string;
  version: string;
  verdict: ReleaseVerdict;
  requirements: RequirementResult[];
  /** Findings not tied to one requirement (hazards, anomalies). */
  releaseFindings: Finding[];
  counts: { traced: number; gap: number; inconclusive: number; total: number };
  checkedAt: string;
  engineVersion: string;
}
