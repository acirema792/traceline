// SCOPE_REMOVED: a requirement taken out of a release after Traceline saw it there is a gap until an
// approver accepts the removal with a reason. Before this rule, moving a failing requirement to the
// next release (or deleting it) made the gate greener.

import { beforeEach, describe, expect, it } from 'vitest';
import { evaluateRelease, gapsToClose } from '../src/engine/evaluate';
import type { ReleaseSnapshot } from '../src/engine/types';
import { seedSample } from '../src/jira/seed';
import { keys, type JiraFetch, type ScopeRecord } from '../src/jira/ports';
import { acceptRemoval, checkRelease, validateIssueRelease } from '../src/service';
import { compareWithNow, getRecord, signRelease } from '../src/record/sign';
import { verifyRecord } from '../src/record/record';
import { FakeJira, MemStore } from './fake-jira';

const NOW = new Date('2026-12-10T12:00:00Z');

function clean(): ReleaseSnapshot {
  return {
    projectKey: 'T', version: '1.0', approverRole: 'Quality',
    people: [
      { accountId: 'a', displayName: 'Author', roles: ['Developers'] },
      { accountId: 'q', displayName: 'Quality', roles: ['Quality'] },
    ],
    requirements: [{ key: 'T-1', summary: 'r', safetyClass: 'C', changedAt: '2026-11-01T00:00:00Z', authorId: 'a', readable: true }],
    tests: [{ key: 'T-2', summary: 't', runs: [{ version: '1.0', result: 'PASS', executedAt: '2026-11-02T00:00:00Z' }], readable: true }],
    hazards: [],
    links: [{ from: 'T-2', to: 'T-1', type: 'verifies' }],
    approvals: [{ requirementKey: 'T-1', approverId: 'q', approvedAt: '2026-11-03T00:00:00Z' }],
    anomalies: [],
  };
}
const withRemoved = (acceptance?: { approverId: string; acceptedAt: string; reason: string }, readable = true): ReleaseSnapshot => ({
  ...clean(),
  removed: [{ key: 'T-9', summary: 'Max bolus cap', safetyClass: 'C', removedAt: '2026-11-10T00:00:00Z', readable, ...(acceptance ? { acceptance } : {}) }],
});
const scopeFindings = (s: ReleaseSnapshot) => evaluateRelease(s, undefined, NOW).releaseFindings.filter((f) => f.rule === 'SCOPE_REMOVED');
const REASON = 'Moved to 2.5.0: the cap screen is redesigned there and not shipped in 2.4.0.';

describe('SCOPE_REMOVED in the engine', () => {
  it('a removed requirement with no acceptance blocks an otherwise ready release', () => {
    expect(evaluateRelease(clean(), undefined, NOW).verdict).toBe('READY');
    const r = evaluateRelease(withRemoved(), undefined, NOW);
    expect(r.verdict).toBe('BLOCKED');
    expect(gapsToClose(r)).toBe(1);
    expect(r.releaseFindings).toEqual([expect.objectContaining({ rule: 'SCOPE_REMOVED', kind: 'GAP', subject: 'T-9', evidence: ['T-9'] })]);
  });

  it('an approver acceptance with a reason, after the removal, clears it', () => {
    expect(evaluateRelease(withRemoved({ approverId: 'q', acceptedAt: '2026-11-11T00:00:00Z', reason: REASON }), undefined, NOW).verdict).toBe('READY');
  });

  it('an acceptance older than the removal does not count', () => {
    expect(scopeFindings(withRemoved({ approverId: 'q', acceptedAt: '2026-11-09T00:00:00Z', reason: REASON }))).toMatchObject([{ kind: 'GAP' }]);
  });

  it('an acceptance with a blank reason does not count', () => {
    expect(scopeFindings(withRemoved({ approverId: 'q', acceptedAt: '2026-11-11T00:00:00Z', reason: '   ' }))).toMatchObject([{ kind: 'GAP' }]);
  });

  it('an acceptance by someone outside the approver role is a gap; by an unknown account, inconclusive', () => {
    expect(scopeFindings(withRemoved({ approverId: 'a', acceptedAt: '2026-11-11T00:00:00Z', reason: REASON })))
      .toMatchObject([{ kind: 'GAP', message: expect.stringMatching(/not in the Quality role/) }]);
    const unknown = evaluateRelease(withRemoved({ approverId: 'ghost', acceptedAt: '2026-11-11T00:00:00Z', reason: REASON }), undefined, NOW);
    expect(unknown.verdict).toBe('INCONCLUSIVE');
    expect(unknown.releaseFindings).toMatchObject([{ rule: 'SCOPE_REMOVED', kind: 'INCONCLUSIVE' }]);
  });

  it('says when the removed requirement can no longer be read', () => {
    expect(scopeFindings(withRemoved(undefined, false))[0].message).toMatch(/can no longer be read/);
  });
});

