// The Forge entry points, run with Forge's modules replaced by the fake Jira and an in-memory store,
// so a resolver that drops or renames a field fails here even when the service it calls is right.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeJira, MemStore } from './fake-jira';
import { seedSample } from '../src/jira/seed';

const h = vi.hoisted(() => ({ jira: null as any, store: null as any, secrets: null as any, defs: {} as Record<string, (req: any) => Promise<any>> }));
vi.mock('@forge/resolver', () => ({
  default: class { define(name: string, fn: any) { h.defs[name] = fn; } getDefinitions() { return h.defs; } },
}));
vi.mock('../src/forge/adapters', () => ({
  jiraAsUser: (p: string, i?: any) => h.jira.fetch(p, i),
  jiraAsApp: (p: string, i?: any) => h.jira.appFetch(p, i),
  kvsStore: { get: (k: string) => h.store.get(k), set: (k: string, v: unknown) => h.store.set(k, v), delete: (k: string) => h.store.delete(k) },
  kvsSecrets: { get: (k: string) => h.secrets.get(k), set: (k: string, v: unknown) => h.secrets.set(k, v), delete: (k: string) => h.secrets.delete(k) },
}));

const call = (name: string, payload: object, accountId = 'me') => h.defs[name]({ payload, context: { accountId } });

beforeEach(async () => {
  h.jira = new FakeJira(); h.store = new MemStore(); h.secrets = new MemStore();
  await seedSample(h.jira.appFetch, h.store, 'me');
  await import('../src/index');
});

describe('resolvers pass every field through (verifier: testers were dropped)', () => {
  it('saveSettings keeps the testers the settings page sends', async () => {
    h.jira.adminOf.add('GLU');
    const r = await call('saveSettings', { projectKey: 'GLU', approverRole: 'Quality', approverIds: ['me'], testerIds: ['ana'] });
    expect(r.ok).toBe(true);
    expect(r.data.testerIds).toEqual(['ana']);
    expect((await call('getSettings', { projectKey: 'GLU' })).data.testerIds).toEqual(['ana']);
  });

  it('recordRun records as the signed-in person, and refuses someone who is not a tester', async () => {
    const key = [...h.jira.issues.values()].find((i: any) => i.properties.traceline?.role === 'test')!.key;
    expect((await call('recordRun', { issueKey: key, version: '2.4.0', result: 'PASS' }, 'stranger')).error).toMatch(/testers/);
    expect((await call('recordRun', { issueKey: key, version: '2.4.0', result: 'PASS' }, 'me')).ok).toBe(true);
    const runs = (await call('issueState', { issueKey: key }, 'me')).data.runs;
    expect(runs.some((r: any) => r.recordedBy === 'me' && r.recordedByName === 'Judge Person')).toBe(true);
    h.jira.noEdit.add(key);
    expect((await call('recordRun', { issueKey: key, version: '2.4.0', result: 'PASS' }, 'me')).error).toMatch(/cannot edit/);
  });
});

// Audit F33: the Rovo actions, the trigger and the validator, called the way Forge calls them.
describe('Rovo actions, trigger and validator entry points', () => {
  const byRole = (role: string) => [...h.jira.issues.values()].filter((i: any) => i.properties.traceline?.role === role) as any[];
  const inRelease = (i: any) => (i.fields.fixVersions ?? []).some((v: any) => v.name === '2.4.0');
  const mod = () => import('../src/index');

  it('checkReleaseAction takes the project from the Rovo context, upper-cased, and reports the engine count', async () => {
    const text = await (await mod()).checkReleaseAction({ version: ' 2.4.0 ', context: { jira: { projectKey: ' glu ' } } });
    expect(text).toContain('Traceline verdict for GLU “2.4.0”: BLOCKED.');
    expect(text).toContain('Gaps to close: 12 ');
  });

  it('checkReleaseAction: a release with nothing in it is never READY, and no project is a message, not a throw', async () => {
    const { checkReleaseAction } = await mod();
    expect(await checkReleaseAction({ projectKey: 'GLU', version: '9.9.9' })).toContain('GLU “9.9.9”: INCONCLUSIVE.');
    expect(await checkReleaseAction({ version: '2.4.0' })).toMatch(/^Traceline (could not do that|hit an error): /);
  });

  it('traceRequirementAction traces a requirement from the context key, and refuses a test', async () => {
    const { traceRequirementAction } = await mod();
    const req = byRole('requirement').find(inRelease)!;
    const text = await traceRequirementAction({ context: { jira: { issueKey: req.key.toLowerCase() } } });
    expect(text.startsWith(`${req.key} in GLU “2.4.0”: `)).toBe(true);
    const test = byRole('test')[0];
    expect(await traceRequirementAction({ issueKey: test.key })).toBe(`${test.key} is not marked as a requirement in Traceline.`);
  });

  it('onIssueUpdated re-fingerprints a requirement whose summary changed', async () => {
    const req = byRole('requirement').find(inRelease)!;
    const before: any = await h.store.get(`req-${req.id}`);
    req.fields.summary += ' (edited)';
    await (await mod()).onIssueUpdated({ issue: { key: req.key }, changelog: { items: [{ field: 'summary' }] } });
    const after: any = await h.store.get(`req-${req.id}`);
    expect(after.hash).not.toBe(before.hash);
  });

  it('validateRelease reads args.issue.key and blocks while the release has gaps; no key blocks too', async () => {
    const { validateRelease } = await mod();
    const req = byRole('requirement').find(inRelease)!;
    const out = await validateRelease({ issue: { key: req.key } });
    expect(out.result).toBe(false);
    expect(out.errorMessage).toMatch(/^Traceline: GLU 2\.4\.0 is BLOCKED: 12 gaps to close/);
    expect((await validateRelease({})).result).toBe(false);
  });
});

