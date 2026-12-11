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
