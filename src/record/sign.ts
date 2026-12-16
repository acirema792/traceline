// Signing a release record and comparing it with Jira as it is now. The private key lives in Forge's
// secret store, apart from ordinary app data, and never leaves the server.

import { createHash } from 'node:crypto';
import { evaluateRelease, DEFAULT_POLICY } from '../engine/evaluate';
import type { Store } from '../jira/ports';
import { buildSnapshot, fetchByKeys, loadConfig, SnapshotDeps } from '../jira/snapshot';
import { buildRecord, compareEntries, describeChange, entriesOf, keyIdOf, newSigningKey, ReleaseRecord, SigningKey, Verification, verifyRecord } from './record';
import { Refused } from '../service';

export interface RecordDeps extends SnapshotDeps { secrets: Store }

const KEY = 'signing-key-ed25519';
/** Records are evidence: none is ever deleted. Past this many for one release, signing is refused. */
export const MAX_RECORDS = 100;
const vid = (projectKey: string, version: string) => `${projectKey}-${createHash('sha256').update(version).digest('hex').slice(0, 16)}`;
export const recordKeys = {
  index: (projectKey: string, version: string) => `records-${vid(projectKey, version)}`,
  record: (projectKey: string, version: string, n: number) => `record-${vid(projectKey, version)}-${n}`,
};

export interface RecordSummary { n: number; createdAt: string; signer: string; meaning: ReleaseRecord['meaning']; verdict: ReleaseRecord['verdict']; gaps: number; head: string; keyId: string }

/** The installation's signing key, made on first use. If two first uses race, both end up signing with the one that was stored. */
export async function signingKey(secrets: Store): Promise<SigningKey> {
  const have = await secrets.get<SigningKey>(KEY);
  if (have?.privateKey && have?.publicKey) return have;
  await secrets.set(KEY, newSigningKey());
  const stored = await secrets.get<SigningKey>(KEY);
  if (!stored?.privateKey) throw new Error('The signing key could not be stored.');
  return stored;
}

/** The key id the app shows, so anyone holding a record can check it was signed by this installation. */
export async function publicKeyInfo(secrets: Store): Promise<{ keyId: string; publicKey: string }> {
  const k = await signingKey(secrets);
  return { keyId: keyIdOf(k.publicKey), publicKey: k.publicKey };
}

async function displayName(deps: RecordDeps, accountId: string, people: Array<{ accountId: string; displayName: string }>): Promise<string> {
  const known = people.find((p) => p.accountId === accountId)?.displayName;
  if (known) return known;
  const res = await deps.jira(`/rest/api/3/user?accountId=${encodeURIComponent(accountId)}`).catch(() => undefined);
  if (res?.ok) { const u = await res.json().catch(() => undefined); if (u?.displayName) return String(u.displayName); }
  return accountId;
}

/**
 * Seals the evidence behind the release as it is now. Only a named approver may sign. What the
 * signature means is decided by the verdict, not by the signer: READY is "Approved for release",
 * anything else is an "Evidence snapshot" that records why it was not ready.
 */
export async function signRelease(deps: RecordDeps, projectKey: string, version: string, accountId: string): Promise<{ record: ReleaseRecord; summary: RecordSummary }> {
  if (!/^[A-Z][A-Z0-9_]{0,19}$/.test(projectKey)) throw new Refused(`"${projectKey}" is not a Jira project key.`);
  if (!version || version.length > 255) throw new Refused('Give the release (fix version) name.');
  const config = await loadConfig(deps.store, projectKey);
  if (!accountId || !config.approverIds.includes(accountId)) throw new Refused(`Only ${config.approverRole} approvers can sign a release record.`);
  if ((await index(deps, projectKey, version)).length >= MAX_RECORDS) {
    throw new Refused(`${projectKey} ${version} already has ${MAX_RECORDS} signed records, and Traceline never deletes one. Sign the next release instead.`);
  }
  const snap = await buildSnapshot(deps, projectKey, version);
  const result = evaluateRelease(snap, DEFAULT_POLICY, deps.now());
  const signer = { accountId, displayName: await displayName(deps, accountId, snap.people) };
  const record = buildRecord(snap, result, signer, deps.now(), await signingKey(deps.secrets));

  const prior = await index(deps, projectKey, version);
  const n = (prior[0]?.n ?? 0) + 1;
  const summary: RecordSummary = { n, createdAt: record.createdAt, signer: signer.displayName, meaning: record.meaning, verdict: record.verdict, gaps: record.gaps, head: record.head, keyId: record.keyId };
  await deps.store.set(recordKeys.record(projectKey, version, n), record);
  await deps.store.set(recordKeys.index(projectKey, version), [summary, ...prior]);
  return { record, summary };
}

