// The signed release record: the evidence behind one check, sealed so that anyone can verify it
// later without Jira, and compare it with Jira as it is now.
//
// Each entry (a requirement, a test with its runs, an approval, a link, the verdict...) is hashed
// into a chain: hash_n = sha256(hash_n-1 + canonical JSON of entry n). The head of the chain, the
// release, the signer and what the signature means are signed with the installation's Ed25519 key.
// Changing one character anywhere breaks the chain at that entry, and verification names it.

import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from 'node:crypto';
import type { ReleaseResult, ReleaseSnapshot } from '../engine/types';
import { ENGINE_VERSION, evaluateRelease, gapsToClose } from '../engine/evaluate';

export const RECORD_FORMAT = 'traceline-record/1';

/** What the signature means. Only a READY release can be approved for release. */
export type Meaning = 'Approved for release' | 'Evidence snapshot';

export interface RecordEntry { id: string; data: unknown; hash: string }

export interface ReleaseRecord {
  format: typeof RECORD_FORMAT;
  projectKey: string;
  version: string;
  createdAt: string;
  signer: { accountId: string; displayName: string };
  meaning: Meaning;
  verdict: ReleaseResult['verdict'];
  gaps: number;
  engineVersion: string;
  entries: RecordEntry[];
  head: string;
  /** Base64 SPKI DER of the Ed25519 public key. */
  publicKey: string;
  /** sha256 of the public key DER, in hex: the fingerprint the app shows, so a key can be pinned. */
  keyId: string;
  /** Base64 Ed25519 signature over signedPayload(record). */
  signature: string;
}

export interface SigningKey { publicKey: string; privateKey: string }

/** JSON with object keys sorted at every level, so the same data always hashes the same. */
export function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v as object).sort().filter((k) => (v as any)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonical((v as any)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v ?? null);
}

const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const sorted = <T>(xs: T[], key: (x: T) => string) => [...xs].sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));

/** The evidence of one check, one entry per thing a person could change. */
export function entriesOf(snap: ReleaseSnapshot, result: ReleaseResult): Array<{ id: string; data: unknown }> {
  const body: Array<{ id: string; data: unknown }> = [
    ...snap.requirements.map((r) => ({ id: `requirement/${r.key}`, data: { summary: r.summary, safetyClass: r.safetyClass, changedAt: r.changedAt, authorId: r.authorId, readable: r.readable } })),
    ...snap.tests.map((t) => ({ id: `test/${t.key}`, data: { summary: t.summary, readable: t.readable, runs: sorted(t.runs, (x) => `${x.executedAt}|${x.version}|${x.result}`).map((x) => ({ version: x.version, result: x.result, executedAt: x.executedAt })) } })),
    ...snap.hazards.map((h) => ({ id: `hazard/${h.key}`, data: { summary: h.summary, readable: h.readable, controlledBy: [...h.controlledBy].sort() } })),
    ...snap.links.map((l) => ({ id: `link/${l.from}/${l.to}/${l.type}`, data: { from: l.from, to: l.to, type: l.type } })),
    ...[...new Set(snap.approvals.map((a) => a.requirementKey))].map((k) => ({
      id: `approval/${k}`,
      data: sorted(snap.approvals.filter((a) => a.requirementKey === k), (a) => `${a.approvedAt}|${a.approverId}`).map((a) => ({ approverId: a.approverId, approvedAt: a.approvedAt })),
    })),
    ...(snap.removed ?? []).map((r) => ({ id: `removed/${r.key}`, data: { summary: r.summary, safetyClass: r.safetyClass, removedAt: r.removedAt, readable: r.readable, acceptance: r.acceptance ?? null } })),
    ...snap.anomalies.map((a) => ({ id: `anomaly/${a.key}`, data: { summary: a.summary, severity: a.severity, open: a.open, affects: [...a.affects].sort(), rationale: a.residualRiskRationale ?? null, readable: a.readable } })),
  ];
  // Duplicate ids (a link listed twice) collapse to one entry.
  const unique = [...new Map(body.map((e) => [e.id, e])).values()].sort(byId);
  return [
    { id: 'release', data: { projectKey: snap.projectKey, version: snap.version, approverRole: snap.approverRole, engineVersion: result.engineVersion } },
    ...unique,
    { id: 'people', data: sorted(snap.people, (p) => p.accountId).map((p) => ({ accountId: p.accountId, displayName: p.displayName, roles: [...p.roles].sort() })) },
    { id: 'result', data: resultEntry(result) },
  ];
}

function findingsOf(result: ReleaseResult) {
  return sorted([...result.requirements.flatMap((r) => r.findings), ...result.releaseFindings]
    .map((f) => ({ rule: f.rule, kind: f.kind, subject: f.subject, evidence: [...f.evidence].sort() })), canonical);
}

