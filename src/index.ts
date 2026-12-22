import Resolver from '@forge/resolver';
import { recordResultComment } from './ci';
import { jiraAsApp, jiraAsUser, kvsSecrets, kvsStore } from './forge/adapters';
import { compareWithNow, comparisonText, getRecord, hasRecords, listRecords, publicKeyInfo, signRelease } from './record/sign';
import { newSeedState, SEED_STEPS, SeedState, seedStep } from './jira/seed';
import {
  acceptRemoval, approve, assertCanCreateSample, lastSample, checkRelease, requirementEdited, validateIssueRelease, getSettings, issueState, recordRun, Refused, reportText, requirementReport, createFixTask, saveSettings, setRationale, setRole,
} from './service';

const now = () => new Date();
const userDeps = () => ({ jira: jiraAsUser, store: kvsStore, now, userJira: jiraAsUser, appJira: jiraAsApp });
const appDeps = () => ({ jira: jiraAsApp, store: kvsStore, now });
const recordDeps = () => ({ jira: jiraAsUser, appJira: jiraAsApp, store: kvsStore, secrets: kvsSecrets, now });
const SEED_STATUS = 'seed-status';

/** Turns refusals into a message for the person; other errors are logged and summarised. */
async function guarded<T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string; refused: boolean }> {
  try {
    return { ok: true, data: await fn() };
  } catch (e: any) {
    if (e instanceof Refused) return { ok: false, error: e.message, refused: true };
    console.error('Traceline error', e?.stack ?? e);
    return { ok: false, error: String(e?.message ?? e).slice(0, 400), refused: false };
  }
}

// ---------- UI resolvers ----------
const resolver = new Resolver();

resolver.define('versions', ({ payload }) => guarded(async () => {
  const res = await jiraAsUser(`/rest/api/3/project/${encodeURIComponent(payload.projectKey)}/versions`);
  if (!res.ok) throw new Refused(`Cannot read versions of ${payload.projectKey} (${res.status}).`);
  const versions = (await res.json()) as any[];
  return versions.filter((v) => !v.archived).map((v) => ({ name: v.name, released: !!v.released, releaseDate: v.releaseDate ?? null })).reverse();
}));

resolver.define('check', ({ payload }) => guarded(() => checkRelease(userDeps(), payload.projectKey, payload.version)));

resolver.define('issueState', ({ payload, context }) => guarded(() => issueState(userDeps(), payload.issueKey, context.accountId)));

resolver.define('setRole', ({ payload, context }) => guarded(() => setRole(userDeps(), payload.issueKey, payload.role, context.accountId)));

resolver.define('approve', ({ payload, context }) => guarded(() => approve(userDeps(), payload.issueKey, context.accountId)));

resolver.define('recordRun', ({ payload, context }) =>
  guarded(() => recordRun(userDeps(), payload.issueKey, payload.version, payload.result, context.accountId, 'manual')));

resolver.define('setRationale', ({ payload, context }) =>
  guarded(() => setRationale(userDeps(), payload.issueKey, payload.text, context.accountId)));

resolver.define('acceptRemoval', ({ payload, context }) =>
  guarded(() => acceptRemoval(userDeps(), String(payload.projectKey ?? ''), String(payload.version ?? ''), String(payload.issueKey ?? ''), String(payload.reason ?? ''), context.accountId)));

resolver.define('getSettings', ({ payload }) => guarded(() => getSettings(userDeps(), String(payload.projectKey ?? ''))));

resolver.define('saveSettings', ({ payload }) =>
  guarded(() => saveSettings(userDeps(), String(payload.projectKey ?? ''), { approverRole: payload.approverRole, approverIds: payload.approverIds, testerIds: payload.testerIds })));

// ---------- Signed release records ----------
const str = (v: unknown) => String(v ?? '');
resolver.define('records', ({ payload }) => guarded(async () => ({
  records: await listRecords(recordDeps(), str(payload.projectKey), str(payload.version)),
  key: await publicKeyInfo(kvsSecrets),
})));
resolver.define('signRecord', ({ payload, context }) =>
  guarded(async () => (await signRelease(recordDeps(), str(payload.projectKey), str(payload.version), context.accountId)).summary));
resolver.define('getRecord', ({ payload }) =>
  guarded(() => getRecord(recordDeps(), str(payload.projectKey), str(payload.version), payload.n === undefined ? undefined : Number(payload.n))));
resolver.define('compareRecord', ({ payload }) =>
  guarded(() => compareWithNow(recordDeps(), str(payload.projectKey), str(payload.version), payload.n === undefined ? undefined : Number(payload.n))));

// The Apps page (no project around it) links to the sample once it exists.
resolver.define('home', () => guarded(async () => ({ sampleKey: await lastSample({ jira: jiraAsUser, store: kvsStore }, SEED_STATUS) })));

