// Narrow interfaces between Traceline and Forge, so the adapter can be tested
// offline with fakes and the same code runs in resolvers, Rovo actions and the
// workflow validator.

export interface JiraResponse { status: number; ok: boolean; json(): Promise<any>; text(): Promise<string> }
export type JiraFetch = (path: string, init?: { method?: string; body?: unknown }) => Promise<JiraResponse>;

export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>;
  delete(key: string): Promise<void>;
}

/** What Traceline keeps per requirement. Written only by the app. */
export interface RequirementRecord {
  /** sha256 of summary + description as last seen. */
  hash: string;
  /** When the text last changed, as far as Traceline has observed. */
  changedAt: string;
  approvals: Array<{ approverId: string; approvedAt: string; hash: string }>;
  /** Sample data only: the invented author shown instead of the Jira reporter. */
  sampleAuthorId?: string;
}

export interface TestRecord {
  runs: Array<{ version: string; result: 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN'; executedAt: string; recordedBy: string; source: 'manual' | 'ci' | 'sample' }>;
}

export interface AnomalyRecord {
  rationale?: { text: string; by: string; at: string };
}

export interface ProjectConfig {
  /** Name shown for the approver group, e.g. "Quality". */
  approverRole: string;
  /** Account IDs allowed to approve requirements for release. */
  approverIds: string[];
  /** Invented people used by the sample project, shown with "(sample)". */
  samplePeople?: Array<{ accountId: string; displayName: string; roles: string[] }>;
}

export const keys = {
  requirement: (issueId: string) => `req-${issueId}`,
  test: (issueId: string) => `test-${issueId}`,
  anomaly: (issueId: string) => `bug-${issueId}`,
  config: (projectKey: string) => `config-${projectKey}`,
  lastResult: (projectKey: string, version: string) => `result-${projectKey}-${version}`.slice(0, 128),
};

/** The issue property holding an issue's Traceline role; users set it from the issue panel. */
export const ROLE_PROPERTY = 'traceline';
export interface RoleProperty { role: 'requirement' | 'test' | 'hazard'; safetyClass?: 'A' | 'B' | 'C' }

export const LINK_TYPES = {
  verifies: { name: 'Verifies', outward: 'verifies', inward: 'is verified by' },
  // Read from the requirement's side: "GLU-102 mitigates GLU-401" (the hazard).
  mitigates: { name: 'Mitigates', outward: 'mitigates', inward: 'is mitigated by' },
  affects: { name: 'Affects', outward: 'affects', inward: 'is affected by' },
} as const;
