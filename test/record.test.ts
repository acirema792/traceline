import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ENGINE_VERSION, evaluateRelease } from '../src/engine/evaluate';
import type { ReleaseSnapshot } from '../src/engine/types';
import { buildRecord, canonical, keyIdOf, snapshotOf, compareEntries, describeChange, entriesOf, newSigningKey, ReleaseRecord, signedPayload, verifyRecord } from '../src/record/record';
import { compareWithNow, comparisonText, getRecord, hasRecords, listRecords, publicKeyInfo, MAX_RECORDS, recordKeys, signingKey, signRelease } from '../src/record/sign';
import { seedSample } from '../src/jira/seed';
import { recordRun, requirementEdited, Refused } from '../src/service';
import { FakeJira, MemStore } from './fake-jira';

const NOW = new Date('2026-12-10T12:00:00Z');
const base: ReleaseSnapshot = JSON.parse(readFileSync(join(__dirname, '../eval/cases.json'), 'utf8')).base;
const KEY = newSigningKey();
const signer = { accountId: 'qa1', displayName: 'Quinn (QA)' };
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const sealed = (snap = base) => buildRecord(snap, evaluateRelease(snap, undefined, NOW), signer, NOW, KEY);

describe('signed release record, offline', () => {
  it('a READY release is sealed as "Approved for release" and verifies', () => {
    const r = sealed();
    expect(r.verdict).toBe('READY');
    expect(r.meaning).toBe('Approved for release');
    expect(verifyRecord(r)).toMatchObject({ valid: true, problems: [] });
    expect(verifyRecord(r, r.keyId).valid).toBe(true);
    expect(r.entries.map((e) => e.id)).toContain('test/EV-11');
  });

  it('a blocked release can only be sealed as an "Evidence snapshot"', () => {
    const s = copy(base); s.tests[0].runs[0].result = 'FAIL';
    const r = sealed(s);
    expect(r).toMatchObject({ verdict: 'BLOCKED', meaning: 'Evidence snapshot' });
    expect(verifyRecord(r).valid).toBe(true);
  });

  it('one character changed in the evidence breaks the chain at that entry', () => {
    const r = copy(sealed());
    const i = r.entries.findIndex((e) => e.id === 'test/EV-11');
    (r.entries[i].data as any).runs[0].version = '3.1.1';
    const v = verifyRecord(r);
    expect(v.valid).toBe(false);
    expect(v.brokenAt).toBe('test/EV-11');
    expect(v.problems[0]).toMatch(/Entry \d+ of \d+ \(test\/EV-11\) does not match the signed chain: it was changed/);
  });

  it('re-hashing the chain after an edit still fails: the signature covers the head', () => {
    const r = copy(sealed());
    const i = r.entries.findIndex((e) => e.id === 'approval/EV-1');
    (r.entries[i].data as any)[0].approverId = 'po1';
    // An attacker recomputes every hash so the chain is self-consistent again.
    let prev = '';
    for (const e of r.entries) { prev = require('node:crypto').createHash('sha256').update(prev + canonical({ id: e.id, data: e.data })).digest('hex'); e.hash = prev; }
    r.head = prev;
    const v = verifyRecord(r);
    expect(v.valid).toBe(false);
    expect(v.problems.join(' ')).toMatch(/signature does not match/);
  });

  it('changing the signer, date, meaning or verdict breaks the signature', () => {
    for (const edit of [
      (r: ReleaseRecord) => { r.signer.displayName = 'Someone else'; },
      (r: ReleaseRecord) => { r.createdAt = '2026-12-01T00:00:00.000Z'; },
      (r: ReleaseRecord) => { r.gaps = 3; },
      (r: ReleaseRecord) => { r.verdict = "BLOCKED"; r.meaning = "Evidence snapshot"; },
      (r: ReleaseRecord) => { r.signer.accountId = 'po1'; },
    ]) {
      const r = copy(sealed()); edit(r);
      expect(verifyRecord(r).problems.join(' ')).toMatch(/signature does not match/);
    }
  });

  it('a removed entry is caught', () => {
    const r = copy(sealed());
    r.entries.splice(r.entries.findIndex((e) => e.id === 'hazard/EV-21'), 1);
    expect(verifyRecord(r).valid).toBe(false);
  });

  it('an entry cut off the end is caught by the head', () => {
    const r = copy(sealed());
    r.entries.pop();
    expect(verifyRecord(r).problems.join(' ')).toMatch(/head of the chain does not match/);
  });

  it("a record re-signed with someone else's key verifies on its own, and fails against the pinned key id", () => {
    const blocked = copy(base); blocked.tests[0].runs[0].result = 'FAIL';
    const real = sealed(blocked);
    // An attacker builds a READY record for the same release with their own key.
    const forged = buildRecord(base, evaluateRelease(base, undefined, NOW), signer, NOW, newSigningKey());
    expect(verifyRecord(forged).valid).toBe(true);
    const v = verifyRecord(forged, real.keyId);
    expect(v.valid).toBe(false);
    expect(v.problems.join(' ')).toMatch(/not the expected key/);
  });

  it('a key id that does not match the public key is caught', () => {
    const r = copy(sealed()); r.keyId = '0000000000000000';
    expect(verifyRecord(r).problems.join(' ')).toMatch(/key id does not match/);
  });

  it('"Approved for release" on a blocked verdict is refused even with a valid signature', () => {
    const s = copy(base); s.tests[0].runs[0].result = 'FAIL';
    const r = sealed(s);
    // Signed honestly, then the meaning is relabelled and re-signed with the same key.
    const relabelled = { ...copy(r), meaning: 'Approved for release' as const };
    const { createPrivateKey, sign } = require('node:crypto');
    relabelled.signature = sign(null, Buffer.from(signedPayload(relabelled)), createPrivateKey({ key: Buffer.from(KEY.privateKey, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64');
    expect(verifyRecord(relabelled).problems.join(' ')).toMatch(/only possible for a READY release/);
  });

  it('a signed verdict that disagrees with the evidence in the record is caught', () => {
    const r = copy(sealed());
    const res = r.entries.find((e) => e.id === 'result')!;
    (res.data as any).verdict = 'BLOCKED';
    expect(verifyRecord(r).valid).toBe(false);
  });

  it('K06 a record whose signed verdict disagrees with its own evidence is refused, even re-hashed and re-signed by the key holder', () => {
    const s = copy(base); s.tests[0].runs[0].result = 'FAIL';
    const r = copy(sealed(s));
    // The header says READY with 0 gaps; the evidence entry still says BLOCKED. Chain and signature are made consistent.
    Object.assign(r, { verdict: 'READY', gaps: 0, meaning: 'Approved for release' });
    let prev = '';
    for (const e of r.entries) { prev = require('node:crypto').createHash('sha256').update(prev + canonical({ id: e.id, data: e.data })).digest('hex'); e.hash = prev; }
    r.head = prev;
    const { createPrivateKey, sign } = require('node:crypto');
    r.signature = sign(null, Buffer.from(signedPayload(r)), createPrivateKey({ key: Buffer.from(KEY.privateKey, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64');
    const v = verifyRecord(r, r.keyId);
    expect(v.problems).toEqual(['The signed verdict does not match the evidence in the record.']);
  });

const resignWith = (r: ReleaseRecord, rehash = true) => {
  const { createHash, createPrivateKey, sign } = require('node:crypto');
  if (rehash) { let prev = ''; for (const e of r.entries) { prev = createHash('sha256').update(prev + canonical({ id: e.id, data: e.data })).digest('hex'); e.hash = prev; } r.head = prev; }
  r.signature = sign(null, Buffer.from(signedPayload(r)), createPrivateKey({ key: Buffer.from(KEY.privateKey, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64');
  return r;
};

  it('K17 even the key holder cannot sign a failing release as READY: the verifier re-runs the engine on the signed evidence', () => {
    // Verifier 4, finding 4: header and result entry both say READY, the evidence holds a FAIL; chain and signature consistent.
    const r = copy(sealed());
    (r.entries.find((e) => e.id === 'test/EV-11')!.data as any).runs[0].result = 'FAIL';
    const v = verifyRecord(resignWith(r), r.keyId);
    expect(v.problems).toEqual(['The verdict in the record is not what the engine concludes from the signed evidence.']);
  });

  it('snapshotOf rebuilds exactly the release that was sealed', () => {
    const s = copy(base); s.anomalies = [{ key: 'EV-31', summary: 'Late alarm', severity: 'Major', open: true, affects: ['EV-1'], residualRiskRationale: 'Alarm repeats within 5 s; reviewed by Quality.', readable: true }];
    const r = sealed(s);
    expect(entriesOf(snapshotOf(r.entries as any), evaluateRelease(s, undefined, NOW))).toEqual(r.entries.map((e) => ({ id: e.id, data: e.data })));
  });

  it('K18 a record signed by another engine version is not called valid: its verdict cannot be re-derived', () => {
    const r = copy(sealed()); r.engineVersion = '0.0.9';
    // Re-signed with the release entry made consistent too, so only the engine check speaks.
    (r.entries.find((e) => e.id === 'release')!.data as any).engineVersion = '0.0.9';
    expect(verifyRecord(resignWith(r), r.keyId).problems).toEqual([`Signed by engine 0.0.9; this verifier runs ${ENGINE_VERSION}, so it cannot re-derive the verdict.`]);
  });

  it('K19 nothing unsigned may ride along: an added note or entry field is refused', () => {
    const r: any = copy(sealed()); r.note = 'Approved by the VP of Quality';
    expect(verifyRecord(r, r.keyId).problems).toEqual(['The record has fields that are not signed: note.']);
    const e: any = copy(sealed()); e.entries[3].comment = 'fine';
    expect(verifyRecord(e, e.keyId).problems[0]).toMatch(/^Entry 4 is not an entry/);
  });

  it('K20 a null or malformed entry is NOT VALID, not a crash', () => {
    const r: any = copy(sealed()); r.entries[2] = null;
    expect(verifyRecord(r)).toMatchObject({ valid: false });
    expect(verifyRecord({ ...copy(sealed()), entries: [42] } as any).valid).toBe(false);
  });

  it('K21 a meaning or verdict outside the vocabulary is refused even when signed', () => {
    const s = copy(base); s.tests[0].runs[0].result = 'FAIL';
    const r = copy(sealed(s)); (r as any).meaning = 'Approved for release (QA)';
    expect(verifyRecord(resignWith(r, false), r.keyId).problems).toEqual(['"Approved for release (QA)" is not a meaning Traceline signs.']);
  });

  it('the key id is the full SHA-256 fingerprint of the public key', () => {
    const r = sealed();
    expect(r.keyId).toMatch(/^[0-9a-f]{64}$/);
    expect(keyIdOf(r.publicKey)).toBe(r.keyId);
    expect(verifyRecord(r, r.keyId.toUpperCase()).valid).toBe(true);
  });

  it('a replaced run says what went and what came; a findings-only change does not pretend the verdict moved', () => {
    const before = entriesOf(base, evaluateRelease(base, undefined, NOW));
    const s = copy(base); s.tests[0].runs = [{ version: '3.1.0', result: 'FAIL', executedAt: '2026-11-23T10:00:00Z' }];
    const text = compareEntries(before, entriesOf(s, evaluateRelease(s, undefined, NOW))).map((c) => describeChange(c));
    expect(text).toContain(`${s.tests[0].key}: new run FAIL on 3.1.0, run PASS on 3.1.0 gone since the record.`);
    expect(describeChange({ id: 'result', change: 'changed', before: { verdict: 'BLOCKED', gaps: 1 }, after: { verdict: 'BLOCKED', gaps: 1 } })).toBe('Findings changed; the verdict is still BLOCKED with 1 gap.');
  });

  it('K28 a record with its result entry dropped is refused, so the verdict check cannot be skipped', () => {
    // Verifier 4, attempt 2, finding 1 (case B): a FAIL, no result entry, header READY, re-signed with the key.
    const s = copy(base); s.tests[0].runs[0].result = 'FAIL';
    const r = copy(sealed(s));
    r.entries = r.entries.filter((e) => e.id !== 'result');
    Object.assign(r, { verdict: 'READY', gaps: 0, meaning: 'Approved for release' });
    const v = verifyRecord(resignWith(r), r.keyId);
    expect(v.valid).toBe(false);
    expect(v.problems).toContain('The record must have exactly one "result" entry; it has 0.');
  });

  it('K29 the signed project and release must be the ones in the evidence', () => {
    const r = copy(sealed()); Object.assign(r, { projectKey: 'GLU', version: '2.4.0' });
    expect(verifyRecord(resignWith(r, false), r.keyId).problems).toEqual(['The signed project, release or engine version does not match the evidence in the record.']);
  });

  it('K32 the same entry listed twice is refused', () => {
    const r = copy(sealed()); r.entries.splice(3, 0, copy(r.entries[3]));
    expect(verifyRecord(resignWith(r), r.keyId).problems).toContain('The record lists the same entry twice.');
  });

  it('K30 records the app makes always verify, even with duplicate links, same-time runs or same-time approvals', () => {
    // Verifier 4, attempt 2, finding 4: the verdict is now taken on the evidence as the record holds it.
    const d = copy(base); d.links.push(copy(d.links[0]));
    const e = copy(base); e.tests[0].runs = [{ version: '3.1.0', result: 'PASS', executedAt: '2026-11-20T09:00:00Z' }, { version: '3.1.0', result: 'FAIL', executedAt: '2026-11-20T09:00:00Z' }];
    const f = copy(base); f.approvals.push({ ...copy(f.approvals[0]), approverId: 'po1' });
    for (const snap of [d, e, f]) {
      const r = sealed(snap);
      expect(verifyRecord(r, r.keyId)).toMatchObject({ valid: true, problems: [] });
    }
  });

  it('not a record at all', () => {
    expect(verifyRecord({} as any)).toMatchObject({ valid: false });
    expect(verifyRecord({ ...sealed(), signature: '!!!' }).valid).toBe(false);
  });

  it('the same evidence in any order gives the same head', () => {
    const s = copy(base);
    s.requirements.reverse(); s.links.reverse(); s.approvals.reverse(); s.people.reverse(); s.tests.reverse();
    s.tests[0].runs.push({ version: '3.0.0', result: 'PASS', executedAt: '2026-10-01T00:00:00Z' });
    const t = copy(base);
    t.tests.find((x) => x.key === s.tests[0].key)!.runs.unshift({ version: '3.0.0', result: 'PASS', executedAt: '2026-10-01T00:00:00Z' });
    expect(sealed(s).head).toBe(sealed(t).head);
    expect(sealed(base).head).not.toBe(sealed(t).head);
  });

  it('canonical JSON ignores key order', () => {
    expect(canonical({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(canonical({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
  });

  it('comparing evidence names what changed in plain words', () => {
    const before = entriesOf(base, evaluateRelease(base, undefined, NOW));
    const s = copy(base);
    s.requirements[0].changedAt = '2026-11-22T10:00:00Z';
    s.tests[0].runs.push({ version: '3.1.0', result: 'FAIL', executedAt: '2026-11-23T10:00:00Z' });
    s.approvals = s.approvals.filter((a) => a.requirementKey !== 'EV-2');
    s.links.push({ from: 'EV-12', to: 'EV-1', type: 'verifies' });
    const after = entriesOf(s, evaluateRelease(s, undefined, NOW));
    const text = compareEntries(before, after).map((c) => describeChange(c, { qa1: 'Quinn' }));
    expect(text).toEqual(expect.arrayContaining([
      'EV-1: text changed (last edit 2026-11-22) since the record.',
      `${s.tests[0].key}: new run FAIL on 3.1.0 since the record.`,
      'EV-2: its approval is gone since the record.',
      'New link: EV-12 verifies EV-1.',
    ]));
    expect(text.find((t) => t.startsWith('Verdict:'))).toMatch(/^Verdict: READY with 0 gaps when recorded, BLOCKED with \d+ gaps now\.$/);
  });
});

describe('signing and comparing through the Jira adapter', () => {
  let jira: FakeJira; let store: MemStore; let secrets: MemStore; let keyMap: Record<string, string>; let clock: Date;
  const deps = () => ({ jira: jira.fetch, appJira: jira.appFetch, store, secrets, now: () => clock });

  beforeEach(async () => {
    jira = new FakeJira(); store = new MemStore(); secrets = new MemStore(); clock = new Date('2026-12-10T12:00:00Z');
    ({ keyMap } = await seedSample(jira.appFetch, store, 'me'));
  });

  it('S01 only a named approver can sign', async () => {
    await expect(signRelease(deps(), 'GLU', '2.4.0', 'stranger')).rejects.toThrow(/Only Quality approvers can sign a release record/);
    await expect(signRelease(deps(), 'GLU', '2.4.0', '')).rejects.toBeInstanceOf(Refused);
    expect(await listRecords(deps(), 'GLU', '2.4.0')).toEqual([]);
  });

  it('S02 bad project keys and versions are refused before anything is read', async () => {
    await expect(signRelease(deps(), 'glu; drop', '2.4.0', 'me')).rejects.toThrow(/is not a Jira project key/);
    await expect(signRelease(deps(), 'GLU', '', 'me')).rejects.toThrow(/Give the release/);
  });

  it('the blocked sample is sealed as an evidence snapshot, verifies, and matches Jira right after', async () => {
    const { record, summary } = await signRelease(deps(), 'GLU', '2.4.0', 'me');
    expect(summary).toMatchObject({ n: 1, meaning: 'Evidence snapshot', verdict: 'BLOCKED', gaps: 12 });
    expect(verifyRecord(record, (await publicKeyInfo(secrets)).keyId).valid).toBe(true);
    expect(JSON.stringify(await secrets.get('signing-key-ed25519'))).toContain('privateKey');
    // The private key is never in app storage or in the record.
    expect(JSON.stringify([...store.m.values()])).not.toContain((await signingKey(secrets)).privateKey);
    expect(JSON.stringify(record)).not.toContain((await signingKey(secrets)).privateKey);
    const c = await compareWithNow(deps(), 'GLU', '2.4.0');
    expect(c).toMatchObject({ unchanged: true, changes: [], now: { verdict: 'BLOCKED', gaps: 12 } });
    expect(c.verification.valid).toBe(true);
    expect(comparisonText(c, 'GLU', '2.4.0')).toMatch(/Jira still holds exactly the evidence that was signed/);
  });

  it('a requirement edited after signing shows up as a change, with the verdict line first', async () => {
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    clock = new Date('2026-12-11T09:00:00Z');
    const key = keyMap['GLU-101'];
    jira.issues.get(key)!.fields.summary = 'Bolus calculator (revised limits)';
    await requirementEdited({ jira: jira.appFetch, store, now: () => clock }, { issue: { key }, changelog: { items: [{ field: 'summary' }] } });
    const c = await compareWithNow(deps(), 'GLU', '2.4.0');
    expect(c.unchanged).toBe(false);
    expect(c.changes[0]).toMatch(/^Verdict: BLOCKED with 12 gaps when recorded, BLOCKED with 1[3-9] gaps now\.$/);
    expect(c.changes.join(' ')).toContain(`${key}: text changed (last edit 2026-12-11), summary changed since the record.`);
    expect(comparisonText(c, 'GLU', '2.4.0')).toMatch(/Jira has changed since it was signed/);
  });

  it('a new test run after signing shows up as a change', async () => {
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    const userDeps = { jira: jira.fetch, store, now: () => clock, userJira: jira.fetch, appJira: jira.appFetch };
    const test = keyMap['GLU-201'];
    await recordRun(userDeps, test, '2.4.0', 'FAIL', 'me', 'manual');
    const c = await compareWithNow(deps(), 'GLU', '2.4.0');
    expect(c.changes.join(' ')).toContain(`${test}: new run FAIL on 2.4.0 since the record.`);
  });

  it('a record altered in storage no longer verifies, and the comparison says so', async () => {
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    const k = recordKeys.record('GLU', '2.4.0', 1);
    const r = (await store.get<ReleaseRecord>(k))!;
    r.gaps = 0;
    await store.set(k, r);
    const c = await compareWithNow(deps(), 'GLU', '2.4.0');
    expect(c.verification.valid).toBe(false);
    expect(comparisonText(c, 'GLU', '2.4.0')).toMatch(/does NOT verify/);
  });

  it('a record signed with another key fails against this installation', async () => {
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    await secrets.set('signing-key-ed25519', newSigningKey());
    const c = await compareWithNow(deps(), 'GLU', '2.4.0');
    expect(c.verification.problems.join(' ')).toMatch(/not the expected key/);
  });

  it('S04 a record is shown only to someone who can read the project and every issue in it, without naming the hidden ones', async () => {
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    const hide = keyMap['GLU-101'];
    jira.hiddenFromUser.add(hide);
    expect(await listRecords(deps(), 'GLU', '2.4.0')).toEqual([]);
    for (const p of [getRecord(deps(), 'GLU', '2.4.0'), compareWithNow(deps(), 'GLU', '2.4.0')]) {
      const e = await p.then(() => undefined, (x) => x);
      expect(e).toBeInstanceOf(Refused);
      expect(e.message).toBe('This record covers issues you cannot see in Jira, so it is not shown to you. Ask someone who can see the whole release.');
      expect(e.message).not.toContain(hide);
    }
    expect(await hasRecords(deps(), 'GLU', '2.4.0')).toBe(true);
    jira.hiddenFromUser.clear();
    // Jira as a person who cannot browse the project: its versions answer 404.
    const noProject: typeof jira.fetch = (path, init) => (/\/project\/GLU\/versions$/.test(path)
      ? Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => 'no project' })
      : jira.fetch(path, init));
    await expect(getRecord({ ...deps(), jira: noProject }, 'GLU', '2.4.0')).rejects.toThrow(/You cannot read project GLU/);
    expect((await getRecord(deps(), 'GLU', '2.4.0')).entries.length).toBeGreaterThan(30);
  });

  it('K24 an issue nobody can read now (deleted, or a security level that excludes the app too) keeps the record hidden', async () => {
    // Verifier 4, attempt 2, finding 2: the record still holds that issue's summary.
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    jira.hidden.add(keyMap['GLU-101']);
    await expect(getRecord(deps(), 'GLU', '2.4.0')).rejects.toThrow(/covers issues you cannot see/);
    expect(await listRecords(deps(), 'GLU', '2.4.0')).toEqual([]);
  });

  it('K31 each listed record is checked on its own: an older record naming a now-hidden issue is left out', async () => {
    const extra = keyMap['GLU-108'];
    const related = keyMap['GLU-208']; // a test that only "relates to" GLU-108
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    // Take GLU-108 out of the release and sign again: record 1 names GLU-208, record 2 doesn't. Record 2
    // still names GLU-108 itself, as taken out of the release (SCOPE_REMOVED). Then hide GLU-208.
    jira.issues.get(extra)!.fields.fixVersions = [];
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    const second = await getRecord(deps(), 'GLU', '2.4.0', 2);
    expect(second.entries.map((e) => e.id)).toContain(`removed/${extra}`);
    expect(second.entries.some((e) => e.id.includes(related))).toBe(false);
    jira.hiddenFromUser.add(related);
    expect((await listRecords(deps(), 'GLU', '2.4.0')).map((r) => r.n)).toEqual([2]);
  });

  it('the comparison shows who signed, when and what it meant from the signed record, not from the unsigned index', async () => {
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    const ix = recordKeys.index('GLU', '2.4.0');
    const list: any[] = (await store.get(ix))!;
    list[0].signer = 'Someone else'; list[0].meaning = 'Approved for release';
    await store.set(ix, list);
    const c = await compareWithNow(deps(), 'GLU', '2.4.0');
    expect(c.record).toMatchObject({ signer: 'Judge Person', meaning: 'Evidence snapshot' });
  });

  it('S03 asking for a record that does not exist is refused', async () => {
    await expect(getRecord(deps(), 'GLU', '2.4.0')).rejects.toThrow(/No signed record for GLU 2.4.0 yet/);
    await signRelease(deps(), 'GLU', '2.4.0', 'me');
    await expect(getRecord(deps(), 'GLU', '2.4.0', 7)).rejects.toThrow(/No signed record/);
    await store.delete(recordKeys.record('GLU', '2.4.0', 1));
    await expect(getRecord(deps(), 'GLU', '2.4.0', 1)).rejects.toThrow(/is no longer stored/);
  });

  it('never deletes a signed record; refuses a record past the cap instead (K33)', async () => {
    for (let i = 0; i < 22; i++) await signRelease(deps(), 'GLU', '2.4.0', 'me');
    const idx = await listRecords(deps(), 'GLU', '2.4.0');
    expect(idx.map((s) => s.n)).toEqual(Array.from({ length: 22 }, (_, i) => 22 - i));
    for (const n of [1, 2, 22]) expect(await store.get(recordKeys.record('GLU', '2.4.0', n))).toBeDefined();
    // At the cap, signing is refused and nothing is written or removed.
    const full = Array.from({ length: MAX_RECORDS }, (_, i) => ({ ...idx[0], n: MAX_RECORDS - i }));
    await store.set(recordKeys.index('GLU', '2.4.0'), full);
    await expect(signRelease(deps(), 'GLU', '2.4.0', 'me')).rejects.toThrow(/never deletes one/);
    expect((await store.get<any[]>(recordKeys.index('GLU', '2.4.0')))!.length).toBe(MAX_RECORDS);
    expect(await store.get(recordKeys.record('GLU', '2.4.0', 1))).toBeDefined();
  });

  it('one key per installation: a second first use keeps the stored key', async () => {
    const a = await signingKey(secrets);
    const b = await signingKey(secrets);
    expect(b.publicKey).toBe(a.publicKey);
  });
});

describe('the committed sample record and the offline verifier (judges run these)', () => {
  const { execFileSync } = require('node:child_process');
  const root = join(__dirname, '..');
  const sample: ReleaseRecord = JSON.parse(readFileSync(join(root, 'eval/records/sample-record.json'), 'utf8'));
  const tsx = (...a: string[]) => { try { return { code: 0, out: execFileSync('npx', ['tsx', 'eval/verify-record.ts', ...a], { cwd: root, encoding: 'utf8' }) }; } catch (e: any) { return { code: e.status, out: String(e.stdout) }; } };

  it('verifies against its published key id, and its evidence is exactly the clean release in eval/cases.json', () => {
    const SAMPLE_KEY_ID = readFileSync(join(root, 'eval/verify-record.ts'), 'utf8').match(/SAMPLE_KEY_ID = '([0-9a-f]{64})'/)![1];
    expect(verifyRecord(sample, SAMPLE_KEY_ID)).toMatchObject({ valid: true });
    expect(compareEntries(sample.entries, entriesOf(base, evaluateRelease(base, undefined, NOW)))).toEqual([]);
  });

  it('the CLI says VALID for the sample, NOT VALID with the entry for a one-character change, and the demo catches 8 of 8', () => {
    expect(tsx()).toMatchObject({ code: 0, out: expect.stringMatching(/^VALID: EV 3\.1\.0, Approved for release, READY/) });
    const tmp = join(require('node:os').tmpdir(), `tl-record-${process.pid}.json`);
    require('node:fs').writeFileSync(tmp, JSON.stringify(sample).replace('"executedAt":"2026-11-20T09:00:00Z"', '"executedAt":"2026-11-20T09:00:01Z"'));
    require('node:fs').writeFileSync(tmp.replace('.json', '-ok.json'), JSON.stringify(sample));
    const bad = tsx(tmp, '--key', sample.keyId);
    expect(bad.code).toBe(1);
    expect(bad.out).toMatch(/^NOT VALID/);
    expect(bad.out).toMatch(/\(test\/EV-1[123]\) does not match the signed chain/);
    const noKey = tsx(tmp.replace('.json', '-ok.json'));
    expect(noKey.code).not.toBe(0);
    expect(tsx(tmp, '--key').code).toBe(2);
    const demo = tsx('--demo');
    expect(demo.code).toBe(0);
    expect(demo.out).toContain('8 of 8 changes caught; the clean record verifies.');
  }, 30000);
});
