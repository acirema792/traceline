// What the browser playground runs. Everything that decides comes from the app's own source:
// the engine (src/engine/evaluate.ts), the ten tamper changes (eval/tamper.ts) and the record
// verifier (src/record/record.ts). Only node:crypto and Buffer are swapped for browser
// equivalents (playground/shims), and test/playground.test.ts holds the result equal to the
// command-line verifier.

import { evaluateRelease, gapsToClose, ENGINE_VERSION } from '../src/engine/evaluate';
import type { ReleaseResult, ReleaseSnapshot } from '../src/engine/types';
import { canonical, chain, signedPayload, verifyRecord, type ReleaseRecord, type Verification } from '../src/record/record';
import { RULE_FIX, RULE_LABEL } from '../src/frontend/labels';
import { applyOps, NOW, TAMPERS, type Op } from '../eval/tamper';
import { primeSignature } from './shims/node-crypto';
import cases from '../eval/cases.json';
import sampleRecord from '../eval/records/sample-record.json';

export { ENGINE_VERSION, gapsToClose, RULE_FIX, RULE_LABEL, TAMPERS, NOW, canonical };
export type { Op, ReleaseResult, ReleaseSnapshot, ReleaseRecord, Verification };

/** The eval's clean release: READY until something is changed. */
export const BASE: ReleaseSnapshot = (cases as any).base;
/** Same as SAMPLE_KEY_ID in eval/verify-record.ts (a test checks they match). */
export const SAMPLE_KEY_ID = '7416a03843666ae4d14278d5641477a0d29150af86fb4ccf66c3d3473749d029';
export const SAMPLE_RECORD = sampleRecord as unknown as ReleaseRecord;

export function evaluate(snap: ReleaseSnapshot): ReleaseResult {
  return evaluateRelease(snap, undefined, NOW);
}

export function withTampers(on: number[]): ReleaseSnapshot {
  return applyOps(BASE, on.flatMap((i) => TAMPERS[i].ops));
}

/** verifyRecord from src/record/record.ts, after the browser has checked the signature. */
export async function verifyInBrowser(r: ReleaseRecord, pinnedKeyId?: string): Promise<Verification> {
  if (r && typeof r === 'object' && typeof (r as any).publicKey === 'string' && typeof (r as any).signature === 'string') {
    await primeSignature(signedPayload(r), r.publicKey, r.signature);
  }
  return verifyRecord(r, pinnedKeyId);
}

const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
const at = (x: ReleaseRecord, id: string) => x.entries.find((e) => e.id === id)!.data as any;
function rehash(x: ReleaseRecord) {
  const again = chain(x.entries.map((e) => ({ id: e.id, data: e.data })));
  x.entries = again; x.head = again[again.length - 1].hash;
}

/**
 * The changes from `eval/verify-record.ts --demo` that need no private key. The two that sign
 * (re-signing with the real key, forging with another key) run on the command line.
 */
export const RECORD_CHEATS: Array<{ change: string; edit: (x: ReleaseRecord) => void }> = [
  { change: "EV-11's passing run moved from 3.1.0 to 3.0.2", edit: (x) => { at(x, 'test/EV-11').runs[0].version = '3.0.2'; } },
  { change: "EV-1's approver swapped, then every hash recomputed", edit: (x) => { at(x, 'approval/EV-1')[0].approverId = 'po1'; rehash(x); } },
  { change: 'Signer name changed', edit: (x) => { x.signer.displayName = 'Someone else'; } },
  { change: 'Signing date moved a week earlier', edit: (x) => { x.createdAt = '2026-12-03T12:00:00.000Z'; } },
  { change: 'Hazard EV-21 removed from the record', edit: (x) => { x.entries = x.entries.filter((e) => e.id !== 'hazard/EV-21'); } },
  { change: 'Verdict in the evidence flipped to BLOCKED', edit: (x) => { at(x, 'result').verdict = 'BLOCKED'; } },
];

export function cheated(i: number): ReleaseRecord {
  const x = copy(SAMPLE_RECORD); RECORD_CHEATS[i].edit(x); return x;
}

// ---------- What the page shows for a record (kept here so tests can hold it) ----------

export interface RecordView { tone: 'good' | 'bad' | 'warn'; label: string; problems: string[] }

let ed25519: Promise<boolean> | undefined;
/** Whether this browser's Web Crypto can check Ed25519 (asked once, with the sample's public key). */
export function ed25519Supported(): Promise<boolean> {
  ed25519 ??= (async () => {
    try {
      const der = Uint8Array.from(atob(SAMPLE_RECORD.publicKey), (c) => c.charCodeAt(0));
      await crypto.subtle.importKey('spki', der, { name: 'Ed25519' }, false, ['verify']);
      return true;
    } catch { return false; }
  })();
  return ed25519;
}

/** Reads the text box and the key id field the way the page does; never throws, never VALID by default. */
export async function checkRecordText(text: string, keyText: string): Promise<RecordView> {
  const bad = (label: string, problems: string[] = []): RecordView => ({ tone: 'bad', label, problems });
  if (!(await ed25519Supported())) {
    return { tone: 'warn', label: "This browser can't check Ed25519 signatures, so even a genuine record can't be confirmed here. Use a current Chrome, Edge, Firefox or Safari, or the command line.", problems: [] };
  }
  let r: any;
  try { r = JSON.parse(text); } catch (e: any) { return bad(`NOT VALID: this is not JSON (${e?.message ?? e})`); }
  if (!r || typeof r !== 'object' || Array.isArray(r)) return bad('NOT VALID: a signed record is a JSON object.');
  const key = keyText.trim();
  if (key && !/^[0-9a-fA-F]{64}$/.test(key)) return bad('The key id must be the 64-character id shown on the Signed record tab.');
  let v: Verification;
  try { v = await verifyInBrowser(r, key || undefined); } catch (e: any) {
    return bad(`NOT VALID: the record could not be checked (${e?.message ?? e}).`);
  }
  // Header fields are shown as text even when they aren't strings ({"toString": "x"} can't break this).
  const t = (x: unknown) => (typeof x === 'string' ? x : JSON.stringify(x) ?? String(x));
  const sig = r.signer && typeof r.signer === 'object' ? r.signer.displayName : undefined;
  const about = `${t(r.projectKey)} ${t(r.version)}, “${t(r.meaning)}”, ${t(r.verdict)}, signed by ${t(sig)} on ${t(r.createdAt).slice(0, 10)}`;
  if (!v.valid) return bad(`NOT VALID: ${about}`, v.problems);
  return key ? { tone: 'good', label: `VALID: ${about}`, problems: [] }
    : { tone: 'warn', label: `NOT CHECKED: consistent, but no key id given: ${about}`, problems: [] };
}
