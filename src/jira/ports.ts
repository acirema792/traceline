// Narrow interfaces between Traceline and Forge, so the adapter can be tested
// offline with fakes and the same code runs in resolvers, Rovo actions and the
// workflow validator.

import { createHash } from 'node:crypto';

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
  runs: Array<{ version: string; result: 'PASS' | 'FAIL' | 'BLOCKED' | 'NOT_RUN'; executedAt: string; recordedBy: string; source: 'manual' | 'ci' | 'sample'; build?: string; commit?: string; commentId?: string }>;
}

/**
 * An issue's Traceline role as the app last set it. This, not the issue property, is what counts:
 * anyone who can edit an issue can edit its properties, but only Traceline writes app storage.
 * `role: null` means Traceline was told the issue has no role.
 */
/** A hazard Traceline has seen in a check. Its role no longer follows the editable issue property. */
export interface HazardRecord { seenAt: string }

export interface RoleRecord {
  role: RoleProperty['role'] | null;
  safetyClass?: RoleProperty['safetyClass'];
  by: string;
  at: string;
}

export interface AnomalyRecord {
  /** `severity` is the defect's severity when the rationale was written; a later rise voids it. */
  rationale?: { text: string; by: string; at: string; severity?: 'Minor' | 'Major' | 'Critical' };
}

/**
 * The requirements Traceline has seen in one release, by issue id, and the ones taken out since.
 * Written only by the app. A requirement found missing is moved from `members` to `removed`; one
 * put back is moved back, and any acceptance of its removal is dropped.
 */
export interface ScopeRecord {
  /** `authors`: reporter, creator (and the sample's invented author) as last seen, kept so a deleted requirement's author is still known. */
  members: Record<string, { key: string; summary: string; safetyClass: 'A' | 'B' | 'C'; since: string; authors?: string[] }>;
  removed: Record<string, {
    key: string; summary: string; safetyClass: 'A' | 'B' | 'C'; removedAt: string; authors?: string[];
    acceptance?: { approverId: string; acceptedAt: string; reason: string };
  }>;
}

export interface ProjectConfig {
  /** Name shown for the approver group, e.g. "Quality". */
  approverRole: string;
  /** Account IDs allowed to approve requirements for release. */
  approverIds: string[];
  /** Account IDs allowed to record test results. Until an admin names any, nobody can. */
  testerIds?: string[];
  /** Invented people used by the sample project, shown with "(sample)". */
  samplePeople?: Array<{ accountId: string; displayName: string; roles: string[] }>;
}

export const keys = {
  requirement: (issueId: string) => `req-${issueId}`,
  test: (issueId: string) => `test-${issueId}`,
  role: (issueId: string) => `role-${issueId}`,
  anomaly: (issueId: string) => `bug-${issueId}`,
  hazard: (issueId: string) => `hazard-${issueId}`,
  config: (projectKey: string) => `config-${projectKey}`,
  /** The Jira task filed for one issue's gaps in one release, so asking twice doesn't file it twice. */
  fixTask: (issueKey: string, version: string) => `fixtask-${issueKey}-${createHash('sha256').update(version).digest('hex').slice(0, 24)}`,
  /** Version names may hold characters storage keys can't, so the name is hashed. */
  scope: (projectKey: string, version: string) => `scope-${projectKey}-${createHash('sha256').update(version).digest('hex').slice(0, 24)}`,
};

/** The issue property mirroring an issue's Traceline role (for search and other tools). The app's RoleRecord is what counts. */
export const ROLE_PROPERTY = 'traceline';
export interface RoleProperty { role: 'requirement' | 'test' | 'hazard'; safetyClass?: 'A' | 'B' | 'C' }

export const LINK_TYPES = {
  verifies: { name: 'Verifies', outward: 'verifies', inward: 'is verified by' },
  // Read from the requirement's side: "GLU-102 mitigates GLU-401" (the hazard).
  mitigates: { name: 'Mitigates', outward: 'mitigates', inward: 'is mitigated by' },
  affects: { name: 'Affects', outward: 'affects', inward: 'is affected by' },
} as const;
