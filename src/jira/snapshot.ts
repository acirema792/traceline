// Reads one Jira release into a ReleaseSnapshot for the engine.
// Issue links, workflow status and priority come from Jira; requirement
// fingerprints, approvals and test runs come from app storage, where only
// Traceline can write them.

import { createHash } from 'node:crypto';
import { DEFAULT_POLICY } from '../engine/evaluate';
import type { Anomaly, Approval, Hazard, Person, ReleaseSnapshot, RemovedRequirement, Requirement, SafetyClass, Severity, TestCase, TraceLink } from '../engine/types';
import {
  AnomalyRecord, HazardRecord, JiraFetch, keys, LINK_TYPES, ProjectConfig, RequirementRecord, ROLE_PROPERTY, RoleProperty, RoleRecord, ScopeRecord, Store, TestRecord,
} from './ports';

const FIELDS = ['summary', 'description', 'reporter', 'creator', 'issuelinks', 'status', 'priority', 'issuetype', 'fixVersions'];

export interface JiraIssue {
  id: string;
  key: string;
  fields: any;
  properties?: Record<string, any>;
}

export function fingerprint(issue: JiraIssue): string {
  return createHash('sha256')
    .update(String(issue.fields.summary ?? ''))
    .update('\n')
    .update(JSON.stringify(issue.fields.description ?? null))
    .digest('hex');
}

export function roleOf(issue: JiraIssue): RoleProperty | undefined {
  const p = issue.properties?.[ROLE_PROPERTY];
  if (!p || !(p.role === 'requirement' || p.role === 'test' || p.role === 'hazard')) return undefined;
  // Anyone who can edit the issue can write the property: only a known class is taken, otherwise C.
  if (p.role !== 'requirement') return { role: p.role };
  return { role: 'requirement', safetyClass: ['A', 'B', 'C'].includes(p.safetyClass) ? p.safetyClass : 'C' };
}

/**
 * The role that counts: the one Traceline stored, if any; otherwise the issue property. An edit to
 * the property can add a role (which only makes the check stricter) but cannot remove or lower one
 * that Traceline recorded.
 */
export async function roleFor(store: Store, issue: JiraIssue): Promise<RoleProperty | undefined> {
  const [rec, known, knownHazard] = await Promise.all([
    store.get<RoleRecord>(keys.role(issue.id)),
    store.get<RequirementRecord>(keys.requirement(issue.id)),
    store.get<HazardRecord>(keys.hazard(issue.id)),
  ]);
  if (rec) return rec.role ? { role: rec.role, ...(rec.role === 'requirement' ? { safetyClass: rec.safetyClass ?? 'C' } : {}) } : undefined;
  // Traceline has tracked this requirement but has no role record for it (marked before roles were
  // app records, or through the API). The editable property can no longer change or drop it: it is
  // a class C requirement until someone sets its role through Traceline.
  if (known) return { role: 'requirement', safetyClass: 'C' };
  // The same for a hazard a check has seen: deleting or changing the property cannot drop it. If the
  // property now says requirement, it is checked as a requirement, and buildSnapshot still checks
  // it as a hazard too (audit F29, verifier probe d1).
  const prop = roleOf(issue);
  if (knownHazard) return prop?.role === 'requirement' ? prop : { role: 'hazard' };
  return prop;
}

const SEVERITY_RANK = { Minor: 0, Major: 1, Critical: 2 } as const;

/** A rationale covers the severity it was written for, or lower. Older records without one still count. */
export function rationaleStillCovers(rec: AnomalyRecord | undefined, issue: JiraIssue): string | undefined {
  const r = rec?.rationale;
  if (!r) return undefined;
  if (r.severity && SEVERITY_RANK[severityOf(issue)] > SEVERITY_RANK[r.severity]) return undefined;
  return r.text;
}

/** A defect is anything that affects a requirement, or any issue type called a bug or defect. */
export function isDefect(issue: JiraIssue): boolean {
  if (/bug|defect|defecto|error/i.test(String(issue.fields.issuetype?.name ?? ''))) return true;
  return linksOf(issue).some((l) => l.type === LINK_TYPES.affects.name && l.direction === 'outward');
}

export function severityOf(issue: JiraIssue): Severity {
  const p = String(issue.fields.priority?.name ?? '').toLowerCase();
  if (p === 'highest' || p === 'blocker' || p === 'critical') return 'Critical';
  if (p === 'high' || p === 'major') return 'Major';
  return 'Minor';
}