/** The index as stored, for the server's own use; what people see goes through a visibility check. */
async function index(deps: Pick<RecordDeps, 'store'>, projectKey: string, version: string): Promise<RecordSummary[]> {
  return (await deps.store.get<RecordSummary[]>(recordKeys.index(projectKey, version))) ?? [];
}

/**
 * A record holds summaries, people and defect rationales. Show it only to someone who can read the
 * project and, as of now, every issue it names; otherwise refuse without naming any of them.
 */
async function assertCanSee(deps: RecordDeps, record: ReleaseRecord): Promise<void> {
  const res = await deps.jira(`/rest/api/3/project/${encodeURIComponent(record.projectKey)}/versions`).catch(() => undefined);
  if (!res?.ok) throw new Refused(`You cannot read project ${record.projectKey}, so its signed records are not shown to you.`);
  // A removed requirement that nobody can read any more holds no summary, so only readable ones are asked about.
  const keys = [...new Set(record.entries.filter((e) => /^(requirement|test|hazard|anomaly)\//.test(e.id) || (e.id.startsWith('removed/') && (e.data as any)?.readable))
    .map((e) => e.id.split('/')[1]))]
    .filter((k) => /^[A-Z][A-Z0-9_]*-\d+$/.test(k));
  const hidden = (await hiddenFromViewer(deps, keys)).length;
  if (hidden) throw new Refused('This record covers issues you cannot see in Jira, so it is not shown to you. Ask someone who can see the whole release.');
}

/**
 * Issue keys the person cannot read now. A key search naming an issue the person can't see is an error
 * in Jira (and its message quotes the key), so when the quick search fails each key is asked about on
 * its own. An issue nobody can read (deleted, or behind a security level that excludes the app too)
 * counts as well: the record still holds its summary, so it is refused rather than shown.
 */
async function hiddenFromViewer(deps: RecordDeps, keys: string[]): Promise<string[]> {
  if (keys.length === 0) return [];
  const quick = await fetchByKeys(deps.jira, keys).catch(() => undefined);
  if (quick && keys.every((k) => quick.has(k))) return [];
  const out: string[] = [];
  for (let i = 0; i < keys.length; i += 8) {
    const batch = keys.slice(i, i + 8);
    const seen = await Promise.all(batch.map(async (k) => {
      const path = `/rest/api/3/issue/${encodeURIComponent(k)}?fields=summary`;
      return !!(await deps.jira(path).catch(() => undefined))?.ok;
    }));
    batch.forEach((k, j) => { if (!seen[j]) out.push(k); });
  }
  return out;
}

/** The signed records of a release that the person may see, each checked on its own. */
export async function listRecords(deps: RecordDeps, projectKey: string, version: string): Promise<RecordSummary[]> {
  const out: RecordSummary[] = [];
  for (const s of await index(deps, projectKey, version)) {
    const r = await deps.store.get<ReleaseRecord>(recordKeys.record(projectKey, version, s.n));
    if (r && await assertCanSee(deps, r).then(() => true, (e) => { if (e instanceof Refused) return false; throw e; })) out.push(s);
  }
  return out;
}

async function stored(deps: Pick<RecordDeps, 'store'>, projectKey: string, version: string, n?: number): Promise<ReleaseRecord> {
  const list = await index(deps, projectKey, version);
  const pick = n === undefined ? list[0] : list.find((s) => s.n === n);
  if (!pick) throw new Refused(`No signed record for ${projectKey} ${version} yet.`);
  const r = await deps.store.get<ReleaseRecord>(recordKeys.record(projectKey, version, pick.n));
  if (!r) throw new Refused(`Record ${pick.n} of ${projectKey} ${version} is no longer stored.`);
  return r;
}

/** One record, for someone who can see everything in it. */
export async function getRecord(deps: RecordDeps, projectKey: string, version: string, n?: number): Promise<ReleaseRecord> {
  const r = await stored(deps, projectKey, version, n);
  await assertCanSee(deps, r);
  return r;
}

/** Whether any record exists, without showing it: the agent asks this before comparing. */
export async function hasRecords(deps: Pick<RecordDeps, 'store'>, projectKey: string, version: string): Promise<boolean> {
  return (await index(deps, projectKey, version)).length > 0;
}

export interface Comparison {
  record: RecordSummary;
  verification: Verification;
  /** True when the evidence in Jira now is the evidence that was signed. */
  unchanged: boolean;
  changes: string[];
  now: { verdict: ReleaseRecord['verdict']; gaps: number };
}

/**
 * Checks the latest (or given) record, then compares its evidence with Jira as it is now. Only for
 * someone who can see every issue in the record, so a difference is a change in Jira, not in who looks.
 */
export async function compareWithNow(deps: RecordDeps, projectKey: string, version: string, n?: number): Promise<Comparison> {
  const pick = (await index(deps, projectKey, version)).find((s) => s.n === n) ?? (await index(deps, projectKey, version))[0];
  const record = await getRecord(deps, projectKey, version, n);
  const { keyId } = await publicKeyInfo(deps.secrets);
  const verification = verifyRecord(record, keyId);
  const snap = await buildSnapshot(deps, projectKey, version);
  const result = evaluateRelease(snap, DEFAULT_POLICY, deps.now());
  const nowEntries = entriesOf(snap, result);
  const people = Object.fromEntries(snap.people.map((p) => [p.accountId, p.displayName]));
  const changes = compareEntries(record.entries, nowEntries);
  const resultNow = nowEntries.find((e) => e.id === 'result')!.data as { verdict: ReleaseRecord['verdict']; gaps: number };
  return {
    // Shown from the signed record itself, not from the unsigned index.
    record: { n: pick.n, createdAt: record.createdAt, signer: record.signer.displayName, meaning: record.meaning, verdict: record.verdict, gaps: record.gaps, head: record.head, keyId: record.keyId },
    verification,
    unchanged: changes.length === 0,
    // The verdict line first, then what caused it.
    changes: [...changes.filter((c) => c.id === 'result'), ...changes.filter((c) => c.id !== 'result')].map((c) => describeChange(c, people)),
    now: { verdict: resultNow.verdict, gaps: resultNow.gaps },
  };
}

/** One paragraph for the agent and the validator. */
export function comparisonText(c: Comparison, projectKey: string, version: string): string {
  const head = `Signed record ${c.record.n} of ${projectKey} ${version} (${c.record.meaning}, ${c.record.verdict}, signed by ${c.record.signer} on ${c.record.createdAt.slice(0, 10)}, key ${c.record.keyId}).`;
  const valid = c.verification.valid ? 'The record verifies.' : `The record does NOT verify: ${c.verification.problems.join(' ')}`;
  if (c.unchanged) return `${head} ${valid} Jira still holds exactly the evidence that was signed.`;
  return `${head} ${valid} Jira has changed since it was signed (${c.changes.length} change${c.changes.length > 1 ? 's' : ''}): ${c.changes.slice(0, 8).join(' ')}${c.changes.length > 8 ? ` …and ${c.changes.length - 8} more.` : ''}`;
}
