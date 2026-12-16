import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, Code, CodeBlock, DynamicTable, EmptyState, Heading, Inline, Label, Link, Lozenge, ProgressBar, SectionMessage, Select, Spinner,
  Stack, Strong, Tab, TabList, TabPanel, Tabs, Text, Textfield, useProductContext, UserPicker, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { Finding, ReleaseResult, RequirementResult } from '../engine/types';
import { RULE_FIX, RULE_LABEL, VERDICT_APPEARANCE } from './labels';
import { gapsToClose } from '../engine/evaluate';

type Res<T> = { ok: true; data: T } | { ok: false; error: string; refused: boolean };
interface CheckOutput { result: ReleaseResult; people: Record<string, string>; approverRole: string; baselines: { allDone: boolean; everyRequirementHasATest: boolean } }
interface Version { name: string; released: boolean }

const call = <T,>(name: string, payload: object = {}) => invoke(name, payload as any) as Promise<Res<T>>;
/** A hidden issue's placeholder, "(hidden 1)", has no page to link to. */
const issueLink = (key: string) => key.startsWith('(hidden ')
  ? <Text>{key}</Text>
  : <Link href={`/browse/${key}`} openNewTab={false}>{key}</Link>;

const classOrder = { C: 0, B: 1, A: 2 } as const;
/** Fix order: hazards first, then class C, B, A. */
function priority(f: Finding, reqs: Map<string, RequirementResult>): number {
  if (f.rule === 'NO_RISK_CONTROL_LINK' || f.rule === 'HAZARD_CONTROL_UNVERIFIED') return 0;
  const r = reqs.get(f.subject);
  return 1 + (r ? classOrder[r.safetyClass] : 3);
}

function VerdictBanner({ out }: { out: CheckOutput }) {
  const r = out.result;
  const gaps = gapsToClose(r);
  const shortcut = out.baselines.allDone || out.baselines.everyRequirementHasATest;
  if (r.verdict === 'READY') {
    return (
      <SectionMessage appearance="success" title={`${r.version} is ready to release`}>
        <Text>All {r.counts.total} requirements are traced to a passing test on {r.version}, their hazards are controlled, and each has a valid approval.</Text>
      </SectionMessage>
    );
  }
  if (r.verdict === 'INCONCLUSIVE') {
    return (
      <SectionMessage appearance="warning" title={`${r.version} cannot be confirmed`}>
        <Text>{r.counts.total === 0 ? 'No requirements are marked in this release yet.' : 'Traceline could not see everything it needs. That is not the same as ready.'}</Text>
      </SectionMessage>
    );
  }
  return (
    <SectionMessage appearance="error" title={`${r.version} is blocked: ${gaps} gap${gaps === 1 ? '' : 's'} to close`}>
      <Text>
        {r.counts.gap} of {r.counts.total} requirements have gaps
        {r.releaseFindings.some((f) => f.kind === 'GAP') ? ', and some hazards are not controlled by a verified requirement' : ''}.
      </Text>
      {shortcut ? (
        <Text>
          <Strong>Why a status check misses this:</Strong>{' '}
          {out.baselines.allDone ? 'every requirement and test in this release is Done' : ''}
          {out.baselines.allDone && out.baselines.everyRequirementHasATest ? ' and ' : ''}
          {out.baselines.everyRequirementHasATest ? 'every requirement has a test linked' : ''}.
        </Text>
      ) : null}
    </SectionMessage>
  );
}