/** The release as the record holds it, so the verifier can run the engine again on exactly the signed evidence. */
export function snapshotOf(entries: Array<{ id: string; data: any }>): ReleaseSnapshot {
  const of = (kind: string) => entries.filter((e) => e.id.startsWith(`${kind}/`)).map((e) => ({ key: e.id.slice(kind.length + 1), d: e.data }));
  const rel = entries.find((e) => e.id === 'release')?.data ?? {};
  return {
    projectKey: rel.projectKey, version: rel.version, approverRole: rel.approverRole,
    requirements: of('requirement').map(({ key, d }) => ({ key, summary: d.summary, safetyClass: d.safetyClass, changedAt: d.changedAt, authorId: d.authorId, readable: d.readable })),
    tests: of('test').map(({ key, d }) => ({ key, summary: d.summary, readable: d.readable, runs: d.runs })),
    hazards: of('hazard').map(({ key, d }) => ({ key, summary: d.summary, readable: d.readable, controlledBy: d.controlledBy })),
    links: of('link').map(({ d }) => ({ from: d.from, to: d.to, type: d.type })),
    approvals: of('approval').flatMap(({ key, d }) => (d as any[]).map((a) => ({ requirementKey: key, approverId: a.approverId, approvedAt: a.approvedAt }))),
    anomalies: of('anomaly').map(({ key, d }) => ({ key, summary: d.summary, severity: d.severity, open: d.open, affects: d.affects, readable: d.readable, ...(d.rationale === null ? {} : { residualRiskRationale: d.rationale }) })),
    people: entries.find((e) => e.id === 'people')?.data ?? [],
    removed: of('removed').map(({ key, d }) => ({ key, summary: d.summary, safetyClass: d.safetyClass, removedAt: d.removedAt, readable: d.readable, ...(d.acceptance ? { acceptance: d.acceptance } : {}) })),
  };
}

/** What the engine concludes from a snapshot, in the form the record's result entry holds. */
function resultEntry(result: ReleaseResult) {
  return { verdict: result.verdict, gaps: gapsToClose(result), counts: result.counts, findings: findingsOf(result) };
}

export function chain(entries: Array<{ id: string; data: unknown }>): RecordEntry[] {
  let prev = '';
  return entries.map((e) => {
    prev = sha256(prev + canonical({ id: e.id, data: e.data }));
    return { id: e.id, data: e.data, hash: prev };
  });
}

export function keyIdOf(publicKeyB64: string): string {
  return sha256(Buffer.from(publicKeyB64, 'base64'));
}

export function newSigningKey(): SigningKey {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
    privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64'),
  };
}

/** The part of a record the signature covers: everything except the entries themselves, which the head commits to. */
export function signedPayload(r: Omit<ReleaseRecord, 'signature' | 'entries'> | ReleaseRecord): string {
  return canonical({
    format: r.format, projectKey: r.projectKey, version: r.version, createdAt: r.createdAt, signer: r.signer,
    meaning: r.meaning, verdict: r.verdict, gaps: r.gaps, engineVersion: r.engineVersion, head: r.head, keyId: r.keyId,
  });
}

export function buildRecord(
  snap: ReleaseSnapshot, result: ReleaseResult, signer: { accountId: string; displayName: string }, createdAt: Date, key: SigningKey,
): ReleaseRecord {
  // The verdict is taken on the evidence exactly as the record holds it (links de-duplicated, runs and
  // approvals sorted), so the verifier, re-running the engine on the record, reaches the same result.
  const normal = evaluateRelease(snapshotOf(entriesOf(snap, result)), undefined, createdAt);
  result = normal;
  const entries = chain(entriesOf(snap, result));
  const unsigned = {
    format: RECORD_FORMAT, projectKey: snap.projectKey, version: snap.version, createdAt: createdAt.toISOString(), signer,
    meaning: (result.verdict === 'READY' ? 'Approved for release' : 'Evidence snapshot') as Meaning,
    verdict: result.verdict, gaps: gapsToClose(result), engineVersion: result.engineVersion,
    head: entries[entries.length - 1].hash, publicKey: key.publicKey, keyId: keyIdOf(key.publicKey),
  } as const;
  const privateKey = createPrivateKey({ key: Buffer.from(key.privateKey, 'base64'), format: 'der', type: 'pkcs8' });
  const signature = sign(null, Buffer.from(signedPayload(unsigned)), privateKey).toString('base64');
  return { ...unsigned, entries, signature };
}

const RECORD_FIELDS = ['format', 'projectKey', 'version', 'createdAt', 'signer', 'meaning', 'verdict', 'gaps', 'engineVersion', 'entries', 'head', 'publicKey', 'keyId', 'signature'];
const MEANINGS: unknown[] = ['Approved for release', 'Evidence snapshot'];
const VERDICTS: unknown[] = ['READY', 'BLOCKED', 'INCONCLUSIVE'];

