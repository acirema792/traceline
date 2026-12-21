// What the browser playground runs. Everything that decides comes from the app's own source:
// the engine (src/engine/evaluate.ts), the ten tamper changes (eval/tamper.ts) and the record
// verifier (src/record/record.ts). Only node:crypto and Buffer are swapped for browser
// equivalents (playground/shims), and test/playground.test.ts holds the result equal to the
// command-line verifier.

import { evaluateRelease, gapsToClose, ENGINE_VERSION } from '../src/engine/evaluate';
import type { Finding, ReleaseResult, ReleaseSnapshot, RuleId } from '../src/engine/types';
import { canonical, chain, signedPayload, verifyRecord, type ReleaseRecord, type Verification } from '../src/record/record';
import { RULE_FIX, RULE_LABEL } from '../src/frontend/labels';
import { applyOps, NOW, TAMPERS, type Op } from '../eval/tamper';
import { primeSignature } from './shims/node-crypto';
import cases from '../eval/cases.json';
import sampleRecord from '../eval/records/sample-record.json';

export { ENGINE_VERSION, gapsToClose, RULE_FIX, RULE_LABEL, TAMPERS, NOW, canonical };
export type { Finding, Op, ReleaseResult, ReleaseSnapshot, ReleaseRecord, RuleId, Verification };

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

/**
 * The first change done properly: the same edit, then the test run again and the approval given
 * again, in that order (the eval's look-alike L08). It must come out READY, or the gate would only
 * be blocking everything.
 */
export const FAIR_OPS: Op[] = [
  ...TAMPERS[0].ops,
  { path: 'tests/0/runs/0/executedAt', value: '2026-11-22T09:00:00Z' },
  { path: 'approvals/0/approvedAt', value: '2026-11-23T09:00:00Z' },
];
/** The first n steps of the fair change: 1 is the edit alone, 2 adds the new test run, 3 the new approval. */
export const applyFair = (n: number): ReleaseSnapshot => applyOps(BASE, FAIR_OPS.slice(0, n));
export const fairChange = (): ReleaseSnapshot => applyFair(FAIR_OPS.length);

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

export interface RecordView {
  tone: 'good' | 'bad' | 'warn';
  label: string;
  problems: string[];
  /** Header fields as text, for the certificate (absent when the input isn't a record object). */
  header?: { project: string; version: string; meaning: string; verdict: string; signer: string; date: string; keyId: string; head: string; gaps: string };
  /** The record's entries as given, and the first one the verifier found off the signed chain. */
  entries?: Array<{ id: string; hash: string }>;
  brokenAt?: string;
}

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
  const header = { project: t(r.projectKey), version: t(r.version), meaning: t(r.meaning), verdict: t(r.verdict), signer: t(sig),
    date: t(r.createdAt).slice(0, 10), keyId: t(r.keyId), head: t(r.head), gaps: t(r.gaps) };
  const entries = Array.isArray(r.entries)
    ? r.entries.map((e: any) => ({ id: e && typeof e === 'object' ? t(e.id) : t(e), hash: e && typeof e === 'object' ? t(e.hash) : '' }))
    : undefined;
  const extra = { header, entries, brokenAt: v.brokenAt };
  if (!v.valid) return { ...bad(`NOT VALID: ${about}`, v.problems), ...extra };
  return key ? { tone: 'good', label: `VALID: ${about}`, problems: [], ...extra }
    : { tone: 'warn', label: `NOT CHECKED: consistent, but no key id given: ${about}`, problems: [], ...extra };
}

// ---------- The trace picture (kept here so tests can hold it) ----------

export type LinkName = 'requirement' | 'control' | 'test' | 'approval';
export type LinkState = 'ok' | 'gap' | 'unknown' | 'none';
export interface TraceLink { state: LinkState; title: string; lines: string[]; findings: Finding[] }
export interface TraceRow { key: string; summary: string; safetyClass: string; verdict: string; links: Record<LinkName, TraceLink> }
export interface TracePicture { rows: TraceRow[]; loose: Finding[] }

const LINK_OF: Partial<Record<RuleId, LinkName>> = {
  NO_TEST: 'test', TEST_NOT_PASSED: 'test', TEST_WRONG_VERSION: 'test', STALE_VERIFICATION: 'test',
  NO_RISK_CONTROL_LINK: 'control', HAZARD_CONTROL_UNVERIFIED: 'control',
  NO_APPROVAL: 'approval', SELF_APPROVAL: 'approval', APPROVER_NOT_AUTHORIZED: 'approval', APPROVAL_STALE: 'approval',
  APPROVED_BEFORE_VERIFIED: 'approval', OPEN_ANOMALY_NO_RATIONALE: 'requirement', SCOPE_REMOVED: 'requirement',
};
// Non-breaking hyphens, so a date never wraps in the middle.
const day = (iso: unknown) => (typeof iso === 'string' ? iso.slice(0, 10).replace(/-/g, '\u2011') : '');