function RequirementTable({ out }: { out: CheckOutput }) {
  const rows = out.result.requirements.map((q) => ({
    key: q.key,
    cells: [
      { key: 'req', content: <Stack space="space.025">{issueLink(q.key)}<Text size="small">{q.summary}</Text></Stack> },
      { key: 'class', content: <Lozenge appearance={q.safetyClass === 'C' ? 'removed' : q.safetyClass === 'B' ? 'moved' : 'default'}>Class {q.safetyClass}</Lozenge> },
      { key: 'tests', content: <Inline space="space.050">{q.tests.length ? q.tests.map((k) => <Box key={k}>{issueLink(k)}</Box>) : <Text>none</Text>}</Inline> },
      { key: 'hazards', content: <Inline space="space.050">{q.hazards.length ? q.hazards.map((k) => <Box key={k}>{issueLink(k)}</Box>) : <Text>–</Text>}</Inline> },
      { key: 'approval', content: <Text>{q.approvedBy ?? 'not approved'}</Text> },
      { key: 'verdict', content: <Lozenge appearance={VERDICT_APPEARANCE[q.verdict]} isBold>{q.verdict}</Lozenge> },
      { key: 'gaps', content: <Stack space="space.025">{q.findings.map((f, i) => <Text key={i} size="small">{RULE_LABEL[f.rule]}</Text>)}</Stack> },
    ],
  }));
  return (
    <DynamicTable
      head={{ cells: [
        { key: 'req', content: 'Requirement' }, { key: 'class', content: 'Safety' }, { key: 'tests', content: 'Verified by' },
        { key: 'hazards', content: 'Controls hazard' }, { key: 'approval', content: 'Approved by' },
        { key: 'verdict', content: 'Trace' }, { key: 'gaps', content: 'Gaps' },
      ] }}
      rows={rows}
    />
  );
}

