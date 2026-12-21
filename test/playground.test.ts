// The browser playground (docs/index.html) runs the app's own engine and verifier with two swaps:
// node:crypto and Buffer (playground/shims). These tests hold the browser build equal to the
// command-line verifier, and docs/index.html equal to what its source builds.

import { describe, expect, it, beforeAll } from 'vitest';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { evaluateRelease } from '../src/engine/evaluate';
import type { ReleaseSnapshot } from '../src/engine/types';
import { buildRecord, newSigningKey, verifyRecord, type ReleaseRecord } from '../src/record/record';
import { sha256 } from '../playground/shims/sha256';
import { Buffer as WebBuffer } from '../playground/shims/buffer';
import { browserOptions, gapsSvg, pageHtml } from '../playground/build';

const root = join(__dirname, '..');
const SAMPLE: ReleaseRecord = JSON.parse(readFileSync(join(root, 'eval/records/sample-record.json'), 'utf8'));
const CLI_KEY = readFileSync(join(root, 'eval/verify-record.ts'), 'utf8').match(/SAMPLE_KEY_ID = '([0-9a-f]{64})'/)![1];
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));

// A small seeded generator, so a failure names a case that can be re-run.
function rng(seed: number) {
  return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
}

let web: typeof import('../playground/core');
beforeAll(async () => {
  const out = await build({ ...browserOptions(join(root, 'playground/core.ts')), format: 'esm' });
  const file = join(mkdtempSync(join(tmpdir(), 'traceline-playground-')), 'core.mjs');
  writeFileSync(file, out.outputFiles![0].text);
  web = await import(pathToFileURL(file).href);
}, 60_000);

describe('the browser stand-ins for node:crypto and Buffer', () => {
  it('SHA-256 matches Node on block boundaries and 2,000 random inputs', () => {
    const r = rng(7);
    const lens = [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000];
    for (let n = 0; n < 2000; n++) lens.push(Math.floor(r() * 300));
    for (const len of lens) {
      const b = Uint8Array.from({ length: len }, () => Math.floor(r() * 256));
      expect(Buffer.from(sha256(b)).toString('hex')).toBe(createHash('sha256').update(b).digest('hex'));
    }
    const text = 'Approved by Zoë ✓ 审批 \u{1F489}';
    expect(Buffer.from(sha256(new TextEncoder().encode(text))).toString('hex')).toBe(createHash('sha256').update(text).digest('hex'));
  });

  it('base64 decoding matches Node, including padding, url-safe letters and stray characters', () => {
    const r = rng(11);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=-_ .!\n';
    const cases = [SAMPLE.publicKey, SAMPLE.signature, '', '=', 'QQ==', 'QQ', 'QUJD', 'QU=JD', 'Q Q = =', 'a-b_c'];
    for (let n = 0; n < 2000; n++) cases.push(Array.from({ length: Math.floor(r() * 40) }, () => alphabet[Math.floor(r() * alphabet.length)]).join(''));
    for (const s of cases) expect([...WebBuffer.from(s, 'base64')], JSON.stringify(s)).toEqual([...Buffer.from(s, 'base64')]);
  });
});