/** A check reads at most this many issues; Jira decides the page size, so pages are capped separately. */
const MAX_ISSUES = 2000;
const MAX_PAGES = 500;

/** Every issue matching the JQL. Throws rather than return part of a result too large to read. */
export async function searchAll(jira: JiraFetch, jql: string): Promise<JiraIssue[]> {
  const out: JiraIssue[] = [];
  let nextPageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await jira('/rest/api/3/search/jql', {
      method: 'POST',
      body: { jql, fields: FIELDS, properties: [ROLE_PROPERTY], maxResults: 100, ...(nextPageToken ? { nextPageToken } : {}) },
    });
    if (!res.ok) throw new Error(`Jira search failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
    const body = await res.json();
    out.push(...(body.issues ?? []));
    if (out.length > MAX_ISSUES) break;
    nextPageToken = body.nextPageToken;
    if (!nextPageToken || body.isLast) return out;
  }
  throw new Error(out.length > MAX_ISSUES
    ? `This search matched more than ${MAX_ISSUES} issues, so Traceline cannot check it completely. Split the release, or narrow it.`
    : `Jira returned more than ${MAX_PAGES} pages for this search, so Traceline cannot check it completely. Try again, or narrow it.`);
}

/** Status for the baselines, by category rather than name: "Listo", "Hecho" and "Done" are all done. */
const statusOf = (issue: JiraIssue): string | undefined =>
  issue.fields.status?.statusCategory?.key === 'done' ? 'Done' : issue.fields.status?.name;

const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

export async function fetchByKeys(jira: JiraFetch, wanted: string[]): Promise<Map<string, JiraIssue>> {
  const found = new Map<string, JiraIssue>();
  const batches: string[][] = [];
  for (let i = 0; i < wanted.length; i += 50) batches.push(wanted.slice(i, i + 50));
  // Keys we cannot see simply do not come back; they are reported as unreadable.
  const results = await Promise.all(batches.map((b) => searchAll(jira, `key in (${b.map(quote).join(',')})`)));
  for (const issue of results.flat()) found.set(issue.key, issue);
  return found;
}

interface LinkView { type: string; direction: 'outward' | 'inward'; other: string }
function linksOf(issue: JiraIssue): LinkView[] {
  return (issue.fields.issuelinks ?? []).flatMap((l: any): LinkView[] => {
    if (l.outwardIssue) return [{ type: l.type?.name, direction: 'outward', other: l.outwardIssue.key }];
    if (l.inwardIssue) return [{ type: l.type?.name, direction: 'inward', other: l.inwardIssue.key }];
    return [];
  });
}

export interface SnapshotDeps {
  /** Jira as the person checking: what they cannot see is reported, never assumed fine. */
  jira: JiraFetch;
  /** Jira as the app, to notice release issues the person cannot see. */
  appJira?: JiraFetch;
  store: Store;
  now: () => Date;
}

export async function loadConfig(store: Store, projectKey: string): Promise<ProjectConfig> {
  return (await store.get<ProjectConfig>(keys.config(projectKey))) ?? { approverRole: 'Quality', approverIds: [] };
}

/**
 * Returns the requirement's change time, recording a new fingerprint when the
 * text changed since Traceline last saw it. This is how an edit made outside
 * the app makes earlier test passes and approvals stale.
 */
export async function observeRequirement(store: Store, issue: JiraIssue, now: Date): Promise<RequirementRecord> {
  const k = keys.requirement(issue.id);
  const hash = fingerprint(issue);
  const rec = await store.get<RequirementRecord>(k);
  if (!rec) {
    const fresh: RequirementRecord = { hash, changedAt: now.toISOString(), approvals: [] };
    await store.set(k, fresh);
    return fresh;
  }
  if (rec.hash !== hash) {
    const updated = { ...rec, hash, changedAt: now.toISOString() };
    await store.set(k, updated);
    return updated;
  }
  return rec;
}

/** Everyone Jira's history shows changing the summary or description, however long ago. */
export async function textEditors(jira: JiraFetch, issueKey: string): Promise<string[]> {
  const ids = new Set<string>();
  for (let startAt = 0, page = 0; page < MAX_PAGES; page++) {
    const res = await jira(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/changelog?startAt=${startAt}&maxResults=100`);
    if (!res.ok) throw new Error(`Reading the history of ${issueKey} failed (${res.status}).`);
    const body = await res.json();
    const values: any[] = body.values ?? [];
    for (const h of values) {
      if ((h.items ?? []).some((i: any) => i.field === 'summary' || i.field === 'description') && h.author?.accountId) ids.add(h.author.accountId);
    }
    startAt += values.length;
    if (body.isLast !== false || values.length === 0) return [...ids];
  }
  throw new Error(`${issueKey} has too much history to read completely.`);
}

