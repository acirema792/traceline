import Resolver from '@forge/resolver';
import { jiraAsApp, jiraAsUser, kvsStore } from './forge/adapters';
import { newSeedState, SEED_STEPS, SeedState, seedStep } from './jira/seed';
import { observeRequirement, roleFor, searchAll } from './jira/snapshot';
import {
  approve, assertCanCreateSample, checkRelease, getSettings, issueState, recordRun, Refused, reportText, saveSettings, setRationale, setRole,
} from './service';

const now = () => new Date();
const userDeps = () => ({ jira: jiraAsUser, store: kvsStore, now, userJira: jiraAsUser });
const appDeps = () => ({ jira: jiraAsApp, store: kvsStore, now });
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

resolver.define('getSettings', ({ payload }) => guarded(() => getSettings(userDeps(), String(payload.projectKey ?? ''))));

resolver.define('saveSettings', ({ payload }) =>
  guarded(() => saveSettings(userDeps(), String(payload.projectKey ?? ''), { approverRole: payload.approverRole, approverIds: payload.approverIds })));

// The sample project is built in short steps that the page calls one after another,
// so no single invocation comes near Forge's time limit.
resolver.define('seedStart', ({ context }) => guarded(async () => {
  await assertCanCreateSample(jiraAsUser);
  const prev: any = await kvsStore.get(SEED_STATUS);
  // After a failure, carry on from the failed step instead of building a second half-finished project.
  const resume = prev?.state === 'failed' && prev.seed?.accountId === context.accountId;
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
    return reportText(out);
  } catch (e) { return actionError(e); }
}

export async function traceRequirementAction(payload: any): Promise<string> {
  try {
    const key = String(payload.issueKey ?? payload.context?.jira?.issueKey ?? '').trim().toUpperCase();
    const st = await issueState(userDeps(), key, '');
    if (st.role?.role !== 'requirement') return `${key} is not marked as a requirement in Traceline.`;
    if (st.versions.length === 0) return `${key} has no fix version, so there is no release to trace it in.`;
    const out = await checkRelease(userDeps(), st.projectKey, st.versions[0]);
    const q = out.result.requirements.find((x) => x.key === key);
    if (!q) return `${key} was not found in release ${st.versions[0]}.`;
    const hazards = out.result.releaseFindings.filter((f) => f.evidence.includes(key));
    return [
      `${key} in ${st.projectKey} ${st.versions[0]}: ${q.verdict} (class ${q.safetyClass}). ${q.summary}`,
      `Verifying tests: ${q.tests.join(', ') || 'none'}. Risk controls for hazards: ${q.hazards.join(', ') || 'none'}. Approved by: ${q.approvedBy ?? 'nobody'}.`,
      ...q.findings.map((f) => `- ${f.kind} ${f.rule}: ${f.message} (evidence: ${f.evidence.join(', ')})`),
      ...hazards.map((f) => `- ${f.kind} ${f.rule}: ${f.message} (evidence: ${f.evidence.join(', ')})`),
      'The verdict comes from fixed rules, not from a language model.',
    ].join('\n');
  } catch (e) { return actionError(e); }
}

// ---------- Requirement edits make earlier passes and approvals stale ----------
export async function onIssueUpdated(event: any): Promise<void> {
  const fields = (event?.changelog?.items ?? []).map((i: any) => i.field);
  if (!fields.some((f: string) => f === 'summary' || f === 'description')) return;
  const [issue] = await searchAll(jiraAsApp, `key = "${event.issue.key}"`);
  if (issue && (await roleFor(kvsStore, issue))?.role === 'requirement') await observeRequirement(kvsStore, issue, now());
}

// ---------- Workflow validator: block a transition while the release has gaps ----------
export async function validateRelease(args: any): Promise<{ result: boolean; errorMessage?: string }> {
  try {
    const [issue] = await searchAll(jiraAsApp, `key = "${args.issue.key}"`);
    const projectKey = issue?.key.split('-')[0];
    const versions: string[] = (issue?.fields.fixVersions ?? []).map((v: any) => v.name);
    if (!issue || versions.length === 0) {
      return { result: false, errorMessage: 'Traceline: set the Fix version to the release being approved, then try again.' };
    }
    for (const v of versions) {
      const { result } = await checkRelease(appDeps(), projectKey, v);
      if (result.verdict !== 'READY') {
        const first = [...result.requirements.flatMap((q) => q.findings), ...result.releaseFindings].slice(0, 3).map((f) => f.message).join(' ');
        return {
          result: false,
          errorMessage: `Traceline: ${projectKey} ${v} is ${result.verdict} (${result.counts.gap} requirements with gaps, ${result.counts.inconclusive} inconclusive). ${first} Open Traceline in the project for the full list.`.slice(0, 1000),
        };
      }
    }
    return { result: true };
  } catch (e: any) {
    console.error('Validator error', e?.stack ?? e);
    return { result: false, errorMessage: 'Traceline could not check the release, so the transition is blocked. Try again, or ask an admin.' };
  }
}