describe('the browser verifier gives exactly what the command-line verifier gives', () => {
  const both = async (rec: unknown, key?: string) => {
    const a = verifyRecord(copy(rec) as ReleaseRecord, key);
    const b = await web.verifyInBrowser(copy(rec) as ReleaseRecord, key);
    expect(b, JSON.stringify(rec).slice(0, 300)).toEqual(a);
    return a;
  };

  it('uses the same sample key id as the command line, and the sample verifies', async () => {
    expect(web.SAMPLE_KEY_ID).toBe(CLI_KEY);
    expect((await both(SAMPLE, CLI_KEY)).valid).toBe(true);
    expect((await both(SAMPLE)).valid).toBe(true);
    expect((await both(SAMPLE, '0'.repeat(64))).valid).toBe(false);
  });

  it('every cheat on the page is NOT VALID in both', async () => {
    for (let i = 0; i < web.RECORD_CHEATS.length; i++) expect((await both(web.cheated(i), CLI_KEY)).valid).toBe(false);
  });

  it('records signed just now with fresh keys (real Ed25519 signatures) agree, valid and forged', async () => {
    const base: ReleaseSnapshot = JSON.parse(readFileSync(join(root, 'eval/cases.json'), 'utf8')).base;
    const now = new Date('2026-12-10T12:00:00Z');
    const k1 = newSigningKey(), k2 = newSigningKey();
    const r1 = buildRecord(base, evaluateRelease(base, undefined, now), { accountId: 'qa1', displayName: 'Quinn (Quality)' }, now, k1);
    const r2 = buildRecord(base, evaluateRelease(base, undefined, now), { accountId: 'qa1', displayName: 'Quinn (Quality)' }, now, k2);
    expect((await both(r1, r1.keyId)).valid).toBe(true);
    expect((await both(r2, r1.keyId)).valid).toBe(false); // forged with another key
    expect((await both({ ...r1, signature: r2.signature }, r1.keyId)).valid).toBe(false);
    expect((await both({ ...r1, publicKey: r2.publicKey, keyId: r2.keyId }, r2.keyId)).valid).toBe(false);
  });

  it('400 random changes to the sealed sample agree, problem by problem', async () => {
    const r = rng(2026);
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
    const leaves = (x: any, path: (string | number)[] = []): (string | number)[][] =>
      x && typeof x === 'object' ? Object.keys(x).flatMap((k) => leaves(x[k], [...path, Array.isArray(x) ? Number(k) : k])) : [path];
    let invalid = 0;
    for (let n = 0; n < 400; n++) {
      const rec: any = copy(SAMPLE);
      const kind = n % 8;
      if (kind <= 3) { // change one value anywhere
        const path = pick(leaves(rec));
        let parent = rec; for (const p of path.slice(0, -1)) parent = parent[p];
        const last = path[path.length - 1] as any, v = parent[last];
        parent[last] = typeof v === 'string' ? (v.length && r() < 0.5 ? v.slice(0, -1) + pick(['A', '/', '=', 'é', '0']) : v + 'x')
          : typeof v === 'number' ? v + 1 : typeof v === 'boolean' ? !v : v === null ? 'x' : v;
      } else if (kind === 4) { // drop or repeat an entry
        const i = Math.floor(r() * rec.entries.length);
        if (r() < 0.5) rec.entries.splice(i, 1); else rec.entries.splice(i, 0, copy(rec.entries[i]));
      } else if (kind === 5) { // swap two entries
        const i = Math.floor(r() * rec.entries.length), j = Math.floor(r() * rec.entries.length);
        [rec.entries[i], rec.entries[j]] = [rec.entries[j], rec.entries[i]];
      } else if (kind === 6) { // a top-level field removed, added or retyped
        const f = pick(Object.keys(rec));
        if (r() < 0.4) delete rec[f]; else if (r() < 0.5) rec.note = 'approved'; else rec[f] = pick([null, 1, [], {}, 'x']);
      } else { // garbage in the key or signature
        const f = pick(['publicKey', 'signature']);
        rec[f] = rec[f].slice(0, Math.floor(r() * rec[f].length)) + pick(['', '!!', ' ', '==', '-_']) + rec[f].slice(Math.floor(r() * rec[f].length));
      }
      const v = await both(rec, r() < 0.8 ? CLI_KEY : undefined);
      if (!v.valid) invalid++;
    }
    expect(invalid).toBeGreaterThan(300); // nearly every change must be caught; the rest are no-ops like rewriting a value to itself
  });
});