export interface Verification { valid: boolean; problems: string[]; keyId: string; brokenAt?: string }

/** Checks a record on its own: chain, head, key id, signature and meaning. `pinnedKeyId` rejects any other signer's key. */
export function verifyRecord(r: ReleaseRecord, pinnedKeyId?: string): Verification {
  const problems: string[] = [];
  let brokenAt: string | undefined;
  if (r?.format !== RECORD_FORMAT) return { valid: false, problems: [`Not a ${RECORD_FORMAT} record.`], keyId: '' };
  // Nothing outside what is signed may ride along in the file: a note added beside the signature would read as part of it.
  const extra = Object.keys(r).filter((k) => !RECORD_FIELDS.includes(k));
  if (extra.length) problems.push(`The record has fields that are not signed: ${extra.join(', ')}.`);
  const raw: unknown[] = Array.isArray(r.entries) ? r.entries : [];
  const malformed = raw.findIndex((e: any) => !e || typeof e !== 'object' || Array.isArray(e) || typeof e.id !== 'string' || typeof e.hash !== 'string' || !('data' in e) || Object.keys(e).length !== 3);
  if (malformed >= 0) return { valid: false, problems: [...problems, `Entry ${malformed + 1} is not an entry (it must have exactly id, data and hash).`], keyId: '' };
  const entries = raw as RecordEntry[];
  if (entries.length === 0) problems.push('The record has no entries.');
  const count = (id: string) => entries.filter((e) => e.id === id).length;
  for (const id of ['release', 'people', 'result']) if (count(id) !== 1) problems.push(`The record must have exactly one "${id}" entry; it has ${count(id)}.`);
  if (new Set(entries.map((e) => e.id)).size !== entries.length) problems.push('The record lists the same entry twice.');
  const rel = entries.find((e) => e.id === 'release')?.data as any;
  if (rel && (rel.projectKey !== r.projectKey || rel.version !== r.version || rel.engineVersion !== r.engineVersion)) {
    problems.push('The signed project, release or engine version does not match the evidence in the record.');
  }
  if (!MEANINGS.includes(r.meaning)) problems.push(`"${String(r.meaning)}" is not a meaning Traceline signs.`);
  if (!VERDICTS.includes(r.verdict)) problems.push(`"${String(r.verdict)}" is not a verdict.`);
  // Each link is checked against the stored hash before it, so an edit breaks the chain exactly at the
  // edited entry, and a removed or inserted entry breaks it at the next one.
  const firstBad = entries.findIndex((e, i) => sha256((i ? entries[i - 1].hash : '') + canonical({ id: e.id, data: e.data })) !== e.hash);
  if (firstBad >= 0) {
    brokenAt = entries[firstBad].id;
    problems.push(`Entry ${firstBad + 1} of ${entries.length} (${brokenAt}) does not match the signed chain: it was changed, or an entry just before it was added or removed, after signing.`);
  } else if (entries.length && r.head !== entries[entries.length - 1].hash) {
    problems.push('The head of the chain does not match the last entry: entries were added or removed.');
  }
  const keyId = typeof r.publicKey === 'string' ? keyIdOf(r.publicKey) : '';
  if (keyId !== r.keyId) problems.push('The key id does not match the public key in the record.');
  if (pinnedKeyId && keyId !== pinnedKeyId.toLowerCase()) problems.push(`Signed with key ${keyId}, not the expected key ${pinnedKeyId}.`);
  let sigOk = false;
  try {
    const publicKey = createPublicKey({ key: Buffer.from(r.publicKey, 'base64'), format: 'der', type: 'spki' });
    sigOk = verify(null, Buffer.from(signedPayload(r)), publicKey, Buffer.from(r.signature, 'base64'));
  } catch { sigOk = false; }
  if (!sigOk) problems.push('The signature does not match the record: the signer, date, meaning, verdict or head was changed.');
  const result = entries.find((e) => e.id === 'result')?.data as { verdict?: string; gaps?: number } | undefined;
  if (result && (result.verdict !== r.verdict || result.gaps !== r.gaps)) problems.push('The signed verdict does not match the evidence in the record.');
  if (r.meaning === 'Approved for release' && r.verdict !== 'READY') problems.push('"Approved for release" is only possible for a READY release.');
  // The verdict is re-derived from the signed evidence, so not even the key holder can sign a blocked release as ready.
  if (result && firstBad < 0) {
    if (r.engineVersion !== ENGINE_VERSION) {
      problems.push(`Signed by engine ${r.engineVersion}; this verifier runs ${ENGINE_VERSION}, so it cannot re-derive the verdict.`);
    } else {
      let again: unknown;
      try { again = resultEntry(evaluateRelease(snapshotOf(entries), undefined, new Date(r.createdAt))); } catch { again = undefined; }
      if (canonical(again) !== canonical(result)) problems.push('The verdict in the record is not what the engine concludes from the signed evidence.');
    }
  }
  return { valid: problems.length === 0, problems, keyId, ...(brokenAt ? { brokenAt } : {}) };
}