/**
 * Everyone who wrote the requirement's text: its creator and reporter (the reporter alone can be
 * changed by anyone with edit rights), and everyone Jira's history shows changing the summary or
 * description. Read from Jira each time, so it doesn't depend on which of Traceline's entry points
 * saw an edit first. In the sample, the invented author comes first.
 */
export async function authorsOf(jira: JiraFetch, issue: JiraIssue, rec?: Pick<RequirementRecord, 'sampleAuthorId'>): Promise<string[]> {
  const ids = [rec?.sampleAuthorId, issue.fields.reporter?.accountId, issue.fields.creator?.accountId, ...(await textEditors(jira, issue.key))];
  return [...new Set(ids.filter((x): x is string => !!x))];
}

/** Runs at most `n` calls at once; the rest wait their turn. */
function limiter(n: number) {
  let active = 0;
  const queue: Array<() => void> = [];
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= n) await new Promise<void>((r) => queue.push(r));
    active++;
    try { return await fn(); } finally { active--; queue.shift()?.(); }
  };
}

/** The same store, with reads and writes capped at `n` in flight, so a large release can't flood it. */
function capped(store: Store, n: number): Store {
  const run = limiter(n);
  return {
    get: <T>(k: string) => run(() => store.get<T>(k)),
    set: <T>(k: string, v: T) => run(() => store.set(k, v)),
    delete: (k: string) => run(() => store.delete(k)),
  };
}