// Audit F39: the two refusals in the Forge resolvers themselves (src/index.ts).
describe('resolver refusals (audit F39)', () => {
  it('a project whose versions cannot be read is refused by name, not crashed on (mutation R01)', async () => {
    const r = await call('versions', { projectKey: 'NOPE' });
    expect(r.ok).toBe(false);
    expect(r.refused).toBe(true);
    expect(r.error).toMatch(/Cannot read versions of NOPE \(404\)/);
  });

  it('one admin cannot drive another admin\'s sample creation while it runs (mutation R02)', async () => {
    h.jira.jiraAdmin = true;
    expect((await call('seedStart', {}, 'me')).data.state).toBe('running');
    const r = await call('seedStep', {}, 'other-admin');
    expect(r.ok).toBe(false);
    expect(r.refused).toBe(true);
    expect(r.error).toMatch(/Someone else is creating the sample project/);
    const status = await h.store.get('seed-status');
    expect(status.state).toBe('running');
    expect(status.seed.step).toBe(0);
    expect(status.seed.accountId).toBe('me');
  });
});

describe('signed release records through the resolvers and the agent', () => {
  it('signs as the signed-in approver, lists, returns and compares the record', async () => {
    expect((await call('signRecord', { projectKey: 'GLU', version: '2.4.0' }, 'stranger')).error).toMatch(/Only Quality approvers can sign/);
    const s = await call('signRecord', { projectKey: 'GLU', version: '2.4.0' }, 'me');
    expect(s.data).toMatchObject({ n: 1, meaning: 'Evidence snapshot', verdict: 'BLOCKED', gaps: 12, signer: 'Judge Person' });
    const l = await call('records', { projectKey: 'GLU', version: '2.4.0' });
    expect(l.data.records.map((r: any) => r.n)).toEqual([1]);
    expect(l.data.key.keyId).toBe(s.data.keyId);
    expect((await call('getRecord', { projectKey: 'GLU', version: '2.4.0', n: 1 })).data.head).toBe(s.data.head);
    expect((await call('compareRecord', { projectKey: 'GLU', version: '2.4.0' })).data).toMatchObject({ unchanged: true, verification: { valid: true } });
    expect((await call('getRecord', { projectKey: 'GLU', version: '9.9.9' })).error).toMatch(/No signed record/);
  });

  it('the agent says whether Jira still matches the signed record, and stays silent when there is none', async () => {
    const { checkReleaseAction } = await import('../src/index');
    expect(await checkReleaseAction({ projectKey: 'GLU', version: '2.4.0' })).not.toContain('Signed release record');
    await call('signRecord', { projectKey: 'GLU', version: '2.4.0' }, 'me');
    expect(await checkReleaseAction({ projectKey: 'GLU', version: '2.4.0' })).toMatch(/Signed release record: .*Jira still holds exactly the evidence that was signed/s);
    const req = [...h.jira.issues.values()].find((i: any) => i.properties.traceline?.role === 'requirement') as any;
    req.fields.summary = req.fields.summary + ' (edited)';
    const text = await checkReleaseAction({ projectKey: 'GLU', version: '2.4.0' });
    expect(text).toContain('Traceline verdict for GLU “2.4.0”');
    expect(text).toMatch(/Jira has changed since it was signed .*summary changed since the record/s);
  });

  it('the agent never shows a record that covers issues the person asking cannot see', async () => {
    const { checkReleaseAction } = await import('../src/index');
    await call('signRecord', { projectKey: 'GLU', version: '2.4.0' }, 'me');
    const req = [...h.jira.issues.values()].find((i: any) => i.properties.traceline?.role === 'requirement') as any;
    h.jira.hiddenFromUser.add(req.key);
    const text = await checkReleaseAction({ projectKey: 'GLU', version: '2.4.0' });
    // Not even that a record exists (verifier 4, attempt 2, finding 5).
    expect(text).toContain('Traceline verdict for GLU “2.4.0”');
    expect(text).not.toContain('Signed release record');
    expect((await call('getRecord', { projectKey: 'GLU', version: '2.4.0' }, 'outsider')).error).toMatch(/cannot see in Jira/);
    expect((await call('records', { projectKey: 'GLU', version: '2.4.0' }, 'outsider')).data.records).toEqual([]);
  });

  it('a broken record lookup never hides the verdict', async () => {
    const { checkReleaseAction } = await import('../src/index');
    await call('signRecord', { projectKey: 'GLU', version: '2.4.0' }, 'me');
    h.secrets.get = async () => { throw new Error('secret store down'); };
    const text = await checkReleaseAction({ projectKey: 'GLU', version: '2.4.0' });
    expect(text).toContain('Traceline verdict for GLU “2.4.0”: BLOCKED.');
    expect(text).toContain('Signed release record: could not be checked (secret store down).');
  });
});