export interface Change { id: string; change: 'added' | 'removed' | 'changed'; before?: unknown; after?: unknown }

/** What differs between the record's evidence and the evidence now, entry by entry. */
export function compareEntries(recorded: Array<{ id: string; data: unknown }>, now: Array<{ id: string; data: unknown }>): Change[] {
  const a = new Map(recorded.map((e) => [e.id, e.data]));
  const b = new Map(now.map((e) => [e.id, e.data]));
  const out: Change[] = [];
  for (const [id, data] of a) {
    if (!b.has(id)) out.push({ id, change: 'removed', before: data });
    else if (canonical(data) !== canonical(b.get(id))) out.push({ id, change: 'changed', before: data, after: b.get(id) });
  }
  for (const [id, data] of b) if (!a.has(id)) out.push({ id, change: 'added', after: data });
  return out.sort(byId);
}

const name = (people: Record<string, string>, id: string) => people[id] ?? id;

/** One plain sentence per change, for the page and the agent. */
export function describeChange(c: Change, people: Record<string, string> = {}): string {
  const [kind, key] = c.id.split('/');
  const before: any = c.before; const after: any = c.after;
  const gaps = (n: number) => `${n} gap${n === 1 ? '' : 's'}`;
  if (c.id === 'result') {
    if (before.verdict === after.verdict && before.gaps === after.gaps) return `Findings changed; the verdict is still ${after.verdict} with ${gaps(after.gaps)}.`;
    return `Verdict: ${before.verdict} with ${gaps(before.gaps)} when recorded, ${after.verdict} with ${gaps(after.gaps)} now.`;
  }
  if (c.id === 'people') return 'People or their roles changed.';
  if (c.id === 'release') return 'The release settings changed (approver role or engine version).';
  if (kind === 'removed') {
    if (c.change === 'added') return `${key}: taken out of the release since the record.`;
    if (c.change === 'removed') return `${key}: back in the release since the record.`;
    return `${key}: ${after.acceptance && !before.acceptance ? `its removal was accepted by ${name(people, after.acceptance.approverId)}` : 'removal details changed'} since the record.`;
  }
  if (c.change === 'added') {
    if (kind === 'approval') return `${key}: approved since the record by ${after.map((x: any) => name(people, x.approverId)).join(', ')}.`;
    if (kind === 'link') return `New link: ${after.from} ${after.type} ${after.to}.`;
    return `${key}: ${kind} added to the release since the record.`;
  }
  if (c.change === 'removed') {
    if (kind === 'approval') return `${key}: its approval is gone since the record.`;
    if (kind === 'link') return `Link removed: ${before.from} ${before.type} ${before.to}.`;
    return `${key}: ${kind} no longer in the release.`;
  }
  if (kind === 'requirement') {
    const parts: string[] = [];
    if (before.changedAt !== after.changedAt) parts.push(`text changed (last edit ${after.changedAt.slice(0, 10)})`);
    if (before.summary !== after.summary) parts.push('summary changed');
    if (before.safetyClass !== after.safetyClass) parts.push(`safety class ${before.safetyClass} → ${after.safetyClass}`);
    if (before.readable !== after.readable) parts.push(after.readable ? 'readable again' : 'no longer readable');
    return `${key}: ${parts.join(', ') || 'changed'} since the record.`;
  }
  if (kind === 'test') {
    const run = (x: any) => `${x.result} on ${x.version}`;
    const had = new Set(before.runs.map(canonical)); const has = new Set(after.runs.map(canonical));
    const added = after.runs.filter((x: any) => !had.has(canonical(x)));
    const removed = before.runs.filter((x: any) => !has.has(canonical(x)));
    const parts: string[] = [];
    if (added.length) parts.push(`new run${added.length > 1 ? 's' : ''} ${added.map(run).join(', ')}`);
    if (removed.length) parts.push(`run${removed.length > 1 ? 's' : ''} ${removed.map(run).join(', ')} gone`);
    if (before.readable !== after.readable) parts.push(after.readable ? 'readable again' : 'no longer readable');
    if (before.summary !== after.summary) parts.push('summary changed');
    return `${key}: ${parts.join(', ') || 'test changed'} since the record.`;
  }
  if (kind === 'approval') return `${key}: approvals changed since the record (now ${after.map((x: any) => name(people, x.approverId)).join(', ') || 'none'}).`;
  if (kind === 'anomaly') return `${key}: defect changed since the record (${after.open ? 'open' : 'closed'}, ${after.severity}).`;
  if (kind === 'hazard') return `${key}: hazard changed since the record.`;
  return `${c.id}: changed since the record.`;
}
