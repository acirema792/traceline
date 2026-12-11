// Creates the GlucoDose sample project on the current site so anyone can try
// Traceline on an empty Jira. Everything created is labelled as sample data.

import { GLUCODOSE } from '../sample/glucodose';
import { AnomalyRecord, JiraFetch, keys, LINK_TYPES, ProjectConfig, RequirementRecord, ROLE_PROPERTY, Store, TestRecord } from './ports';
import { fingerprint, JiraIssue, searchAll } from './snapshot';

export const SAMPLE_LABEL = 'traceline-sample';

const adf = (text: string) => ({
  type: 'doc', version: 1,
  content: text.split('\n\n').map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
});

async function ok(res: Awaited<ReturnType<JiraFetch>>, what: string) {
  if (!res.ok) throw new Error(`${what} failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  return res.status === 204 ? undefined : res.json();
}

export async function ensureLinkTypes(jira: JiraFetch): Promise<string[]> {
  const existing = (await ok(await jira('/rest/api/3/issueLinkType'), 'Reading link types')).issueLinkTypes as any[];
  const created: string[] = [];
  for (const t of Object.values(LINK_TYPES)) {
    if (existing.some((e) => e.name === t.name)) continue;
    await ok(await jira('/rest/api/3/issueLinkType', { method: 'POST', body: t }), `Creating link type ${t.name}`);
    created.push(t.name);
  }
  return created;
}

async function freeProjectKey(jira: JiraFetch, base: string): Promise<string> {
  for (const k of [base, `${base}2`, `${base}3`, `${base}4`, `${base}5`]) {
    const res = await jira(`/rest/api/3/project/${k}`);
    if (res.status === 404) return k;
  }
  throw new Error('Could not find a free project key for the sample project (tried GLU to GLU5).');
}

async function transitionToDone(jira: JiraFetch, key: string) {
  const t = await ok(await jira(`/rest/api/3/issue/${key}/transitions`), `Reading transitions of ${key}`);
  const done = (t.transitions as any[]).find((x) => x.to?.statusCategory?.key === 'done');
  if (done) await ok(await jira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: done.id } } }), `Closing ${key}`);
}

export interface SeedResult { projectKey: string; version: string; keyMap: Record<string, string>; linkTypesCreated: string[] }

/**
 * @param accountId the person installing the sample; becomes project lead and an approver,
 *                  so they can try approving from the issue panel.
 */
export async function seedSample(jira: JiraFetch, store: Store, accountId: string, progress: (msg: string) => void = () => {}): Promise<SeedResult> {
  const s = GLUCODOSE;
  const linkTypesCreated = await ensureLinkTypes(jira);
  progress('Link types ready');

  const projectKey = await freeProjectKey(jira, 'GLU');
  const project = await ok(await jira('/rest/api/3/project', {
    method: 'POST',
    body: {
      key: projectKey, name: `GlucoDose (Traceline sample${projectKey === 'GLU' ? '' : ` ${projectKey}`})`,
      projectTypeKey: 'software', projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
      leadAccountId: accountId, assigneeType: 'UNASSIGNED',
      description: 'Sample data for Traceline: a fictional insulin dosing app. All people, issues and dates are invented.',
    },
  }), 'Creating the sample project');
  progress(`Project ${projectKey} created`);

  for (const v of [{ name: '2.3.0', released: true }, { name: s.version, released: false }]) {
    await ok(await jira('/rest/api/3/version', { method: 'POST', body: { ...v, projectId: Number(project.id) } }), `Creating version ${v.name}`);
  }

  const priorityFor: Record<string, string> = { Minor: 'Low', Major: 'High', Critical: 'Highest' };
  const items: Array<{ sampleKey: string; fields: any; role?: any }> = [
    ...s.requirements.map((r) => ({ sampleKey: r.key, role: { role: 'requirement', safetyClass: r.safetyClass },
      fields: { issuetype: { name: 'Story' }, summary: r.summary, labels: [SAMPLE_LABEL, 'requirement', `class-${r.safetyClass.toLowerCase()}`],
        description: adf(`Safety class ${r.safetyClass}. Sample requirement for Traceline.`) } })),
    ...s.tests.map((t) => ({ sampleKey: t.key, role: { role: 'test' },
      fields: { issuetype: { name: 'Task' }, summary: `Test: ${t.summary}`, labels: [SAMPLE_LABEL, 'test'], description: adf('Sample verification test.') } })),
    ...s.hazards.map((h) => ({ sampleKey: h.key, role: { role: 'hazard' },
      fields: { issuetype: { name: 'Task' }, summary: `Hazard: ${h.summary}`, labels: [SAMPLE_LABEL, 'hazard'], description: adf('Sample hazard from the risk analysis.') } })),
    ...s.anomalies.map((a) => ({ sampleKey: a.key,
      fields: { issuetype: { name: 'Bug' }, summary: a.summary, labels: [SAMPLE_LABEL], priority: { name: priorityFor[a.severity] }, description: adf('Sample defect.') } })),
  ];

  const keyMap: Record<string, string> = {};
  const idMap: Record<string, string> = {};
  for (let i = 0; i < items.length; i += 50) {
    const batch = items.slice(i, i + 50);
    const res = await ok(await jira('/rest/api/3/issue/bulk', {
      method: 'POST',
      body: { issueUpdates: batch.map((b) => ({ fields: { ...b.fields, project: { key: projectKey }, fixVersions: [{ name: s.version }] } })) },
    }), 'Creating sample issues');
    if (res.errors?.length) throw new Error(`Creating sample issues: ${JSON.stringify(res.errors).slice(0, 300)}`);
    res.issues.forEach((created: any, j: number) => { keyMap[batch[j].sampleKey] = created.key; idMap[batch[j].sampleKey] = created.id; });
  }
  progress(`${items.length} issues created`);

  for (const it of items) {
    if (it.role) await ok(await jira(`/rest/api/3/issue/${keyMap[it.sampleKey]}/properties/${ROLE_PROPERTY}`, { method: 'PUT', body: it.role }), 'Setting roles');
  }

  // Links, read from the requirement's side (see LINK_TYPES).
  const link = async (type: string, inward: string, outward: string) =>
    ok(await jira('/rest/api/3/issueLink', { method: 'POST', body: { type: { name: type }, inwardIssue: { key: inward }, outwardIssue: { key: outward } } }), `Linking ${inward} ${type} ${outward}`);
  for (const l of s.links) {
    if (l.type === 'verifies') await link(LINK_TYPES.verifies.name, keyMap[l.from], keyMap[l.to]);
    else if (l.type === 'relates') await link('Relates', keyMap[l.from], keyMap[l.to]);
  }
  for (const h of s.hazards) for (const c of h.controlledBy) await link(LINK_TYPES.mitigates.name, keyMap[c], keyMap[h.key]);
  for (const a of s.anomalies) for (const r of a.affects) await link(LINK_TYPES.affects.name, keyMap[a.key], keyMap[r]);
  progress('Links created');

  // App-owned history, backdated to tell the sample's story. Fingerprints are of the real issues.
  const created = new Map<string, JiraIssue>();
  for (const issue of await searchAll(jira, `project = "${projectKey}"`)) created.set(issue.key, issue);
  for (const r of s.requirements) {
    const issue = created.get(keyMap[r.key]);
    if (!issue) throw new Error(`Sample issue ${keyMap[r.key]} not found after creation`);
    const hash = fingerprint(issue);
    const rec: RequirementRecord = {
      hash, changedAt: r.changedAt, sampleAuthorId: r.authorId,
      approvals: s.approvals.filter((a) => a.requirementKey === r.key).map((a) => ({ approverId: a.approverId, approvedAt: a.approvedAt, hash })),
    };
    await store.set(keys.requirement(idMap[r.key]), rec);
  }
  for (const t of s.tests) {
    const rec: TestRecord = { runs: t.runs.map((x) => ({ ...x, recordedBy: 'sample', source: 'sample' as const })) };
    await store.set(keys.test(idMap[t.key]), rec);
  }
  for (const a of s.anomalies) {
    if (a.residualRiskRationale) {
      const rec: AnomalyRecord = { rationale: { text: a.residualRiskRationale, by: 'sample-daniel', at: '2026-12-05T16:00:00Z' } };
      await store.set(keys.anomaly(idMap[a.key]), rec);
    }
  }
  const config: ProjectConfig = {
    approverRole: s.approverRole,
    approverIds: [accountId, ...s.people.filter((p) => p.roles.includes(s.approverRole)).map((p) => p.accountId)],
    samplePeople: s.people,
  };
  await store.set(keys.config(projectKey), config);
  progress('History recorded');

  // Every requirement and test Done, like a team that thinks it is ready; the closed defect too.
  for (const r of [...s.requirements, ...s.tests]) await transitionToDone(jira, keyMap[r.key]);
  for (const a of s.anomalies) if (!a.open) await transitionToDone(jira, keyMap[a.key]);
  progress('Workflow statuses set');

  return { projectKey, version: s.version, keyMap, linkTypesCreated };
}