export async function buildSnapshot(deps: SnapshotDeps, projectKey: string, version: string): Promise<ReleaseSnapshot> {
  const { jira } = deps;
  const store = capped(deps.store, 32);
  const now = deps.now();
  const config = await loadConfig(store, projectKey);

  const releaseJql = `project = ${quote(projectKey)} AND fixVersion = ${quote(version)} ORDER BY key ASC`;
  // The app's view of the same release, read alongside, to notice what the person checking cannot see.
  const checkHidden = !!deps.appJira && deps.appJira !== jira;
  const [inRelease, appView] = await Promise.all([
    searchAll(jira, releaseJql),
    checkHidden ? searchAll(deps.appJira!, releaseJql) : Promise.resolve([] as JiraIssue[]),
  ]);
  // Jira leaves out links to issues the caller cannot browse. Add them back, so a hidden test,
  // hazard or open defect is reported as unreadable instead of silently missing.
  // Their keys are replaced by "(hidden n)": the person checking learns that something is hidden,
  // not what it is, and those keys are never searched as the user (Jira would refuse the search).
  const aliases = new Map<string, string>();
  const hide = (key: string) => {
    if (!aliases.has(key)) aliases.set(key, `(hidden ${aliases.size + 1})`);
    return aliases.get(key)!;
  };
  const appByKey = new Map(appView.map((i) => [i.key, i]));
  for (const issue of inRelease) {
    const mine = new Set(linksOf(issue).map((l) => `${l.type}|${l.direction}|${l.other}`));
    const extra = (appByKey.get(issue.key)?.fields.issuelinks ?? []).filter((l: any) => {
      const v = linksOf({ ...issue, fields: { issuelinks: [l] } })[0];
      return v && !mine.has(`${v.type}|${v.direction}|${v.other}`);
    }).map((l: any) => ({
      type: l.type,
      ...(l.inwardIssue ? { inwardIssue: { key: hide(l.inwardIssue.key) } } : {}),
      ...(l.outwardIssue ? { outwardIssue: { key: hide(l.outwardIssue.key) } } : {}),
    }));
    if (extra.length) issue.fields = { ...issue.fields, issuelinks: [...(issue.fields.issuelinks ?? []), ...extra] };
  }
  const isAlias = (key: string) => key.startsWith('(hidden ');
  const roles = new Map<string, RoleProperty | undefined>();
  const resolveRoles = (issues: JiraIssue[]) =>
    Promise.all(issues.filter((i) => !roles.has(i.key)).map(async (i) => { roles.set(i.key, await roleFor(store, i)); }));
  const roleOfKey = (key: string) => roles.get(key);
  await resolveRoles(inRelease);
  const reqIssues = inRelease.filter((i) => roleOfKey(i.key)?.role === 'requirement');
  const reqKeys = new Set(reqIssues.map((i) => i.key));
  // Requirements that a check has also seen as hazards: they are checked as both.
  const reqByKey = new Map(reqIssues.map((i) => [i.key, i]));
  const reqHazards = new Set((await Promise.all(reqIssues.map(async (i) => ((await store.get<HazardRecord>(keys.hazard(i.id))) ? i.key : undefined))))
    .filter((k): k is string => !!k));

  // Everything linked to a requirement, plus hazards and tests placed in the release directly.
  const linkedKeys = new Set<string>();
  for (const r of reqIssues) for (const l of linksOf(r)) linkedKeys.add(l.other);
  for (const i of inRelease) if (!reqKeys.has(i.key)) linkedKeys.add(i.key);
  for (const k of reqKeys) linkedKeys.delete(k);
  const others = await fetchByKeys(jira, [...linkedKeys].filter((k) => !isAlias(k)));
  for (const i of inRelease) if (!reqKeys.has(i.key)) others.set(i.key, i);
  await resolveRoles([...others.values()]);
  // Remember every hazard seen, so one marked only through the property stays a hazard (audit F29).
  await Promise.all([...others.values()].filter((i) => roleOfKey(i.key)?.role === 'hazard').map(async (i) => {
    if (!(await store.get<HazardRecord>(keys.hazard(i.id)))) await store.set<HazardRecord>(keys.hazard(i.id), { seenAt: now.toISOString() });
  }));
  // Linked issues a check has seen as hazards that now count as requirements: checked as hazards too,
  // as in-release ones are (verifier probe zz3). An approver's unmark or "test" in the panel still clears it.
  const otherHazards = new Set((await Promise.all([...others.values()].filter((i) => roleOfKey(i.key)?.role === 'requirement')
    .map(async (i) => ((await store.get<HazardRecord>(keys.hazard(i.id))) ? i.key : undefined)))).filter((k): k is string => !!k));

  // The engine checks the latest approval against one author. If that approver wrote any of the
  // text, they are the author that matters; Jira's history is read only for approved requirements.
  const authorFor = new Map<string, string | undefined>();
  const readJira = limiter(8); // Jira calls beyond the release search, capped like storage
  const authorsFor = async (issue: JiraIssue, rec: RequirementRecord) => {
    const latest = [...rec.approvals].sort((a, b) => Date.parse(b.approvedAt) - Date.parse(a.approvedAt))[0];
    const first = rec.sampleAuthorId ?? issue.fields.reporter?.accountId ?? issue.fields.creator?.accountId ?? 'unknown';
    // Independence applies only to some classes; for the rest, who wrote it doesn't change the verdict.
    if (!latest || !DEFAULT_POLICY.independentApprovalFor.includes(roleOfKey(issue.key)?.safetyClass ?? 'C')) return first;
    const authors = await readJira(() => authorsOf(jira, issue, rec)).catch(() => undefined);
    if (!authors) return undefined; // history unreadable: who wrote it is unknown
    return authors.includes(latest.approverId) ? latest.approverId : first;
  };

  // Read every app record the check needs in parallel rounds, not one key at a time.
  const reqRecords = new Map<string, RequirementRecord>();
  const testRecords = new Map<string, TestRecord | undefined>();
  const anomalyRecords = new Map<string, AnomalyRecord | undefined>();
  await Promise.all([
    ...reqIssues.map(async (i) => {
      const rec = await observeRequirement(store, i, now);
      reqRecords.set(i.key, rec);
      authorFor.set(i.key, await authorsFor(i, rec));
    }),
    ...[...others.values()].map(async (i) => {
      const [t, a] = await Promise.all([store.get<TestRecord>(keys.test(i.id)), store.get<AnomalyRecord>(keys.anomaly(i.id))]);
      testRecords.set(i.key, t); anomalyRecords.set(i.key, a);
    }),
  ]);

  const requirements: Requirement[] = [];
  const approvals: Approval[] = [];
  const links: TraceLink[] = [];
  const tests = new Map<string, TestCase>();
  const hazards = new Map<string, Hazard>();
  const anomalies = new Map<string, Anomaly>();
  const accountIds = new Set<string>(config.approverIds);

  const ensureTest = (key: string) => {
    if (tests.has(key)) return;
    const issue = others.get(key);
    if (!issue) { tests.set(key, { key, summary: '(not visible)', runs: [], readable: false }); return; }
    const rec = testRecords.get(key) ?? { runs: [] };
    tests.set(key, {
      key, summary: issue.fields.summary, status: statusOf(issue), readable: true,
      runs: rec.runs.map(({ version: v, result, executedAt }) => ({ version: v, result, executedAt })),
    });
  };

  for (const issue of reqIssues) {
    const rec = reqRecords.get(issue.key)!;
    const role = roleOfKey(issue.key)!;
    // The engine checks the latest approval against one author. If that approver wrote any of the
    // text, they are the author that matters.
    const authorId = authorFor.get(issue.key);
    if (authorId) accountIds.add(authorId);
    requirements.push({
      key: issue.key, summary: issue.fields.summary, safetyClass: role.safetyClass ?? 'C',
      changedAt: rec.changedAt, authorId: authorId ?? 'unknown', status: statusOf(issue),
      // If Jira's history could not be read, nobody can say the approver didn't write it.
      readable: authorFor.has(issue.key) && authorId === undefined ? false : true,
    });
    for (const a of rec.approvals) {
      approvals.push({ requirementKey: issue.key, approverId: a.approverId, approvedAt: a.approvedAt });
      accountIds.add(a.approverId);
    }

    for (const l of linksOf(issue)) {
      const other = others.get(l.other);
      const otherRole = other ? roleOfKey(other.key)?.role : undefined;
      if (l.type === LINK_TYPES.verifies.name && l.direction === 'inward') {
        links.push({ from: l.other, to: issue.key, type: 'verifies' });
        ensureTest(l.other);
      } else if (l.type === LINK_TYPES.mitigates.name && l.direction === 'outward') {
        links.push({ from: l.other, to: issue.key, type: 'mitigates' });
        if (!hazards.has(l.other)) {
          // A hazard is never its own control: a self-link stays unreadable, as before (verifier probe c-self).
          const hz = other ?? (reqHazards.has(l.other) && l.other !== issue.key ? reqByKey.get(l.other) : undefined);
          hazards.set(l.other, hz
            ? { key: l.other, summary: hz.fields.summary, controlledBy: [], readable: true }
            : { key: l.other, summary: '(not visible)', controlledBy: [], readable: false });
        }
      } else if (l.type === LINK_TYPES.affects.name && l.direction === 'inward') {
        if (!other) {
          anomalies.set(l.other, { key: l.other, summary: '(not visible)', severity: 'Minor', open: true, affects: [], readable: false });
          continue;
        }
        const a = anomalies.get(l.other) ?? {
          key: l.other, summary: other.fields.summary, severity: severityOf(other),
          open: other.fields.status?.statusCategory?.key !== 'done', affects: [] as string[], readable: true,
          residualRiskRationale: rationaleStillCovers(anomalyRecords.get(other.key), other),
        };
        a.affects.push(issue.key);
        anomalies.set(l.other, a);
      } else if (l.type === 'Relates' && otherRole === 'test') {
        links.push({ from: l.other, to: issue.key, type: 'relates' });
        ensureTest(l.other);
      }
    }
  }

  // Issues in the release that the person checking cannot see: a hidden requirement or hazard
  // must make the verdict INCONCLUSIVE, never let it be READY.
  // Every requirement in the release by issue id, as the fullest view this check has: the app's when it was read.
  const authorIds = (i: JiraIssue, sample?: string) =>
    [...new Set([sample, i.fields.reporter?.accountId, i.fields.creator?.accountId].filter((x): x is string => !!x))];
  const inScope = new Map<string, ScopeMember>(reqIssues.map((i) => [i.id, {
    key: i.key, summary: String(i.fields.summary ?? ''), safetyClass: roleOfKey(i.key)?.safetyClass ?? 'C', authors: authorIds(i, reqRecords.get(i.key)?.sampleAuthorId),
  }]));
  if (checkHidden) {
    const seen = new Set(inRelease.map((i) => i.key));
    const hidden = appView.filter((i) => !seen.has(i.key));
    const hiddenRoles = await Promise.all(hidden.map((i) => roleFor(store, i)));
    for (const [n, i] of hidden.entries()) {
      const role = hiddenRoles[n];
      if (role?.role === 'requirement') {
        inScope.set(i.id, { key: i.key, summary: String(i.fields.summary ?? ''), safetyClass: role.safetyClass ?? 'C', authors: authorIds(i) });
        requirements.push({ key: hide(i.key), summary: '(not visible to you)', safetyClass: 'C', changedAt: now.toISOString(), authorId: 'unknown', readable: false });
      } else if (role?.role === 'hazard' && !hazards.has(hide(i.key))) {
        if (!(await store.get<HazardRecord>(keys.hazard(i.id)))) await store.set<HazardRecord>(keys.hazard(i.id), { seenAt: now.toISOString() });
        hazards.set(hide(i.key), { key: hide(i.key), summary: '(not visible to you)', controlledBy: [], readable: false });
      }
    }
  }

  // Hazards in the release with no control at all still count.
  for (const issue of [...others.values(), ...reqIssues.filter((i) => reqHazards.has(i.key))]) {
    if ((roleOfKey(issue.key)?.role === 'hazard' || reqHazards.has(issue.key) || otherHazards.has(issue.key)) && !hazards.has(issue.key)) {
      hazards.set(issue.key, { key: issue.key, summary: issue.fields.summary, controlledBy: [], readable: true });
    }
  }
  // Controls that live outside this release: read the hazard's own links.
  for (const h of hazards.values()) {
    const issue = others.get(h.key) ?? (reqHazards.has(h.key) ? reqByKey.get(h.key) : undefined);
    if (!issue) continue;
    for (const l of linksOf(issue)) {
      if (l.type === LINK_TYPES.mitigates.name && l.direction === 'inward' && !reqKeys.has(l.other)) h.controlledBy.push(l.other);
    }
  }

  const removed = await trackScope({ jira, appJira: checkHidden ? deps.appJira : undefined, store, now, readJira, hide }, projectKey, version, inScope);
  for (const r of removed) if (r.acceptance) accountIds.add(r.acceptance.approverId);

  const people = await resolvePeople(jira, config, [...accountIds]);
  return {
    projectKey, version, approverRole: config.approverRole,
    requirements, tests: [...tests.values()], hazards: [...hazards.values()],
    links, approvals, anomalies: [...anomalies.values()], people, removed,
  };
}