describe('docs/index.html', () => {
  it('is exactly what playground/build.ts makes from the current source', async () => {
    expect(readFileSync(join(root, 'docs/index.html'), 'utf8') === (await pageHtml())).toBe(true);
  }, 60_000);

  it('the README picture is what the recorded results draw: 19 let through, 19 blocked', () => {
    const svg = readFileSync(join(root, 'docs/img/gaps.svg'), 'utf8');
    expect(svg).toBe(gapsSvg());
    expect(svg).toContain('A Done check blocks 0; Traceline blocks 19.');
    expect(svg.match(/fill="#e5484d"/g)).toHaveLength(19);
    expect(svg.match(/stroke="#4cc38a"/g)).toHaveLength(19);
  });

  it('the four cases give what their cards are for: blocked, ready, not guessed, not valid', async () => {
    expect(web.evaluate(web.withTampers([0])).verdict).toBe('BLOCKED');
    expect(web.evaluate(web.fairChange()).verdict).toBe('READY');
    // The fair case is READY because of the re-test and re-approval, not because the edit is ignored.
    expect(web.evaluate(web.applyFair(1)).verdict).toBe('BLOCKED');
    expect(web.evaluate(web.applyFair(2)).verdict).toBe('BLOCKED');
    expect(web.evaluate(web.withTampers([8])).verdict).toBe('INCONCLUSIVE');
    expect((await web.checkRecordText(JSON.stringify(web.cheated(1)), CLI_KEY)).tone).toBe('bad');
  });

  it('runs the same ten tamper changes as eval/judge.ts, and the clean release is READY', () => {
    expect(web.TAMPERS.map((t) => t.change)).toHaveLength(10);
    expect(web.evaluate(web.BASE).verdict).toBe('READY');
    for (let i = 0; i < web.TAMPERS.length; i++) expect(web.evaluate(web.withTampers([i])).verdict).not.toBe('READY');
  });
});

describe('what the page shows for a pasted record (checkRecordText)', () => {
  it('the sealed sample with the right key reads VALID; without a key it reads NOT CHECKED', async () => {
    const good = await web.checkRecordText(JSON.stringify(SAMPLE), CLI_KEY);
    expect([good.tone, good.label.split(':')[0]]).toEqual(['good', 'VALID']);
    const nokey = await web.checkRecordText(JSON.stringify(SAMPLE), '');
    expect([nokey.tone, nokey.label.split(':')[0]]).toEqual(['warn', 'NOT CHECKED']);
  });

  it('never says VALID for input the verifier cannot walk or that is not a record', async () => {
    // Built as text: JSON.stringify itself can't walk data nested this deep.
    const nested = '['.repeat(20000) + '"x"' + ']'.repeat(20000);
    const rec: any = copy(SAMPLE); rec.entries[0].data = '@@DEEP@@';
    const odd = (f: (x: any) => void) => { const x: any = copy(SAMPLE); f(x); return JSON.stringify(x); };
    const inputs = [JSON.stringify(rec).replace('"@@DEEP@@"', nested),
      odd((x) => { x.signer.displayName = { toString: 'x' }; }), odd((x) => { x.projectKey = { toString: 'x', valueOf: 'y' }; }),
      odd((x) => { x.createdAt = { toString: 'x' }; }), odd((x) => { x.signer = 'Quinn'; }), 'null', '"x"', '[]', '42', '{', '', JSON.stringify({ ...SAMPLE, entries: null })];
    for (const text of inputs) {
      const v = await web.checkRecordText(text, CLI_KEY);
      expect(v.tone, text.slice(0, 40)).toBe('bad');
      expect(v.label.startsWith('NOT VALID') || v.label.startsWith('The key id'), v.label).toBe(true);
    }
  });

  it('a malformed key id is refused rather than ignored', async () => {
    expect((await web.checkRecordText(JSON.stringify(SAMPLE), 'abc')).tone).toBe('bad');
  });

  it('the page never says VALID where the command-line verifier does not, on 200 changed records', async () => {
    const r = rng(99);
    for (let n = 0; n < 200; n++) {
      const rec: any = copy(SAMPLE);
      const e = rec.entries[Math.floor(r() * rec.entries.length)];
      e.data = r() < 0.5 ? { ...e.data, x: n } : e.data;
      const view = await web.checkRecordText(JSON.stringify(rec), CLI_KEY);
      if (view.tone === 'good') expect(verifyRecord(copy(rec), CLI_KEY).valid).toBe(true);
    }
  });
});