/** An approver accepts that a requirement left the release, with a reason; the server checks who may. */
function AcceptRemoval({ out, issueKey, onDone }: { out: CheckOutput; issueKey: string; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const accept = async () => {
    setBusy(true); setErr(null);
    const r = await call<{ acceptedAt: string }>('acceptRemoval', { projectKey: out.result.projectKey, version: out.result.version, issueKey, reason });
    setBusy(false);
    if (r.ok) onDone(); else setErr(r.error);
  };
  return (
    <Stack space="space.050">
      <Inline space="space.100" alignBlock="center">
        <Box xcss={xcss({ width: '420px' })}>
          <Textfield placeholder={`Why can ${out.result.version} ship without ${issueKey}? (${out.approverRole} approvers)`} onChange={(e: any) => setReason(e.target.value)} />
        </Box>
        <Button onClick={accept} isDisabled={busy || reason.trim().length < 20}>Accept removal</Button>
      </Inline>
      {err ? <Text size="small" color="color.text.danger">{err}</Text> : null}
    </Stack>
  );
}

function GapList({ out, onChange }: { out: CheckOutput; onChange: () => void }) {
  const reqs = new Map(out.result.requirements.map((q) => [q.key, q]));
  const all = [...out.result.releaseFindings, ...out.result.requirements.flatMap((q) => q.findings)]
    .sort((a, b) => priority(a, reqs) - priority(b, reqs));
  if (all.length === 0) return <Text>No gaps.</Text>;
  return (
    <Stack space="space.150">
      {all.map((f, i) => (
        <Box key={i} xcss={xcss({ borderLeftWidth: 'border.width.outline', borderLeftStyle: 'solid', borderLeftColor: f.kind === 'GAP' ? 'color.border.danger' : 'color.border.warning', paddingLeft: 'space.150' })}>
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Lozenge appearance={f.kind === 'GAP' ? 'removed' : 'moved'}>{RULE_LABEL[f.rule]}</Lozenge>
              {issueLink(f.subject)}
            </Inline>
            <Text>{f.message}</Text>
            <Text size="small" color="color.text.subtlest">Next step: {RULE_FIX[f.rule]}</Text>
            {f.rule === 'SCOPE_REMOVED' && f.kind === 'GAP' && /^[A-Z][A-Z0-9_]*-\d+$/.test(f.subject)
              ? <AcceptRemoval out={out} issueKey={f.subject} onDone={onChange} /> : null}
          </Stack>
        </Box>
      ))}
    </Stack>
  );
}

function HowItDecides({ approverRole }: { approverRole: string }) {
  return (
    <Stack space="space.100">
      <Text>Traceline's verdict comes from fixed rules in code. The same release data always gives the same verdict, and no language model is involved. The Traceline agent in Rovo only explains the result.</Text>
      <Text>A requirement is <Strong>traced</Strong> when:</Text>
      <Text>1. at least one test is linked to it with "verifies", and every such test's latest run on this release passed, after the requirement last changed;</Text>
      <Text>2. it was approved after its last change by someone in {approverRole}, and, for safety class B or C, not by its author;</Text>
      <Text>3. no open Major or Critical defect affects it without a recorded residual-risk rationale.</Text>
      <Text>Every hazard linked to the release needs at least one control requirement ("mitigates"), and each control must be traced.</Text>
      <Text>A requirement taken out of the release after Traceline saw it there (or deleted) is a gap until a {approverRole} approver accepts the removal with a reason.</Text>
      <Text>If Traceline cannot read something it needs, the answer is <Strong>inconclusive</Strong>, never ready.</Text>
    </Stack>
  );
}

/** Link to Traceline's own page in another project, built from this page's extension id. */
type RecordSummary = { n: number; createdAt: string; signer: string; meaning: string; verdict: string; gaps: number; head: string; keyId: string };
type Comparison = { record: RecordSummary; verification: { valid: boolean; problems: string[] }; unchanged: boolean; changes: string[]; now: { verdict: string; gaps: number } };

/** Seal the evidence with the installation's key; later, see whether Jira still matches what was signed. */
function RecordPanel({ projectKey, version, out }: { projectKey: string; version: string; out: CheckOutput }) {
  const [list, setList] = useState<{ records: RecordSummary[]; key: { keyId: string } } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [cmp, setCmp] = useState<Comparison | null>(null);
  const [json, setJson] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = () => call<any>('records', { projectKey, version }).then((r) => (r.ok ? setList(r.data) : setMsg({ ok: false, text: r.error })));
  useEffect(() => { setCmp(null); setJson(null); setMsg(null); load(); }, [projectKey, version]);
  const ready = out.result.verdict === 'READY';
  const sign = async () => {
    setBusy(true); setMsg(null); setCmp(null); setJson(null);
    const r = await call<RecordSummary>('signRecord', { projectKey, version });
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, text: `Record ${r.data.n} signed: ${r.data.meaning}, ${r.data.verdict}${r.data.gaps ? ` with ${r.data.gaps} gaps` : ''}.` }); load(); } else setMsg({ ok: false, text: r.error });
  };
  const compare = async () => {
    setBusy(true); setMsg(null); setJson(null);
    const r = await call<Comparison>('compareRecord', { projectKey, version });
    setBusy(false);
    if (r.ok) setCmp(r.data); else setMsg({ ok: false, text: r.error });
  };
  const show = async () => {
    const r = await call<any>('getRecord', { projectKey, version });
    if (r.ok) setJson(JSON.stringify(r.data, null, 2)); else setMsg({ ok: false, text: r.error });
  };
  if (!list) return msg ? <SectionMessage appearance="error"><Text>{msg.text}</Text></SectionMessage> : <Spinner label="Loading records" />;
  const latest = list.records[0];
  return (
    <Stack space="space.200">
      <Text>
        Seal the evidence behind {version} (every requirement, test run, approval, link and the verdict) in a hash chain signed with this
        installation&apos;s key. Anyone can check the record later without Jira, and Traceline shows what changed in Jira since it was signed.
      </Text>
      <Text>This installation signs with key <Code>{list.key.keyId}</Code>. Only {out.approverRole} approvers can sign. What the signature means comes from the verdict, not from the signer.</Text>
      <Text size="small" color="color.text.subtle">Check a record against this key id: anyone can make a record that is consistent with itself using their own key.</Text>
      <Inline space="space.100" alignBlock="center">
        <Button appearance="primary" onClick={sign} isDisabled={busy}>{ready ? 'Sign: approved for release' : 'Sign an evidence snapshot'}</Button>
        {latest ? <Button onClick={compare} isDisabled={busy}>Compare record {latest.n} with Jira now</Button> : null}
        {latest ? <Button appearance="subtle" onClick={show} isDisabled={busy}>Show record {latest.n}</Button> : null}
      </Inline>
      {!ready ? <Text size="small" color="color.text.subtle">{version} is {out.result.verdict}, so it cannot be approved for release. A snapshot records why, as of now.</Text> : null}
      {busy ? <Spinner label="Working" /> : null}
      {msg ? <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null}
      {cmp ? (
        <SectionMessage
          appearance={!cmp.verification.valid ? 'error' : cmp.unchanged ? 'success' : 'warning'}
          title={!cmp.verification.valid ? `Record ${cmp.record.n} does not verify` : cmp.unchanged ? `Jira still matches record ${cmp.record.n}` : `Jira has changed since record ${cmp.record.n} was signed`}
        >
          <Stack space="space.050">
            {cmp.verification.problems.map((p) => <Text key={p}>{p}</Text>)}
            {cmp.unchanged && cmp.verification.valid ? <Text>Every requirement, run, approval and link is exactly as signed by {cmp.record.signer} on {cmp.record.createdAt.slice(0, 10)}.</Text> : null}
            {cmp.changes.map((c) => <Text key={c}>{c}</Text>)}
          </Stack>
        </SectionMessage>
      ) : null}
      {list.records.length ? (
        <DynamicTable
          head={{ cells: [{ key: 'n', content: '#' }, { key: 'at', content: 'Signed (UTC)' }, { key: 'by', content: 'By' }, { key: 'm', content: 'Meaning' }, { key: 'v', content: 'Verdict' }, { key: 'h', content: 'Chain head' }] }}
          rows={list.records.map((r) => ({
            key: String(r.n),
            cells: [
              { key: 'n', content: String(r.n) },
              { key: 'at', content: r.createdAt.replace('T', ' ').slice(0, 16) },
              { key: 'by', content: r.signer },
              { key: 'm', content: r.meaning },
              { key: 'v', content: `${r.verdict}${r.gaps ? `, ${r.gaps} gaps` : ''}` },
              { key: 'h', content: <Code>{r.head.slice(0, 16)}</Code> },
            ],
          }))}
        />
      ) : <Text color="color.text.subtle">No record signed for {version} yet.</Text>}
      {json ? (
        <Stack space="space.100">
          <Text size="small">Save this as record.json and check it anywhere: <Code>npx tsx eval/verify-record.ts record.json --key {list.key.keyId}</Code></Text>
          <CodeBlock language="json" text={json} />
        </Stack>
      ) : null}
    </Stack>
  );
}