type ScopeMember = { key: string; summary: string; safetyClass: SafetyClass; authors: string[] };
const issuePath = (key: string, fields: string) => `/rest/api/3/issue/${encodeURIComponent(key)}?fields=${fields}`;

/**
 * Compares the release's requirements with the ones Traceline saw in it before, records any taken
 * out (or put back), and returns the ones still out, as the person checking may see them.
 * `appJira` is set only when the app's own view of the release was read, so a requirement hidden
 * from the person is never recorded as removed. Without it, an issue that cannot be read is still
 * reported as removed for this check (failing closed) but not recorded.
 */
async function trackScope(
  ctx: { jira: JiraFetch; appJira?: JiraFetch; store: Store; now: Date; readJira: <T>(fn: () => Promise<T>) => Promise<T>; hide: (key: string) => string },
  projectKey: string, version: string, inScope: Map<string, ScopeMember>,
): Promise<RemovedRequirement[]> {
  const { jira, store, now, readJira } = ctx;
  const sk = keys.scope(projectKey, version);
  const scope: ScopeRecord = (await store.get<ScopeRecord>(sk)) ?? { members: {}, removed: {} };
  // Changes are collected and applied to a fresh read just before writing, so a concurrent check or
  // acceptance loses as little as possible (storage has no compare-and-set here).
  const taken: Array<[string, ScopeRecord['removed'][string]]> = [];
  const back: string[] = [];
  const seen: Array<[string, ScopeRecord['members'][string]]> = [];
  const transient: ScopeRecord['removed'] = {};
  // Same project and same version name: another project's "2.4.0" is a different release (verifier S2-1).
  const inRelease = (body: any) => body?.fields?.project?.key === projectKey &&
    (body?.fields?.fixVersions ?? []).some((v: any) => v?.name === version);

  await Promise.all(Object.entries(scope.members).filter(([id]) => !inScope.has(id)).map(async ([id, m]) => {
    // The release search can lag behind an edit: read the issue itself before calling it removed.
    const res = await readJira(() => (ctx.appJira ?? jira)(issuePath(m.key, 'fixVersions,summary,project')));
    if (res.ok) {
      const body = await res.json();
      if (inRelease(body)) return; // still in the release (search lag, or no longer marked as a requirement)
      // Record who edited its text while that history can still be read: if the issue is deleted
      // later, they still may not accept its removal alone (class B and C).
      const editors = await readJira(() => textEditors(ctx.appJira ?? jira, m.key)).catch((): string[] => []);
      const authors = [...new Set([...(m.authors ?? []), ...editors])];
      taken.push([id, { key: m.key, summary: String(body.fields?.summary ?? m.summary), safetyClass: m.safetyClass, removedAt: now.toISOString(), authors }]);
    } else if (res.status === 404 && ctx.appJira) {
      taken.push([id, { key: m.key, summary: m.summary, safetyClass: m.safetyClass, removedAt: now.toISOString(), ...(m.authors ? { authors: m.authors } : {}) }]);
    } else if (res.status === 404) {
      transient[id] = { key: m.key, summary: m.summary, safetyClass: m.safetyClass, removedAt: now.toISOString(), ...(m.authors ? { authors: m.authors } : {}) };
    } else {
      throw new Error(`Reading ${m.key}, which was in ${version}, failed (${res.status}).`);
    }
  }));
  for (const [id, c] of inScope) {
    // Put back in the release: an acceptance of its removal no longer applies.
    if (scope.removed[id]) back.push(id);
    const m = scope.members[id];
    if (!m || m.key !== c.key || m.summary !== c.summary || m.safetyClass !== c.safetyClass || String(m.authors) !== String(c.authors)) seen.push([id, { ...c, since: m?.since ?? now.toISOString() }]);
  }
  if (taken.length || back.length || seen.length) {
    const latest: ScopeRecord = (await store.get<ScopeRecord>(sk)) ?? { members: {}, removed: {} };
    latest.members ??= {}; latest.removed ??= {};
    for (const [id, r] of taken) { delete latest.members[id]; if (!latest.removed[id]) latest.removed[id] = r; }
    for (const id of back) delete latest.removed[id];
    for (const [id, m] of seen) latest.members[id] = { ...m, since: latest.members[id]?.since ?? m.since };
    await store.set(sk, latest);
    Object.assign(scope, latest);
  }

  const out = Object.entries({ ...scope.removed, ...transient });
  return Promise.all(out.sort(([, a], [, b]) => (a.key < b.key ? -1 : 1)).map(async ([, r]): Promise<RemovedRequirement> => {
    const mine = await readJira(() => jira(issuePath(r.key, 'summary')));
    const base = { safetyClass: r.safetyClass, removedAt: r.removedAt, ...(r.acceptance ? { acceptance: r.acceptance } : {}) };
    if (mine.ok) return { ...base, key: r.key, summary: String((await mine.json()).fields?.summary ?? r.summary), readable: true };
    // Hidden from the person but readable by the app: say that something is hidden, not what it is.
    // Its key is shown only when the app, too, is told it doesn't exist; an app read that errors
    // could be hiding a visible issue (verifier S3-3).
    const app = ctx.appJira ? await readJira(() => ctx.appJira!(issuePath(r.key, 'summary'))) : undefined;
    if (app && app.status !== 404) return { ...base, key: ctx.hide(r.key), summary: '(not visible to you)', readable: false };
    return { ...base, key: r.key, summary: '(no longer readable)', readable: false };
  }));
}

async function resolvePeople(jira: JiraFetch, config: ProjectConfig, ids: string[]): Promise<Person[]> {
  const approvers = new Set(config.approverIds);
  const sample = new Map((config.samplePeople ?? []).map((p) => [p.accountId, p]));
  const found = await Promise.all(ids.filter((id) => id !== 'unknown').map(async (id): Promise<Person | undefined> => {
    const s = sample.get(id);
    if (s) return { ...s, displayName: `${s.displayName} (sample)` };
    const res = await jira(`/rest/api/3/user?accountId=${encodeURIComponent(id)}`);
    if (!res.ok) return undefined; // unknown account: the engine reports approvals by it as INCONCLUSIVE
    const u = await res.json();
    return { accountId: id, displayName: u.displayName ?? id, roles: approvers.has(id) ? [config.approverRole] : [] };
  }));
  return found.filter((p): p is Person => !!p);
}
