// The Forge entry points, run with Forge's modules replaced by the fake Jira and an in-memory store,
// so a resolver that drops or renames a field fails here even when the service it calls is right.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeJira, MemStore } from './fake-jira';
import { seedSample } from '../src/jira/seed';

const h = vi.hoisted(() => ({ jira: null as any, store: null as any, defs: {} as Record<string, (req: any) => Promise<any>> }));
vi.mock('@forge/resolver', () => ({
  default: class { define(name: string, fn: any) { h.defs[name] = fn; } getDefinitions() { return h.defs; } },
}));
vi.mock('../src/forge/adapters', () => ({
  jiraAsUser: (p: string, i?: any) => h.jira.fetch(p, i),
  jiraAsApp: (p: string, i?: any) => h.jira.appFetch(p, i),
  kvsStore: { get: (k: string) => h.store.get(k), set: (k: string, v: unknown) => h.store.set(k, v), delete: (k: string) => h.store.delete(k) },
}));

const call = (name: string, payload: object, accountId = 'me') => h.defs[name]({ payload, context: { accountId } });

beforeEach(async () => {
  h.jira = new FakeJira(); h.store = new MemStore();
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