function tracelineUrl(ctx: any, projectKey: string): string {
  const m = String(ctx?.localId ?? '').match(/extension\/([0-9a-f-]{36})\/([0-9a-f-]{36})\//);
  return m ? `/jira/software/projects/${projectKey}/apps/${m[1]}/${m[2]}` : `/browse/${projectKey}`;
}

function SampleSetup({ onDone }: { onDone: () => void }) {
  const ctx = useProductContext();
  const [status, setStatus] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const start = async () => {
    setError(null);
    let r = await call<any>('seedStart');
    if (!r.ok) { setError(r.error); return; }
    setStatus(r.data);
    // One short step per call, so no single invocation comes near Forge's time limit.
    while (r.ok && r.data.state === 'running') {
      r = await call<any>('seedStep');
      if (r.ok) setStatus(r.data); else setError(r.error);
    }
  };
  if (status?.state === 'running') {
    return (
      <Stack space="space.100">
        <Text>Creating the GlucoDose sample project, step {status.step + 1} of {status.of}. This takes about a minute.</Text>
        <ProgressBar value={status.step / status.of} ariaLabel="Sample project progress" />
        {status.log.map((l: string, i: number) => <Text key={i} size="small">✓ {l}</Text>)}
      </Stack>
    );
  }
  if (status?.state === 'done') {
    return (
      <SectionMessage appearance="success" title={`Sample project ${status.projectKey} is ready`}>
        <Text>Release {status.version} of GlucoDose: 12 requirements, 12 tests, 6 hazards and 4 defects. Every requirement and test is Done.</Text>
        <Link href={tracelineUrl(ctx, status.projectKey)}>Open Traceline in {status.projectKey}</Link>
      </SectionMessage>
    );
  }
  return (
    <Stack space="space.100">
      {status?.state === 'failed' || error ? (
        <SectionMessage appearance="error" title="The sample project could not be created">
          <Text>{error ?? status.error}</Text>
          <Text>Creating a project needs Jira admin rights on this site.</Text>
        </SectionMessage>
      ) : null}
      <Button appearance="primary" onClick={start}>Create the GlucoDose sample project</Button>
    </Stack>
  );
}

interface Settings { approverRole: string; approverIds: string[]; testerIds: string[]; canEdit: boolean; isSample: boolean }

/** Who may approve requirements in this project. Only project admins can change it; the server checks. */
function SettingsView({ projectKey, onBack }: { projectKey: string; onBack: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [role, setRole] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [testers, setTesters] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    call<Settings>('getSettings', { projectKey }).then((r) => {
      if (!r.ok) { setMsg({ ok: false, text: r.error }); return; }
      setS(r.data); setRole(r.data.approverRole); setIds(r.data.approverIds); setTesters(r.data.testerIds);
    });
  }, [projectKey]);
  const save = async () => {
    setSaving(true); setMsg(null);
    const r = await call<Settings>('saveSettings', { projectKey, approverRole: role, approverIds: ids, testerIds: testers });
    setSaving(false);
    if (r.ok) { setS(r.data); setIds(r.data.approverIds); setTesters(r.data.testerIds); setMsg({ ok: true, text: 'Saved. The next check uses these people.' }); }
    else setMsg({ ok: false, text: r.error });
  };
  if (!s) return msg ? <SectionMessage appearance="error"><Text>{msg.text}</Text></SectionMessage> : <Spinner label="Loading settings" />;
  return (
    <Stack space="space.200">
      <Heading size="medium">Who approves and tests in {projectKey}</Heading>
      <Text>An approval only counts when it comes from someone listed here. For safety class B and C, the approver must also not be the requirement's author.</Text>
      {s.isSample ? <Text size="small" color="color.text.subtle">This is the sample project: its invented approvers (Daniel and Priya) stay in place behind the scenes.</Text> : null}
      {!s.canEdit ? (
        <SectionMessage appearance="information" title="Only project administrators can change this">
          <Text>Approver role: {s.approverRole}. {s.approverIds.length} approver{s.approverIds.length === 1 ? '' : 's'} and {s.testerIds.length} tester{s.testerIds.length === 1 ? '' : 's'} named.</Text>
        </SectionMessage>
      ) : (
        <Stack space="space.150">
          <Stack space="space.050">
            <Label labelFor="approverRole">Approver role (shown in messages, for example Quality)</Label>
            <Textfield id="approverRole" name="approverRole" defaultValue={s.approverRole} onChange={(e: any) => setRole(e.target.value)} />
          </Stack>
          <UserPicker
            label="Approvers"
            name="approvers"
            isMulti
            defaultValue={ids}
            onChange={(u: any) => setIds((Array.isArray(u) ? u : u ? [u] : []).map((x: any) => x.id ?? x.accountId).filter(Boolean))}
          />
          <Text>Only testers listed here can record a test result, and they also need permission to edit the test in Jira.</Text>
          <UserPicker
            label="Testers"
            name="testers"
            isMulti
            defaultValue={testers}
            onChange={(u: any) => setTesters((Array.isArray(u) ? u : u ? [u] : []).map((x: any) => x.id ?? x.accountId).filter(Boolean))}
          />
          <Inline space="space.100">
            <Button appearance="primary" onClick={save} isDisabled={saving}>Save</Button>
          </Inline>
        </Stack>
      )}
      {msg ? <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null}
      <Inline><Button appearance="subtle" onClick={onBack}>Back to the release gate</Button></Inline>
    </Stack>
  );
}

