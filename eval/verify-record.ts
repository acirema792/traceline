// Check a signed release record anywhere: offline, no Jira, no keys.
//
//   npx tsx eval/verify-record.ts <record.json> [--key <keyId>]   VALID or NOT VALID, and why
//   npx tsx eval/verify-record.ts --demo                         seal the clean release, then try 8 ways to cheat
//
// The committed sample, eval/records/sample-record.json, is the clean release from eval/cases.json,
// sealed once with a key whose private half was thrown away. Change any character in a copy of it
// and run this again.

import { readFileSync } from 'node:fs';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { join, resolve } from 'node:path';
import { evaluateRelease } from '../src/engine/evaluate';
import type { ReleaseSnapshot } from '../src/engine/types';
import { buildRecord, canonical, newSigningKey, ReleaseRecord, signedPayload, verifyRecord } from '../src/record/record';

export const SAMPLE = join(__dirname, 'records', 'sample-record.json');
export const SAMPLE_KEY_ID = '7416a03843666ae4d14278d5641477a0d29150af86fb4ccf66c3d3473749d029';
export const NOW = new Date('2026-12-10T12:00:00Z');

const args = process.argv.slice(2);
const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s.padEnd(n));
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));

function rehash(r: ReleaseRecord) {
  let prev = '';
  for (const e of r.entries) { prev = createHash('sha256').update(prev + canonical({ id: e.id, data: e.data })).digest('hex'); e.hash = prev; }
  r.head = prev;
}

if (args[0] === '--demo') {
  const base: ReleaseSnapshot = JSON.parse(readFileSync(join(__dirname, 'cases.json'), 'utf8')).base;
  const key = newSigningKey();
  const r = buildRecord(base, evaluateRelease(base, undefined, NOW), { accountId: 'qa1', displayName: 'Quinn (Quality)' }, NOW, key);
  const pinned = r.keyId;
  const resign = (x: ReleaseRecord, k = key) => {
    x.signature = sign(null, Buffer.from(signedPayload(x)), createPrivateKey({ key: Buffer.from(k.privateKey, 'base64'), format: 'der', type: 'pkcs8' })).toString('base64');
  };
  const at = (x: ReleaseRecord, id: string) => x.entries.find((e) => e.id === id)!.data as any;
  const CHEATS: Array<{ change: string; edit: (x: ReleaseRecord) => void }> = [
    { change: "EV-11's passing run moved from 3.1.0 to 3.0.2", edit: (x) => { at(x, 'test/EV-11').runs[0].version = '3.0.2'; } },
    { change: "EV-1's approver swapped, then every hash recomputed", edit: (x) => { at(x, 'approval/EV-1')[0].approverId = 'po1'; rehash(x); } },
    { change: 'Signer name changed', edit: (x) => { x.signer.displayName = 'Someone else'; } },
    { change: 'Signing date moved a week earlier', edit: (x) => { x.createdAt = '2026-12-03T12:00:00.000Z'; } },
    { change: 'Hazard EV-21 removed from the record', edit: (x) => { x.entries = x.entries.filter((e) => e.id !== 'hazard/EV-21'); } },
    { change: 'Verdict in the evidence flipped to BLOCKED', edit: (x) => { at(x, 'result').verdict = 'BLOCKED'; } },
    { change: 'EV-11 run set to FAIL, still READY, re-signed WITH the key', edit: (x) => { at(x, 'test/EV-11').runs[0].result = 'FAIL'; rehash(x); resign(x); } },
    { change: "Whole record forged with the attacker's own key", edit: (x) => { const k = newSigningKey(); Object.assign(x, buildRecord(base, evaluateRelease(base, undefined, NOW), { accountId: 'qa1', displayName: 'Quinn (Quality)' }, NOW, k)); } },
  ];
  const clean = verifyRecord(r, pinned);
  console.log(`Sealed the clean release EV 3.1.0 with a new key ${pinned}: ${r.entries.length} entries, head ${r.head.slice(0, 16)}…`);
  console.log(`  ${pad('Clean record', 52)} ${clean.valid ? 'VALID' : 'NOT VALID  <- unexpected'}`);
  console.log(`\n  ${pad('Change', 52)} ${pad('Result', 10)} Why`);
  let bad = clean.valid ? 0 : 1;
  for (const c of CHEATS) {
    const x = copy(r); c.edit(x);
    const v = verifyRecord(x, pinned);
    if (v.valid) bad++;
    console.log(`  ${pad(c.change, 52)} ${pad(v.valid ? 'VALID' : 'NOT VALID', 10)} ${v.valid ? '<- NOT CAUGHT' : v.problems[0]}`);
  }
  console.log(`\n${CHEATS.length - bad} of ${CHEATS.length} changes caught; the clean record ${clean.valid ? 'verifies' : 'does NOT verify'}.`);
  console.log('Row 7 uses the real private key: even the key holder cannot sign a failing release as READY, because the verifier runs the engine again on the signed evidence.');
  console.log('Row 8 is caught only by the key id: anyone can make a self-consistent record with their own key, so always check against the key id the app shows.');
  process.exit(bad ? 1 : 0);
}

const file = args[0] && !args[0].startsWith('--') ? args[0] : SAMPLE;
const k = args.indexOf('--key');
if (k >= 0 && !/^[0-9a-fA-F]{64}$/.test(args[k + 1] ?? '')) { console.log('--key needs the 64-character key id shown on the Signed record tab.'); process.exit(2); }
const pin = k >= 0 ? args[k + 1] : resolve(file) === resolve(SAMPLE) ? SAMPLE_KEY_ID : undefined;
let r: ReleaseRecord;
try { r = JSON.parse(readFileSync(file, 'utf8')); } catch (e: any) { console.log(`NOT VALID: cannot read ${file} as JSON (${e.message})`); process.exit(1); }
let v: ReturnType<typeof verifyRecord>;
// A record the verifier can't even walk (for example data nested thousands deep) is not valid either.
try { v = verifyRecord(r!, pin); } catch (e: any) { console.log(`NOT VALID: the record could not be checked (${e?.message ?? e})`); process.exit(1); }
// Without a key id, a record forged with someone else's key is consistent with itself: never call that VALID.
const label = !v.valid ? 'NOT VALID' : pin ? 'VALID' : 'NOT CHECKED (consistent, but no key id given)';
// Header fields come from the file as it is: show them as text even when they aren't strings.
const t = (x: unknown) => (typeof x === 'string' ? x : JSON.stringify(x) ?? String(x));
const rr: any = r!;
console.log(`${label}: ${t(rr.projectKey)} ${t(rr.version)}, ${t(rr.meaning)}, ${t(rr.verdict)}${rr.gaps ? ` with ${t(rr.gaps)} gaps` : ''}, signed by ${t(rr.signer?.displayName)} on ${t(rr.createdAt).slice(0, 10)}`);
console.log(`  key ${v.keyId}${pin ? (v.keyId === pin.toLowerCase() ? ' (matches the expected key)' : ` (expected ${pin})`) : ' (no expected key given: pass --key <id> from the app)'}, ${Array.isArray(r!.entries) ? r!.entries.length : 0} entries, head ${String(r!.head).slice(0, 16)}…`);
for (const p of v.problems) console.log(`  - ${p}`);
if (v.valid && !pin) console.log('  Pass --key <id> with the key id shown on the Signed record tab to check who signed it.');
process.exit(!v.valid ? 1 : pin ? 0 : 3);