describe('the trace picture (tracePicture) and the page text around it', () => {
  const findingsOf = (r: any) => [...r.releaseFindings, ...r.requirements.flatMap((q: any) => q.findings)];
  const placed = (pic: any) => [...pic.rows.flatMap((row: any) => Object.values(row.links).flatMap((l: any) => l.findings)), ...pic.loose];

  it('places every finding exactly once, for the clean release, each change and every pair of changes', () => {
    const sets: number[][] = [[]];
    for (let i = 0; i < web.TAMPERS.length; i++) { sets.push([i]); for (let j = i + 1; j < web.TAMPERS.length; j++) sets.push([i, j]); }
    for (const s of sets) {
      const snap = web.withTampers(s);
      const r = web.evaluate(snap);
      const pic = web.tracePicture(snap, r);
      const all = findingsOf(r);
      const got = placed(pic);
      expect(got.length, `changes ${s}`).toBe(all.length);
      for (const f of all) expect(got.filter((g: any) => g === f).length, `changes ${s}: ${f.rule}`).toBe(1);
      // A TRACED requirement's links are all clear.
      for (const row of pic.rows) {
        const states = Object.values(row.links).map((l: any) => l.state);
        const clear = states.every((x) => x === 'ok' || x === 'none');
        if (row.verdict === 'TRACED') expect(clear, `changes ${s}: ${row.key}`).toBe(true);
      }
    }
  });

  it('the clean release draws every link as traced or not needed', () => {
    const r = web.evaluate(web.BASE);
    const pic = web.tracePicture(web.BASE, r);
    expect(pic.loose).toEqual([]);
    for (const row of pic.rows) for (const l of Object.values(row.links) as any[]) expect(['ok', 'none']).toContain(l.state);
  });

  it('has one plain-words note for each change and each forgery', () => {
    expect(web.ATTACK_NOTES.length).toBe(web.TAMPERS.length);
    expect(web.CHEAT_NOTES.length).toBe(web.RECORD_CHEATS.length);
  });

  it('names the broken entry for a changed record, the same one the command-line verifier names', async () => {
    for (let i = 0; i < web.RECORD_CHEATS.length; i++) {
      const rec = web.cheated(i);
      const view = await web.checkRecordText(JSON.stringify(rec), CLI_KEY);
      expect(view.tone, `cheat ${i}`).toBe('bad');
      expect(view.brokenAt, `cheat ${i}`).toBe(verifyRecord(copy(rec), CLI_KEY).brokenAt);
      if (view.brokenAt) expect(view.entries!.some((e) => e.id === view.brokenAt)).toBe(true);
    }
  });

  it('fills every proof number on the page from the committed result files', () => {
    const html = readFileSync(join(root, 'docs/index.html'), 'utf8');
    expect(html).not.toMatch(/\{\{[A-Z_]+\}\}/);
    const ev = JSON.parse(readFileSync(join(root, 'eval/results/latest.json'), 'utf8')).summary;
    const runs = JSON.parse(readFileSync(join(root, 'loop/mutation.json'), 'utf8')).runs;
    const last = runs[runs.length - 1];
    expect(html).toContain(`${ev.verdictCorrect}<small>/${ev.cases}</small>`);
    expect(html).toContain(`${ev.gapsBlocked.traceline}<small>/${ev.gapsBlocked.of}</small>`);
    expect(html).toContain(`${last.killed}<small>/${last.total}</small>`);
  });

  it('computes the "one minute" story card from the engine: READY before, BLOCKED after, by the staleness rules', () => {
    const s = web.storyStale();
    expect(s.before).toBe('READY');
    expect(s.after).toBe('BLOCKED');
    const after0 = evaluateRelease(web.withTampers([0]), undefined, web.NOW);
    const engineRules = [...new Set([...after0.releaseFindings, ...after0.requirements.flatMap((q) => q.findings)].map((f) => f.rule))];
    expect([...s.rules].sort()).toEqual(engineRules.sort());
    expect(s.rules).toEqual(expect.arrayContaining(['APPROVAL_STALE', 'STALE_VERIFICATION']));
    const B: any = web.BASE;
    const link = B.links.find((l: any) => l.to === s.key && l.type === 'verifies');
    const test = B.tests.find((t: any) => t.key === link.from);
    const ap = B.approvals.find((a: any) => a.requirementKey === s.key);
    expect(s.test).toBe(test.key);
    expect(s.passedOn).toBe(test.runs[0].version);
    expect(s.passedOn).toBe(B.version);
    expect(s.approver).toBe(B.people.find((p: any) => p.accountId === ap.approverId).displayName);
    expect(s.approver).not.toBe(B.people.find((p: any) => p.accountId === B.requirements[0].authorId).displayName);
    expect(Date.parse(s.editedAt) - Date.parse(s.approvedAt)).toBe(60_000);
    expect(Date.parse(s.passedAt)).toBeLessThan(Date.parse(s.approvedAt));
    const after = evaluateRelease(web.withTampers([0]), undefined, web.NOW);
    expect(s.gaps).toBe(web.gapsToClose(after));
  });

  it('computes the "one entry" story card from the record: stored hash differs from the data now, and the verifier names that entry', () => {
    const s = web.storyForgery();
    expect(s.total).toBe(SAMPLE.entries.length);
    expect(SAMPLE.entries[s.index].id).toBe(s.id);
    expect(s.stored).toBe(SAMPLE.entries[s.index].hash);
    expect(s.recomputed).not.toBe(s.stored);
    expect([s.signedVersion, s.nowVersion]).toEqual(['3.1.0', '3.0.2']);
    expect(verifyRecord(copy(s.record), CLI_KEY).brokenAt).toBe(s.id);
  });

  it('links only to files and README sections that exist', () => {
    const html = readFileSync(join(root, 'docs/index.html'), 'utf8');
    const files = [...html.matchAll(/github\.com\/acirema792\/traceline\/blob\/main\/([^"#?]+)/g)].map((m) => m[1]);
    expect(files.length).toBeGreaterThan(4);
    // Links the page script builds (the story cards) as well as the ones in the template.
    const main = readFileSync(join(root, 'playground/main.ts'), 'utf8');
    const built = [...main.matchAll(/\$\{GH\}([^`'"]+)/g)].map((m) => m[1]);
    expect(built.length).toBeGreaterThanOrEqual(3);
    for (const f of new Set([...files, ...built])) expect(() => readFileSync(join(root, f)), f).not.toThrow();
    const slug = (h: string) => h.toLowerCase().replace(/[^a-z0-9 -]/g, '').trim().replace(/ /g, '-');
    const anchors = new Set(readFileSync(join(root, 'README.md'), 'utf8').split('\n').filter((l) => /^#{1,4} /.test(l)).map((l) => slug(l.replace(/^#+ /, ''))));
    const used = [...html.matchAll(/github\.com\/acirema792\/traceline#([a-z0-9-]+)/g)].map((m) => m[1]);
    expect(used.length).toBe(2);
    for (const a of used) expect(anchors.has(a), a).toBe(true);
  });
});

describe('the trace picture on data shaped like a real Jira site (review findings)', () => {
  const run = (edit: (s: any) => void) => { const s: any = copy(web.BASE); edit(s); const r = web.evaluate(s); return { r, pic: web.tracePicture(s, r) }; };
  const row = (pic: any, key: string) => pic.rows.find((x: any) => x.key === key);

  it('draws a risk control recorded as a "mitigates" link as that hazard, not as "No hazard"', () => {
    const { r, pic } = run((s) => { s.hazards[0].controlledBy = []; s.links.push({ from: s.hazards[0].key, to: 'EV-1', type: 'mitigates' }); });
    expect(r.verdict).toBe('READY');
    const c = row(pic, 'EV-1').links.control;
    expect(c.state).toBe('ok');
    expect(c.title).toBe(s0().hazards[0].key);
  });

  it('puts a linked test that can not be found on the test link', () => {
    const { pic } = run((s) => { const l = s.links.find((x: any) => x.type === 'verifies' && x.to === 'EV-1'); l.from = 'EV-99'; });
    const links = row(pic, 'EV-1').links;
    expect(links.test.state).not.toBe('ok');
    expect(links.requirement.findings.filter((f: any) => f.rule === 'UNREADABLE')).toEqual([]);
  });
});
const s0 = () => web.BASE as any;