function App() {
  const ctx = useProductContext();
  const projectKey: string | undefined = (ctx?.extension as any)?.project?.key;
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [version, setVersion] = useState<string | null>(null);
  const [out, setOut] = useState<CheckOutput | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSample, setShowSample] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    if (!projectKey) return;
    call<Version[]>('versions', { projectKey }).then((r) => {
      if (!r.ok) { setError(r.error); return; }
      setVersions(r.data);
      const pick = r.data.find((v) => !v.released) ?? r.data[0];
      if (pick) setVersion(pick.name);
    });
  }, [projectKey]);

  const check = async (v = version) => {
    if (!projectKey || !v) return;
    setBusy(true); setError(null); setOut(null);
    const r = await call<CheckOutput>('check', { projectKey, version: v });
    setBusy(false);
    if (r.ok) setOut(r.data); else setError(r.error);
  };
  useEffect(() => { if (version) check(version); }, [version]);

  if (!ctx || versions === null) return error ? <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage> : <Spinner label="Loading releases" />;

  if (showSettings && projectKey) return <SettingsView projectKey={projectKey} onBack={() => { setShowSettings(false); check(); }} />;

  const noVersions = versions.length === 0;
  const empty = out && out.result.counts.total === 0;

  return (
    <Stack space="space.200">
      <Inline spread="space-between" alignBlock="center">
        <Stack space="space.050">
          <Heading size="large">Release gate</Heading>
          <Text color="color.text.subtle">Requirement → risk control → passing test → independent approval, checked for every requirement in the release.</Text>
        </Stack>
        <Inline space="space.100" alignBlock="center">
          {!noVersions ? (
            <Box xcss={xcss({ width: '180px' })}>
              <Select
                inputId="version"
                aria-label="Release"
                options={versions.map((v) => ({ label: `${v.name}${v.released ? ' (released)' : ''}`, value: v.name }))}
                value={version ? { label: version, value: version } : undefined}
                onChange={(o: any) => setVersion(o.value)}
              />
            </Box>
          ) : null}
          <Button onClick={() => check()} isDisabled={busy || !version}>Re-check</Button>
          <Button appearance="subtle" onClick={() => setShowSettings(true)}>Approvers</Button>
        </Inline>
      </Inline>

      {error ? <SectionMessage appearance="error" title="Traceline could not check this release"><Text>{error}</Text></SectionMessage> : null}
      {busy ? <Spinner label="Tracing the release" /> : null}

      {(noVersions || empty || showSample) && !busy ? (
        <Stack space="space.200" alignInline="center">
          {noVersions || empty ? (
            <EmptyState
              header={noVersions ? 'This project has no releases yet' : 'No requirements in this release yet'}
              description="Mark issues as requirements, tests or hazards from the Traceline panel on each issue, give them this fix version, and link tests with “verifies” and controls with “mitigates”. Or try it on a complete example first."
            />
          ) : null}
          {/* UI Kit props can only hold built-in components, so this sits beside EmptyState, not inside it. */}
          <SampleSetup onDone={() => setShowSample(false)} />
        </Stack>
      ) : null}

      {out && !empty ? (
        <Stack space="space.200">
          <VerdictBanner out={out} />
          <Inline space="space.100">
            <Lozenge appearance="success">{out.result.counts.traced} traced</Lozenge>
            <Lozenge appearance="removed">{out.result.counts.gap} with gaps</Lozenge>
            <Lozenge appearance="moved">{out.result.counts.inconclusive} inconclusive</Lozenge>
            <Text size="small" color="color.text.subtlest">Checked {out.result.checkedAt.replace('T', ' ').slice(0, 16)} UTC · engine {out.result.engineVersion}</Text>
          </Inline>
          <Tabs id="traceline-tabs">
            <TabList>
              <Tab>Gaps to close</Tab>
              <Tab>Trace matrix</Tab>
              <Tab>How it decides</Tab>
              <Tab>Signed record</Tab>
            </TabList>
            <TabPanel><Box xcss={xcss({ paddingTop: 'space.200' })}><GapList out={out} onChange={() => check()} /></Box></TabPanel>
            <TabPanel><Box xcss={xcss({ paddingTop: 'space.200' })}><RequirementTable out={out} /></Box></TabPanel>
            <TabPanel><Box xcss={xcss({ paddingTop: 'space.200' })}><HowItDecides approverRole={out.approverRole} /></Box></TabPanel>
            <TabPanel><Box xcss={xcss({ paddingTop: 'space.200' })}>{projectKey && version ? <RecordPanel projectKey={projectKey} version={version} out={out} /> : null}</Box></TabPanel>
          </Tabs>
          <Inline>
            <Button appearance="subtle" onClick={() => setShowSample(true)}>Create the sample project again</Button>
          </Inline>
        </Stack>
      ) : null}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