/**
 * Lays the engine's result out as one chain per requirement: requirement → risk control → test → approval.
 * It only places findings; it never decides. A finding it can't place goes to `loose`, so nothing is hidden.
 */
export function tracePicture(snap: ReleaseSnapshot, r: ReleaseResult): TracePicture {
  const S: any = snap;
  const arr = (x: unknown) => (Array.isArray(x) ? x : []);
  const person = (id: string) => arr(S.people).find((p: any) => p?.accountId === id);
  // Keys that name a test or a hazard: issues of those kinds, and anything linked as one (a linked
  // test that can't be read is still a test link).
  const testKeys = new Set([...arr(S.tests).map((t: any) => t?.key), ...arr(S.links).filter((l: any) => l?.type === 'verifies').map((l: any) => l.from)]);
  const hazardKeys = new Set([...arr(S.hazards).map((h: any) => h?.key), ...arr(S.links).filter((l: any) => l?.type === 'mitigates').map((l: any) => l.from)]);
  const reqKeys = new Set(r.requirements.map((q) => q.key));
  const rows: TraceRow[] = r.requirements.map((q) => {
    // The engine's own list of hazards this requirement controls (controlledBy and "mitigates" links alike).
    const hz = arr(q.hazards).map((k: any) => arr(S.hazards).find((h: any) => h?.key === k) ?? { key: k, summary: 'hazard' });
    const verifying = arr(S.links).filter((l: any) => l?.to === q.key && l?.type === 'verifies').map((l: any) => l.from);
    const tests = arr(S.tests).filter((t: any) => verifying.includes(t?.key));
    const approvals = arr(S.approvals).filter((a: any) => a?.requirementKey === q.key);
    const req: any = arr(S.requirements).find((x: any) => x?.key === q.key) ?? {};
    return {
      key: q.key, summary: q.summary, safetyClass: q.safetyClass, verdict: q.verdict,
      links: {
        requirement: { state: 'ok', title: `${q.key} · class ${q.safetyClass}`, lines: [q.summary, `Last changed ${day(req.changedAt)}`], findings: [] },
        control: hz.length
          ? { state: 'ok', title: hz.map((h: any) => String(h.key)).join(', '), lines: hz.map((h: any) => `Controls “${String(h.summary)}”`), findings: [] }
          : { state: 'none', title: 'No hazard', lines: ['Not a risk control'], findings: [] },
        test: tests.length
          ? { state: 'ok', title: tests.map((t: any) => String(t.key)).join(', '), lines: tests.map((t: any) => {
              const runs = arr(t.runs).filter((x: any) => x && typeof x === 'object')
                .sort((a: any, b: any) => (Date.parse(b.executedAt) || 0) - (Date.parse(a.executedAt) || 0));
              // The newest run on this release's version, as the engine reads it; else the newest run at all.
              const last = runs.find((x: any) => x.version === S.version) ?? runs[0];
              return last ? `${String(last.result)} on ${String(last.version)} · ${day(last.executedAt)}` : 'Never run';
            }), findings: [] }
          : { state: 'ok', title: 'No verifying test', lines: [verifying.length ? 'Linked test not found' : 'Nothing linked with “verifies”'], findings: [] },
        approval: approvals.length
          ? { state: 'ok', title: approvals.map((a: any) => String(person(a.approverId)?.displayName ?? a.approverId)).join(', '), lines: approvals.map((a: any) => {
              const p = person(a.approverId);
              return `${p ? arr(p.roles).join(', ') || 'no role' : 'unknown account'} · ${day(a.approvedAt)}`;
            }), findings: [] }
          : { state: 'ok', title: 'Not approved', lines: ['No approval recorded'], findings: [] },
      },
    };
  });
  const byKey = new Map(rows.map((x) => [x.key, x]));
  const loose: Finding[] = [];
  const place = (row: TraceRow | undefined, name: LinkName, f: Finding) => {
    if (!row) return false;
    const link = row.links[name];
    link.findings.push(f);
    const st: LinkState = f.kind === 'INCONCLUSIVE' ? 'unknown' : 'gap';
    if (link.state !== 'gap') link.state = st;
    return true;
  };
  for (const f of [...r.requirements.flatMap((q) => q.findings), ...r.releaseFindings]) {
    let name = LINK_OF[f.rule];
    if (!name) { // UNREADABLE: the link it names
      name = f.evidence.some((k) => testKeys.has(k)) ? 'test' : f.evidence.some((k) => hazardKeys.has(k)) ? 'control' : 'requirement';
    }
    if (reqKeys.has(f.subject)) { place(byKey.get(f.subject), name, f); continue; }
    // A hazard finding belongs to the requirements that control it: those in its evidence, or else
    // those the engine lists as controlling the hazard it names.
    let owners = f.evidence.filter((k) => reqKeys.has(k));
    if (!owners.length) {
      const named = new Set([f.subject, ...f.evidence]);
      owners = r.requirements.filter((q) => arr(q.hazards).some((h: any) => named.has(h))).map((q) => q.key);
    }
    if (owners.length) { owners.forEach((k) => place(byKey.get(k), name!, f)); continue; }
    loose.push(f);
  }
  // A requirement that can't be read is not checked further, so its other links can't be called traced.
  for (const row of rows) {
    if (row.links.requirement.findings.some((f) => f.rule === 'UNREADABLE')) {
      for (const n of ['control', 'test', 'approval'] as LinkName[]) if (row.links[n].state === 'ok') row.links[n].state = 'unknown';
    }
  }
  return { rows, loose };
}