describe('SCOPE_REMOVED through the Jira adapter', () => {
  let jira: FakeJira; let store: MemStore; let clock: Date; let keyMap: Record<string, string>;
  const deps = () => ({ jira: jira.fetch, store, now: () => clock, userJira: jira.fetch, appJira: jira.appFetch });
  const scope = () => store.get<ScopeRecord>(keys.scope('GLU', '2.4.0'));
  const later = (h: number) => { clock = new Date(clock.getTime() + h * 3600_000); };
  const takeOut = (k: string) => { jira.issues.get(k)!.fields.fixVersions = [{ name: '2.5.0' }]; };
  const scopeOf = async (d = deps()) => (await checkRelease(d, 'GLU', '2.4.0')).result.releaseFindings.filter((f) => f.rule === 'SCOPE_REMOVED');

  beforeEach(async () => {
    jira = new FakeJira(); store = new MemStore(); clock = new Date('2026-12-10T12:00:00Z');
    ({ keyMap } = await seedSample(jira.appFetch, store, 'me'));
  });

  it('taking a requirement out after a check opens a gap in its place, and the release stays blocked', async () => {
    const k = keyMap['GLU-108'];
    const before = (await checkRelease(deps(), 'GLU', '2.4.0')).result;
    expect(Object.values((await scope())!.members).map((m) => m.key)).toContain(k);
    takeOut(k); later(1);
    const after = (await checkRelease(deps(), 'GLU', '2.4.0')).result;
    expect(after.requirements.map((q) => q.key)).not.toContain(k);
    expect(after.releaseFindings.filter((f) => f.rule === 'SCOPE_REMOVED')).toEqual([
      expect.objectContaining({ kind: 'GAP', subject: k, message: expect.stringContaining(`${k} (class A) was in 2.4.0 and was taken out`) }),
    ]);
    // GLU-108's own gap (no test) is replaced by the scope gap, not dropped.
    expect(gapsToClose(after)).toBe(gapsToClose(before));
    expect(after.verdict).toBe('BLOCKED');
  });

  it('only an approver can accept, with a sentence of reason, for a removal Traceline recorded', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me')).rejects.toThrow(/not recorded as taken out/);
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'someone')).rejects.toThrow(/Only Quality approvers/);
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', k, 'not needed', 'me')).rejects.toThrow(/at least a sentence/);
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', keyMap['GLU-101'], REASON, 'me')).rejects.toThrow(/not recorded as taken out/);
    later(1);
    await acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me');
    expect(Object.values((await scope())!.removed)[0].acceptance).toMatchObject({ approverId: 'me', reason: REASON });
    expect(await scopeOf()).toEqual([]);
  });

  it('putting it back drops the acceptance: taking it out again needs a new one', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    await acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me');
    jira.issues.get(k)!.fields.fixVersions = [{ name: '2.4.0' }]; later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    expect((await scope())!.removed).toEqual({});
    takeOut(k); later(1);
    expect(await scopeOf()).toMatchObject([{ kind: 'GAP', subject: k }]);
  });

  it('a deleted requirement is a gap, named by its key with no summary', async () => {
    const k = keyMap['GLU-103'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hidden.add(k); later(1);
    const [f] = await scopeOf();
    expect(f).toMatchObject({ kind: 'GAP', subject: k, message: expect.stringMatching(/can no longer be read/) });
    // Nobody can see it, so an approver can still accept that it is gone.
    await acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me');
    expect(await scopeOf()).toEqual([]);
  });

  it('a requirement hidden from the person checking is not recorded as removed', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hiddenFromUser.add(k); later(1);
    expect(await scopeOf()).toEqual([]);
    expect((await scope())!.removed).toEqual({});
  });

  it('a removal hidden from the person checking shows that something is hidden, not what, and they cannot accept it', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hiddenFromUser.add(k);
    const res = await checkRelease(deps(), 'GLU', '2.4.0');
    const f = res.result.releaseFindings.find((x) => x.rule === 'SCOPE_REMOVED')!;
    expect(f.subject).toMatch(/^\(hidden \d+\)$/);
    expect(JSON.stringify(res)).not.toContain(k);
    expect(JSON.stringify(res)).not.toContain('Dark mode');
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me')).rejects.toThrow(/cannot see/);
  });

  it('without the app view, an unreadable requirement fails closed for this check but is not recorded', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hiddenFromUser.add(k); later(1);
    const userOnly = { jira: jira.fetch, store, now: () => clock };
    expect(await scopeOf(userOnly as any)).toMatchObject([{ kind: 'GAP', subject: k }]);
    expect((await scope())!.removed).toEqual({});
    expect(Object.values((await scope())!.members).map((m) => m.key)).toContain(k);
  });

  it('a release search that lags behind an edit does not count as a removal', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    // The search leaves the issue out, though the issue itself still has the fix version.
    const lagging = (inner: JiraFetch): JiraFetch => async (path, init) => {
      const res = await inner(path, init);
      if (path !== '/rest/api/3/search/jql') return res;
      const body = await res.json();
      const issues = (body.issues ?? []).filter((i: any) => i.key !== k);
      return { ...res, json: async () => ({ ...body, issues }) };
    };
    later(1);
    const d = { ...deps(), jira: lagging(jira.fetch), appJira: lagging(jira.appFetch) };
    expect(await scopeOf(d)).toEqual([]);
    expect((await scope())!.removed).toEqual({});
  });

  it('a failed read of a removed requirement fails the check instead of guessing', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    const broken: JiraFetch = async (path, init) => (path.startsWith(`/rest/api/3/issue/${k}?`)
      ? { ok: false, status: 500, json: async () => ({}), text: async () => 'down' } : jira.appFetch(path, init));
    await expect(checkRelease({ ...deps(), appJira: broken }, 'GLU', '2.4.0')).rejects.toThrow(/which was in 2.4.0, failed \(500\)/);
  });

  it('the workflow validator, running as the app, blocks on an unaccepted removal', async () => {
    const appDeps = { jira: jira.appFetch, store, now: () => clock };
    // Make the rest of the release clean is out of scope here: check that the scope gap is among the reasons.
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(keyMap['GLU-108']); later(1);
    const { result } = await checkRelease(appDeps, 'GLU', '2.4.0');
    expect(result.releaseFindings.map((f) => f.rule)).toContain('SCOPE_REMOVED');
    expect((await validateIssueRelease(appDeps, keyMap['GLU-101'])).result).toBe(false);
  });

  // Replays of the verifier's reproductions (F46 attempt 1).
  it('S2-1 moving a requirement to another project with a same-named version is a removal', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.issues.get(k)!.project = 'OTH'; later(1); // still has a fix version called 2.4.0, in another project
    expect(await scopeOf()).toMatchObject([{ kind: 'GAP', subject: k }]);
  });

  it('S3-2 an approver who cannot see the issue cannot accept when the app read errors', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hiddenFromUser.add(k);
    const erroring: JiraFetch = async (path, init) => (path.startsWith(`/rest/api/3/issue/${encodeURIComponent(k)}?`)
      ? { ok: false, status: 503, json: async () => ({}), text: async () => 'busy' } : jira.appFetch(path, init));
    await expect(acceptRemoval({ ...deps(), appJira: erroring }, 'GLU', '2.4.0', k, REASON, 'me')).rejects.toThrow(/cannot see/);
  });

  it('S3-3 a hidden removal is not named when the app read of its summary errors', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hiddenFromUser.add(k);
    const erroring: JiraFetch = async (path, init) => (path === `/rest/api/3/issue/${encodeURIComponent(k)}?fields=summary`
      ? { ok: false, status: 503, json: async () => ({}), text: async () => 'busy' } : jira.appFetch(path, init));
    const res = await checkRelease({ ...deps(), appJira: erroring }, 'GLU', '2.4.0');
    expect(res.result.releaseFindings.find((f) => f.rule === 'SCOPE_REMOVED')!.subject).toMatch(/^\(hidden \d+\)$/);
    expect(JSON.stringify(res)).not.toContain(k);
  });

  it('S3-1 a check that runs while an acceptance is in flight keeps the requirement it recorded', async () => {
    const k = keyMap['GLU-108'], z = keyMap['GLU-112'];
    jira.issues.get(z)!.fields.fixVersions = [];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    // Like Forge storage, every read returns a copy (the in-memory store hands out the stored object).
    const copying = { ...store, get: async <T,>(key: string) => { const v = await store.get<T>(key); return v === undefined ? undefined : JSON.parse(JSON.stringify(v)) as T; },
      set: <T,>(key: string, v: T) => store.set(key, v), delete: (key: string) => store.delete(key) };
    // acceptRemoval has read the scope and is asking Jira about the issue when a check adds GLU-112.
    let ran = false;
    const user: JiraFetch = async (path, init) => {
      if (!ran && path.startsWith(`/rest/api/3/issue/${encodeURIComponent(k)}?`)) {
        ran = true;
        jira.issues.get(z)!.fields.fixVersions = [{ name: '2.4.0' }];
        await checkRelease({ ...deps(), store: copying }, 'GLU', '2.4.0');
      }
      return jira.fetch(path, init);
    };
    await acceptRemoval({ ...deps(), store: copying, userJira: user }, 'GLU', '2.4.0', k, REASON, 'me');
    expect(ran).toBe(true);
    const sc = (await scope())!;
    expect(Object.values(sc.members).map((m) => m.key)).toContain(z);
    expect(Object.values(sc.removed).find((r) => r.key === k)?.acceptance?.approverId).toBe('me');
    jira.issues.get(z)!.fields.fixVersions = []; later(1);
    expect((await scopeOf()).map((f) => f.subject)).toContain(z);
  });

  it('S3-4 for class B and C, someone who wrote the requirement cannot accept its removal', async () => {
    const k = keyMap['GLU-105']; // class C
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.history[k] = [{ author: { accountId: 'me' }, created: '2026-11-20T11:00:00Z', items: [{ field: 'summary' }] }];
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me')).rejects.toThrow(/You wrote it/);
    // Class A has no independence rule, as for approvals.
    const a = keyMap['GLU-108'];
    takeOut(a); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.history[a] = [{ author: { accountId: 'me' }, created: '2026-11-15T09:00:00Z', items: [{ field: 'summary' }] }];
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', a, REASON, 'me')).resolves.toBeDefined();
  });

  // Tests for the guards verifier attempt 2 found uncaught (P19, P22, P23, P25, P26) and its C1.
  it('P19 a check that read the scope before an acceptance and writes after it keeps the acceptance', async () => {
    const k = keyMap['GLU-108'], z = keyMap['GLU-112'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    const copying = { get: async <T,>(key: string) => { const v = await store.get<T>(key); return v === undefined ? undefined : JSON.parse(JSON.stringify(v)) as T; },
      set: <T,>(key: string, v: T) => store.set(key, v), delete: (key: string) => store.delete(key) };
    // The check has read the scope and is reading GLU-112 (just taken out) when the approver accepts GLU-108.
    takeOut(z); later(1);
    let ran = false;
    const app: JiraFetch = async (path, init) => {
      if (!ran && path.startsWith(`/rest/api/3/issue/${encodeURIComponent(z)}?fields=fixVersions`)) {
        ran = true;
        await acceptRemoval({ ...deps(), store: copying }, 'GLU', '2.4.0', k, REASON, 'me');
      }
      return jira.appFetch(path, init);
    };
    await checkRelease({ ...deps(), store: copying, appJira: app }, 'GLU', '2.4.0');
    expect(ran).toBe(true);
    const sc = (await scope())!;
    expect(Object.values(sc.removed).find((r) => r.key === k)?.acceptance?.approverId).toBe('me');
    expect(Object.values(sc.removed).map((r) => r.key)).toContain(z);
  });

  it('P22 an acceptance is refused when the history needed to check authorship cannot be read', async () => {
    const k = keyMap['GLU-105']; // class C
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    const noHistory: JiraFetch = async (path, init) => (path.includes('/changelog')
      ? { ok: false, status: 500, json: async () => ({}), text: async () => 'down' } : jira.fetch(path, init));
    await expect(acceptRemoval({ ...deps(), userJira: noHistory }, 'GLU', '2.4.0', k, REASON, 'me')).rejects.toThrow(/could not read the history/);
  });

  it('P23 an acceptance is refused when the requirement went back into the release meanwhile', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    let ran = false;
    const user: JiraFetch = async (path, init) => {
      if (!ran && path.startsWith(`/rest/api/3/issue/${encodeURIComponent(k)}?`)) {
        ran = true;
        jira.issues.get(k)!.fields.fixVersions = [{ name: '2.4.0' }];
        await checkRelease(deps(), 'GLU', '2.4.0');
      }
      return jira.fetch(path, init);
    };
    await expect(acceptRemoval({ ...deps(), userJira: user }, 'GLU', '2.4.0', k, REASON, 'me')).rejects.toThrow(/back in 2.4.0/);
    expect((await scope())!.removed).toEqual({});
  });

  it('P25 P26 acceptRemoval refuses a malformed project key or release name', async () => {
    const k = keyMap['GLU-108'];
    await expect(acceptRemoval(deps(), 'glu', '2.4.0', k, REASON, 'me')).rejects.toThrow(/not a Jira project key/);
    await expect(acceptRemoval(deps(), 'GLU', '', k, REASON, 'me')).rejects.toThrow(/Give the release/);
    await expect(acceptRemoval(deps(), 'GLU', 'v'.repeat(256), k, REASON, 'me')).rejects.toThrow(/Give the release/);
  });

  it('C1 a deleted class C requirement: its recorded reporter, or a text editor recorded when it was moved out, cannot accept alone', async () => {
    const k = keyMap['GLU-105'], j = keyMap['GLU-102']; // both class C
    jira.issues.get(k)!.fields.reporter = { accountId: 'me' };
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hidden.add(k); later(1); // deleted straight away
    await checkRelease(deps(), 'GLU', '2.4.0');
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me')).rejects.toThrow(/You wrote it/);
    // Edited by 'me', moved out, recorded, then deleted: the editor recorded at removal still counts.
    jira.history[j] = [{ author: { accountId: 'me' }, created: '2026-12-03T15:20:00Z', items: [{ field: 'description' }] }];
    takeOut(j); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    jira.hidden.add(j); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', j, REASON, 'me')).rejects.toThrow(/You wrote it/);
  });

  it('the sample\'s invented author counts as an author for accepting a removal, as for approving', async () => {
    const k = keyMap['GLU-105']; // written by the sample's Priya, who is in Quality
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    await checkRelease(deps(), 'GLU', '2.4.0');
    await expect(acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'sample-priya')).rejects.toThrow(/You wrote it/);
  });

  it('P11 a requirement hidden from the person from the first check on still counts, and its removal is a gap', async () => {
    const k = keyMap['GLU-108'];
    jira.hiddenFromUser.add(k);
    await checkRelease(deps(), 'GLU', '2.4.0');
    expect(Object.values((await scope())!.members).map((m) => m.key)).toContain(k);
    takeOut(k); later(1);
    const [f] = await scopeOf();
    expect(f).toMatchObject({ kind: 'GAP', subject: expect.stringMatching(/^\(hidden \d+\)$/) });
  });

  it('the signed record seals the removal and its acceptance, verifies, and the comparison names the acceptance', async () => {
    const k = keyMap['GLU-108'];
    await checkRelease(deps(), 'GLU', '2.4.0');
    takeOut(k); later(1);
    const recDeps = { ...deps(), secrets: new MemStore() };
    await signRelease(recDeps, 'GLU', '2.4.0', 'me');
    const rec = await getRecord(recDeps, 'GLU', '2.4.0');
    expect(rec.entries.map((e) => e.id)).toContain(`removed/${k}`);
    expect(verifyRecord(rec).valid).toBe(true);
    // The signed verdict counts the scope gap, exactly as the live check does.
    const live = (await checkRelease(deps(), 'GLU', '2.4.0')).result;
    expect(rec.gaps).toBe(gapsToClose(live));
    expect(JSON.stringify(rec.entries.find((e) => e.id === 'result')!.data)).toContain('SCOPE_REMOVED');
    later(1);
    await acceptRemoval(deps(), 'GLU', '2.4.0', k, REASON, 'me');
    const c = await compareWithNow(recDeps, 'GLU', '2.4.0');
    expect(c.changes.join(' ')).toMatch(new RegExp(`${k}: its removal was accepted by`));
  });
});
