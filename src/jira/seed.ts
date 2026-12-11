// Creates the GlucoDose sample project on the current site so anyone can try
// Traceline on an empty Jira. Everything created is labelled as sample data.

import { GLUCODOSE } from '../sample/glucodose';
import { AnomalyRecord, JiraFetch, keys, LINK_TYPES, ProjectConfig, RequirementRecord, ROLE_PROPERTY, RoleRecord, Store, TestRecord } from './ports';
import { fingerprint, JiraIssue, searchAll } from './snapshot';

export const SAMPLE_LABEL = 'traceline-sample';

const adf = (text: string) => ({
  type: 'doc', version: 1,
  content: text.split('\n\n').map((p) => ({ type: 'paragraph', content: [{ type: 'text', text: p }] })),
});

async function ok(res: Awaited<ReturnType<JiraFetch>>, what: string) {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what} failed (${res.status}): ${text.slice(0, 300)}`);
  // Several Jira writes (issue links, properties, transitions) succeed with an empty body.
  return text.trim() ? JSON.parse(text) : undefined;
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

/**
 * Creates the sample project under the first free key. A project in Jira's trash still holds its
 * key and name although GET /project/{key} answers 404, so a 400 "already exists" moves on too.
 */
async function createSampleProject(jira: JiraFetch, accountId: string): Promise<{ id: string; key: string }> {
  for (const key of ['GLU', 'GLU2', 'GLU3', 'GLU4', 'GLU5', 'GLU6', 'GLU7', 'GLU8', 'GLU9']) {
    if ((await jira(`/rest/api/3/project/${key}`)).status !== 404) continue;
    const res = await jira('/rest/api/3/project', {
      method: 'POST',
      body: {
        key, name: `GlucoDose (Traceline sample${key === 'GLU' ? '' : ` ${key}`})`,
        projectTypeKey: 'software', projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic',
        leadAccountId: accountId, assigneeType: 'UNASSIGNED',
        description: 'Sample data for Traceline: a fictional insulin dosing app. All people, issues and dates are invented.',
      },
    });
    const text = await res.text();
    if (res.ok) return { id: String(JSON.parse(text).id), key };
    if (res.status === 400 && /projectKey|projectName/.test(text) && /exist|uses this project key/i.test(text)) continue;
    throw new Error(`Creating the sample project failed (${res.status}): ${text.slice(0, 300)}`);
  }
  throw new Error('Could not find a free project key for the sample project (tried GLU to GLU9). Empty the Jira trash or delete old samples.');
}

async function transitionToDone(jira: JiraFetch, key: string) {
  const t = await ok(await jira(`/rest/api/3/issue/${key}/transitions`), `Reading transitions of ${key}`);
  const done = (t.transitions as any[]).find((x) => x.to?.statusCategory?.key === 'done');
  if (done) await ok(await jira(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: { transition: { id: done.id } } }), `Closing ${key}`);
}

export interface SeedResult { projectKey: string; version: string; keyMap: Record<string, string>; linkTypesCreated: string[] }

/** Seeding runs as short resumable steps so each Forge invocation stays well under its time limit. */
export interface SeedState {
  step: number;
  accountId: string;
  projectKey?: string;
  keyMap: Record<string, string>;
  idMap: Record<string, string>;
  linkTypesCreated: string[];
  log: string[];
}
export const SEED_STEPS = 7;
export const newSeedState = (accountId: string): SeedState => ({ step: 0, accountId, keyMap: {}, idMap: {}, linkTypesCreated: [], log: [] });

const priorityFor: Record<string, string> = { Minor: 'Low', Major: 'High', Critical: 'Highest' };
function sampleItems() {
  const s = GLUCODOSE;
  return [
    ...s.requirements.map((r) => ({ sampleKey: r.key, role: { role: 'requirement', safetyClass: r.safetyClass } as any,
      fields: { issuetype: { name: 'Story' }, summary: r.summary, labels: [SAMPLE_LABEL, 'requirement', `class-${r.safetyClass.toLowerCase()}`],
        description: adf(`Safety class ${r.safetyClass}. Sample requirement for Traceline.`) } })),
    ...s.tests.map((t) => ({ sampleKey: t.key, role: { role: 'test' } as any,
      fields: { issuetype: { name: 'Task' }, summary: `Test: ${t.summary}`, labels: [SAMPLE_LABEL, 'test'], description: adf('Sample verification test.') } })),
    ...s.hazards.map((h) => ({ sampleKey: h.key, role: { role: 'hazard' } as any,
      fields: { issuetype: { name: 'Task' }, summary: `Hazard: ${h.summary}`, labels: [SAMPLE_LABEL, 'hazard'], description: adf('Sample hazard from the risk analysis.') } })),
    ...s.anomalies.map((a) => ({ sampleKey: a.key, role: undefined as any,
      fields: { issuetype: { name: 'Bug' }, summary: a.summary, labels: [SAMPLE_LABEL], priority: { name: priorityFor[a.severity] }, description: adf('Sample defect.') } })),
  ];
}

/** Runs the next step and returns the new state. step === SEED_STEPS means done. */
export async function seedStep(jira: JiraFetch, store: Store, st: SeedState): Promise<SeedState> {
  const s = GLUCODOSE;
  const next = { ...st, log: [...st.log] };
  const projectKey = st.projectKey!;
  switch (st.step) {
    case 0: {
      next.linkTypesCreated = await ensureLinkTypes(jira);
      const project = await createSampleProject(jira, st.accountId);
      next.projectKey = project.key;
      for (const v of [{ name: '2.3.0', released: true }, { name: s.version, released: false }]) {
        await ok(await jira('/rest/api/3/version', { method: 'POST', body: { ...v, projectId: Number(project.id) } }), `Creating version ${v.name}`);
      }
      next.log.push(`Project ${next.projectKey} and releases 2.3.0, ${s.version} created`);
      break;
    }
    case 1: {
      const items = sampleItems();
      for (let i = 0; i < items.length; i += 50) {
        const batch = items.slice(i, i + 50);
        const res = await ok(await jira('/rest/api/3/issue/bulk', {
          method: 'POST',
          body: { issueUpdates: batch.map((b) => ({ fields: { ...b.fields, project: { key: projectKey }, fixVersions: [{ name: s.version }] } })) },
        }), 'Creating sample issues');
        if (res.errors?.length) throw new Error(`Creating sample issues: ${JSON.stringify(res.errors).slice(0, 300)}`);
        res.issues.forEach((c: any, j: number) => { next.keyMap[batch[j].sampleKey] = c.key; next.idMap[batch[j].sampleKey] = c.id; });
      }
      next.log.push(`${items.length} issues created`);
      break;
    }
    case 2: {
      for (const it of sampleItems()) {
        if (!it.role) continue;
        await ok(await jira(`/rest/api/3/issue/${st.keyMap[it.sampleKey]}/properties/${ROLE_PROPERTY}`, { method: 'PUT', body: it.role }), 'Setting roles');
        const rec: RoleRecord = { role: it.role.role, ...(it.role.safetyClass ? { safetyClass: it.role.safetyClass } : {}), by: 'sample', at: new Date().toISOString() };
        await store.set(keys.role(st.idMap[it.sampleKey]), rec);
      }
      next.log.push('Requirements, tests and hazards marked');
      break;
    }
    case 3: {
      const k = st.keyMap;
      // Links, read from the requirement's side (see LINK_TYPES).
      const link = async (type: string, inward: string, outward: string) =>
        ok(await jira('/rest/api/3/issueLink', { method: 'POST', body: { type: { name: type }, inwardIssue: { key: inward }, outwardIssue: { key: outward } } }), `Linking ${inward} ${type} ${outward}`);
      for (const l of s.links) {
        if (l.type === 'verifies') await link(LINK_TYPES.verifies.name, k[l.from], k[l.to]);
        else if (l.type === 'relates') await link('Relates', k[l.from], k[l.to]);
      }
      for (const h of s.hazards) for (const c of h.controlledBy) await link(LINK_TYPES.mitigates.name, k[c], k[h.key]);
      for (const a of s.anomalies) for (const r of a.affects) await link(LINK_TYPES.affects.name, k[a.key], k[r]);
      next.log.push('Trace links created');
      break;
    }
    case 4: {
      // App-owned history, backdated to tell the sample's story. Fingerprints are of the real issues.
      const created = new Map<string, JiraIssue>();
      for (const issue of await searchAll(jira, `project = "${projectKey}"`)) created.set(issue.key, issue);
      for (const r of s.requirements) {
        const issue = created.get(st.keyMap[r.key]);
        if (!issue) throw new Error(`Sample issue ${st.keyMap[r.key]} not found after creation`);
        const hash = fingerprint(issue);
        const rec: RequirementRecord = {
          hash, changedAt: r.changedAt, sampleAuthorId: r.authorId,
          approvals: s.approvals.filter((a) => a.requirementKey === r.key).map((a) => ({ approverId: a.approverId, approvedAt: a.approvedAt, hash })),
        };
        await store.set(keys.requirement(st.idMap[r.key]), rec);
      }
      for (const t of s.tests) {
        const rec: TestRecord = { runs: t.runs.map((x) => ({ ...x, recordedBy: 'sample', source: 'sample' as const })) };
        await store.set(keys.test(st.idMap[t.key]), rec);
      }
      for (const a of s.anomalies) {
        if (a.residualRiskRationale) {
          const rec: AnomalyRecord = { rationale: { text: a.residualRiskRationale, by: 'sample-daniel', at: '2026-12-05T16:00:00Z', severity: a.severity } };
          await store.set(keys.anomaly(st.idMap[a.key]), rec);
        }
      }
      const config: ProjectConfig = {
        approverRole: s.approverRole,
        approverIds: [st.accountId, ...s.people.filter((p) => p.roles.includes(s.approverRole)).map((p) => p.accountId)],
        // Whoever creates the sample can record results in it, to try the gate end to end.
        testerIds: [st.accountId],
        samplePeople: s.people,
      };
      await store.set(keys.config(projectKey), config);
      next.log.push('Test runs, approvals and history recorded');
      break;
    }
    case 5: {
      // Every requirement and test Done, like a team that thinks it is ready; the closed defect too.
      for (const r of s.requirements) await transitionToDone(jira, st.keyMap[r.key]);
      for (const a of s.anomalies) if (!a.open) await transitionToDone(jira, st.keyMap[a.key]);
      next.log.push('Requirements moved to Done');
      break;
    }
    case 6: {
      for (const t of s.tests) await transitionToDone(jira, st.keyMap[t.key]);
      next.log.push('Tests moved to Done');
      break;
    }
    default:
      return st;
  }
  next.step = st.step + 1;
  return next;
}

/**
 * Runs every step in one go (tests, scripts).
 * @param accountId the person installing the sample; becomes project lead and an approver,
 *                  so they can try approving from the issue panel.
 */
export async function seedSample(jira: JiraFetch, store: Store, accountId: string): Promise<SeedResult> {
  let st = newSeedState(accountId);
  while (st.step < SEED_STEPS) st = await seedStep(jira, store, st);
  return { projectKey: st.projectKey!, version: GLUCODOSE.version, keyMap: st.keyMap, linkTypesCreated: st.linkTypesCreated };
}