// The sample project is built in short steps that the page calls one after another,
// so no single invocation comes near Forge's time limit.
resolver.define('seedStart', ({ context }) => guarded(async () => {
  await assertCanCreateSample(jiraAsUser);
  const prev: any = await kvsStore.get(SEED_STATUS);
  // After a failure, or a page closed mid-way, carry on from the last step instead of building a
  // second half-finished project.
  const resume = (prev?.state === 'failed' || prev?.state === 'running') && prev.seed?.accountId === context.accountId;
  const st: SeedState = resume ? prev.seed : newSeedState(context.accountId);
  if (resume) {
    await kvsStore.set(SEED_STATUS, { state: 'running', startedAt: new Date().toISOString(), seed: st });
    return { state: 'running', step: st.step, of: SEED_STEPS, log: st.log };
  }
  await kvsStore.set(SEED_STATUS, { state: 'running', startedAt: new Date().toISOString(), seed: st });
  return { state: 'running', step: 0, of: SEED_STEPS, log: [] };
}));

resolver.define('seedStep', ({ context }) => guarded(async () => {
  await assertCanCreateSample(jiraAsUser);
  const status: any = await kvsStore.get(SEED_STATUS);
  if (!status || status.state !== 'running') return status ?? { state: 'idle' };
  const st: SeedState = status.seed;
  if (st.accountId !== context.accountId) throw new Refused('Someone else is creating the sample project right now. Try again in a minute.');
  try {
    const next = await seedStep(jiraAsApp, kvsStore, st);
    const done = next.step >= SEED_STEPS;
    const out = done
      ? { state: 'done', projectKey: next.projectKey, version: '2.4.0', log: next.log, step: next.step, of: SEED_STEPS }
      : { state: 'running', step: next.step, of: SEED_STEPS, log: next.log };
    await kvsStore.set(SEED_STATUS, done ? out : { ...status, seed: next });
    return out;
  } catch (e: any) {
    console.error('Seeding failed', e?.stack ?? e);
    const failed = { state: 'failed', error: String(e?.message ?? e).slice(0, 500), log: st.log, step: st.step, of: SEED_STEPS, seed: st };
    await kvsStore.set(SEED_STATUS, failed);
    return failed;
  }
}));

export const handler = resolver.getDefinitions();

// ---------- Rovo actions and MCP tools ----------
const actionError = (e: any) =>
  e instanceof Refused ? `Traceline could not do that: ${e.message}` : `Traceline hit an error: ${String(e?.message ?? e).slice(0, 300)}`;

export async function checkReleaseAction(payload: any): Promise<string> {
  try {
    const projectKey = String(payload.projectKey ?? payload.context?.jira?.projectKey ?? '').trim().toUpperCase();
    const out = await checkRelease(userDeps(), projectKey, String(payload.version ?? '').trim());
    // If someone signed a record for this release, say whether Jira still matches it.
    // A failure here must never hide the verdict above it.
    const version = String(payload.version ?? '').trim();
    let drift = '';
    try {
      if (await hasRecords(recordDeps(), projectKey, version)) {
        drift = `\n\nSigned release record: ${comparisonText(await compareWithNow(recordDeps(), projectKey, version), projectKey, version)}`;
      }
    } catch (e: any) {
      // A refusal means this person may not see the record: say nothing, not even that one exists.
      if (!(e instanceof Refused)) drift = `\n\nSigned release record: could not be checked (${String(e?.message ?? e).slice(0, 200)}).`;
    }
    return reportText(out) + drift;
  } catch (e) { return actionError(e); }
}

/** The agent's only write. Not offered as an MCP tool. */
export async function createFixTaskAction(payload: any): Promise<string> {
  try {
    const projectKey = String(payload.projectKey ?? payload.context?.jira?.projectKey ?? '').trim().toUpperCase();
    return await createFixTask(userDeps(), projectKey, String(payload.version ?? '').trim(), String(payload.issueKey ?? '').trim().toUpperCase());
  } catch (e) { return actionError(e); }
}

export async function traceRequirementAction(payload: any): Promise<string> {
  try {
    const key = String(payload.issueKey ?? payload.context?.jira?.issueKey ?? '').trim().toUpperCase();
    const st = await issueState(userDeps(), key, '');
    if (st.role?.role !== 'requirement') return `${key} is not marked as a requirement in Traceline.`;
    if (st.versions.length === 0) return `${key} has no fix version, so there is no release to trace it in.`;
    const out = await checkRelease(userDeps(), st.projectKey, st.versions[0]);
    return requirementReport(out, key);
  } catch (e) { return actionError(e); }
}

// ---------- Results from CI: a named tester's "Traceline result:" comment records a run ----------
export async function onComment(event: any): Promise<void> {
  const out = await recordResultComment(appDeps(), event);
  if (!out.recorded && out.reason !== 'no result line' && out.reason !== 'not a comment event') {
    console.log('Traceline result comment not recorded:', out.reason);
  }
}

// ---------- Requirement edits make earlier passes and approvals stale ----------
export async function onIssueUpdated(event: any): Promise<void> {
  await requirementEdited(appDeps(), event);
}

// ---------- Workflow validator: block a transition while the release has gaps ----------
export async function validateRelease(args: any): Promise<{ result: boolean; errorMessage?: string }> {
  return validateIssueRelease(appDeps(), String(args?.issue?.key ?? ''));
}