// ---------- What each change is, in a person's words (one per TAMPERS / RECORD_CHEATS row; a test checks the counts) ----------

export const ATTACK_NOTES: Array<{ icon: string; inJira: string }> = [
  { icon: 'edit', inJira: 'Someone rewords the requirement right after Quality signs it off.' },
  { icon: 'link', inJira: 'The test is still linked, just with the wrong link type.' },
  { icon: 'calendar', inJira: 'The only passing run was on the previous version’s build.' },
  { icon: 'flask', inJira: 'The newest run of the requirement’s test failed.' },
  { icon: 'user', inJira: 'The approval on record is from the class B requirement’s own author, a developer also in Quality.' },
  { icon: 'user', inJira: 'The approval on record is from someone outside the approver role.' },
  { icon: 'shield', inJira: 'The hazard loses the requirement that controls it.' },
  { icon: 'bug', inJira: 'A Critical bug against the requirement is open, with no risk rationale.' },
  { icon: 'eyeoff', inJira: 'The person checking can’t open the test issue.' },
  { icon: 'usergone', inJira: 'The account that approved was deleted.' },
];

export const CHEAT_NOTES: Array<{ icon: string; how: string }> = [
  { icon: 'calendar', how: 'Rewrite which version the pass was recorded on.' },
  { icon: 'user', how: 'Swap the approver, then recompute every hash so the chain looks intact.' },
  { icon: 'edit', how: 'Put another name on the signature.' },
  { icon: 'calendar', how: 'Backdate the sign-off by a week.' },
  { icon: 'trash', how: 'Delete the hazard from the evidence.' },
  { icon: 'edit', how: 'Edit the stored verdict.' },
];

// ---------- The story cards at the top of the page (computed, never typed in; a test holds them) ----------

const rulesIn = (r: ReleaseResult) => [...new Set([...r.releaseFindings, ...r.requirements.flatMap((q) => q.findings)].map((f) => f.rule))] as RuleId[];

/** Chapter 2: the first change (EV-1 edited one minute after its approval), before and after. */
export function storyStale() {
  const B: any = BASE;
  const snap: any = withTampers([0]);
  const before = evaluate(BASE);
  const after = evaluate(snap);
  const req = B.requirements[0];
  const link = B.links.find((l: any) => l.to === req.key && l.type === 'verifies');
  const test = B.tests.find((t: any) => t.key === link.from);
  const approval = B.approvals.find((a: any) => a.requirementKey === req.key);
  const approver = B.people.find((p: any) => p.accountId === approval.approverId);
  return {
    key: req.key, version: B.version, test: test.key, passedOn: test.runs[0].version, passedAt: test.runs[0].executedAt,
    approver: approver?.displayName ?? approval.approverId, approvedAt: approval.approvedAt,
    editedAt: snap.requirements[0].changedAt,
    before: before.verdict, after: after.verdict, gaps: gapsToClose(after), rules: rulesIn(after),
  };
}

/** Chapter 3: the first record forgery, the entry it touches, its stored hash and the hash its data has now. */
export function storyForgery() {
  const record = cheated(0);
  const id = 'test/EV-11';
  const index = record.entries.findIndex((e) => e.id === id);
  const again = chain(record.entries.map((e) => ({ id: e.id, data: e.data })));
  return {
    record, id, index, total: record.entries.length,
    signedVersion: (SAMPLE_RECORD.entries[index].data as any).runs[0].version as string,
    nowVersion: (record.entries[index].data as any).runs[0].version as string,
    stored: record.entries[index].hash, recomputed: again[index].hash,
  };
}
