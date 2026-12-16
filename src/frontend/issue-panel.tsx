import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, ButtonGroup, Inline, Lozenge, SectionMessage, Select, Spinner, Stack, Strong, Text, TextArea, useProductContext, xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { RequirementResult } from '../engine/types';
import { RULE_FIX, RULE_LABEL, VERDICT_APPEARANCE } from './labels';

type Res<T> = { ok: true; data: T } | { ok: false; error: string; refused: boolean };
const call = <T,>(name: string, payload: object = {}) => invoke(name, payload as any) as Promise<Res<T>>;

interface IssueState {
  key: string; projectKey: string;
  role?: { role: 'requirement' | 'test' | 'hazard'; safetyClass?: 'A' | 'B' | 'C' };
  record?: { changedAt: string; approvals: Array<{ approverId: string; approvedAt: string }> };
  runs?: Array<{ version: string; result: string; executedAt: string; source: string; recordedByName?: string; build?: string; commit?: string }>;
  rationale?: { text: string; by: string; at: string; severity?: string };
  isApprover: boolean; isDefect: boolean; approverRole: string; versions: string[]; textChangedSinceLastSeen: boolean;
}

const day = (iso: string) => iso.slice(0, 10);

function RoleChooser({ issueKey, onSaved, current }: { issueKey: string; onSaved: () => void; current?: IssueState['role'] }) {
  const [role, setRoleV] = useState<string>(current?.role ?? 'requirement');
  const [cls, setCls] = useState<string>(current?.safetyClass ?? 'C');
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    const r = await call('setRole', { issueKey, role: role === 'none' ? null : { role, safetyClass: cls } });
    if (r.ok) onSaved(); else setMsg(r.error);
  };
  return (
    <Stack space="space.100">
      <Text>Mark this issue for Traceline:</Text>
      <Inline space="space.100">
        <Box xcss={xcss({ width: '160px' })}>
          <Select inputId="role" aria-label="Role" value={{ label: role, value: role }}
            options={['requirement', 'test', 'hazard', 'none'].map((x) => ({ label: x, value: x }))}
            onChange={(o: any) => setRoleV(o.value)} />
        </Box>
        {role === 'requirement' ? (
          <Box xcss={xcss({ width: '120px' })}>
            <Select inputId="class" aria-label="Safety class" value={{ label: `Class ${cls}`, value: cls }}
              options={['A', 'B', 'C'].map((x) => ({ label: `Class ${x}`, value: x }))}
              onChange={(o: any) => setCls(o.value)} />
          </Box>
        ) : null}
        <Button appearance="primary" onClick={save}>Save</Button>
      </Inline>
      {msg ? <SectionMessage appearance="error"><Text>{msg}</Text></SectionMessage> : null}
    </Stack>
  );
}

function RequirementView({ st, reload }: { st: IssueState; reload: () => void }) {
  const [trace, setTrace] = useState<{ q?: RequirementResult; people: Record<string, string> } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const version = st.versions[0];
  useEffect(() => {
    if (!version) return;
    call<any>('check', { projectKey: st.projectKey, version }).then((r) => {
      if (r.ok) setTrace({ q: r.data.result.requirements.find((x: RequirementResult) => x.key === st.key), people: r.data.people });
    });
  }, [st.key, version, st.record?.approvals.length]);
  const doApprove = async () => {
    const r = await call<{ approvedAt: string }>('approve', { issueKey: st.key });
    setMsg(r.ok ? { ok: true, text: `Approved at ${r.data.approvedAt.slice(0, 16).replace('T', ' ')} UTC.` } : { ok: false, text: r.error });
    if (r.ok) reload();
  };
  const last = st.record?.approvals[st.record.approvals.length - 1];
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Lozenge>Requirement</Lozenge>
        <Lozenge appearance={st.role?.safetyClass === 'C' ? 'removed' : st.role?.safetyClass === 'B' ? 'moved' : 'default'}>Class {st.role?.safetyClass}</Lozenge>
        {trace?.q ? <Lozenge appearance={VERDICT_APPEARANCE[trace.q.verdict]} isBold>{trace.q.verdict}</Lozenge> : null}
        {version ? <Text size="small">in {version}</Text> : <Text size="small">no fix version</Text>}
      </Inline>
      {st.textChangedSinceLastSeen ? (
        <SectionMessage appearance="warning" title="This requirement just changed">
          <Text>Tests that passed and approvals given before this change no longer count.</Text>
        </SectionMessage>
      ) : null}
      <Text size="small">Text last changed {st.record ? day(st.record.changedAt) : 'unknown'}. {last ? `Last approved ${day(last.approvedAt)} by ${trace?.people[last.approverId] ?? 'an approver'}.` : 'Not approved yet.'}</Text>
      {trace === null && version ? <Spinner size="small" label="Tracing" /> : null}
      {trace?.q?.findings.map((f, i) => (
        <Stack key={i} space="space.025">
          <Text><Strong>{RULE_LABEL[f.rule]}.</Strong> {f.message}</Text>
          <Text size="small" color="color.text.subtlest">Next step: {RULE_FIX[f.rule]}</Text>
        </Stack>
      ))}
      <Inline space="space.100">
        <Button appearance={st.isApprover ? 'primary' : 'default'} onClick={doApprove}>Approve for release</Button>
      </Inline>
      {msg ? <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null}
    </Stack>
  );
}

function TestView({ st, reload }: { st: IssueState; reload: () => void }) {
  const [version, setVersion] = useState<string | undefined>(st.versions[0]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const record = async (result: string) => {
    const r = await call('recordRun', { issueKey: st.key, version, result });
    setMsg(r.ok ? { ok: true, text: `Recorded ${result} on ${version}.` } : { ok: false, text: r.error });
    if (r.ok) reload();
  };
  const runs = [...(st.runs ?? [])].sort((a, b) => b.executedAt.localeCompare(a.executedAt)).slice(0, 5);
  return (
    <Stack space="space.150">
      <Inline space="space.100"><Lozenge>Test</Lozenge></Inline>
      {runs.length === 0 ? <Text>No runs recorded.</Text> : runs.map((r, i) => (
        <Inline key={i} space="space.100" alignBlock="center">
          <Lozenge appearance={r.result === 'PASS' ? 'success' : 'removed'}>{r.result}</Lozenge>
          <Text size="small">{r.version} · {r.executedAt.slice(0, 16).replace('T', ' ')} UTC · {r.source === 'ci' ? `CI${r.build ? ` build ${r.build}` : ''}${r.commit ? ` @ ${r.commit.slice(0, 7)}` : ''}, ` : ''}{r.recordedByName ? `by ${r.recordedByName}` : r.source}</Text>
        </Inline>
      ))}
      {st.versions.length ? (
        <Inline space="space.100" alignBlock="center">
          <Box xcss={xcss({ width: '140px' })}>
            <Select inputId="v" aria-label="Version" value={version ? { label: version, value: version } : undefined}
              options={st.versions.map((v) => ({ label: v, value: v }))} onChange={(o: any) => setVersion(o.value)} />
          </Box>
          <ButtonGroup>
            <Button onClick={() => record('PASS')}>Record pass</Button>
            <Button onClick={() => record('FAIL')}>Record fail</Button>
          </ButtonGroup>
        </Inline>
      ) : <Text size="small">Give this test a fix version to record runs against it.</Text>}
      {msg ? <SectionMessage appearance={msg.ok ? 'success' : 'error'}><Text>{msg.text}</Text></SectionMessage> : null}
    </Stack>
  );
}

function DefectView({ st, reload }: { st: IssueState; reload: () => void }) {
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    const r = await call('setRationale', { issueKey: st.key, text });
    if (r.ok) { setMsg(null); reload(); } else setMsg(r.error);
  };
  return (
    <Stack space="space.100">
      <Text><Strong>Residual-risk rationale</Strong> (needed while a Major or Critical defect stays open in a release)</Text>
      {st.rationale ? <Stack space="space.050"><Text>{st.rationale.text}</Text><Text size="small">Recorded {day(st.rationale.at)}{st.rationale.severity ? ` for a ${st.rationale.severity} defect; it stops counting if the severity rises` : ''}.</Text></Stack> : <Text size="small">None recorded.</Text>}
      {st.isApprover ? (
        <Stack space="space.100">
          <TextArea name="rationale" placeholder="Why this open defect does not add unacceptable risk" value={text} onChange={(e: any) => setText(e.target.value)} />
          <Inline><Button onClick={save}>Save rationale</Button></Inline>
        </Stack>
      ) : <Text size="small">Only {st.approverRole} approvers can record one.</Text>}
      {msg ? <SectionMessage appearance="error"><Text>{msg}</Text></SectionMessage> : null}
    </Stack>
  );
}

function App() {
  const ctx = useProductContext();
  const issueKey: string | undefined = (ctx?.extension as any)?.issue?.key;
  const [st, setSt] = useState<IssueState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const load = () => {
    if (!issueKey) return;
    call<IssueState>('issueState', { issueKey }).then((r) => (r.ok ? setSt(r.data) : setError(r.error)));
  };
  useEffect(load, [issueKey]);
  if (error) return <SectionMessage appearance="error"><Text>{error}</Text></SectionMessage>;
  if (!st) return <Spinner label="Loading" />;
  return (
    <Stack space="space.150">
      {(!st.role && !st.isDefect) || editing ? <RoleChooser issueKey={st.key} current={st.role} onSaved={() => { setEditing(false); load(); }} /> : null}
      {st.role?.role === 'requirement' && !editing ? <RequirementView st={st} reload={load} /> : null}
      {st.role?.role === 'test' && !editing ? <TestView st={st} reload={load} /> : null}
      {st.role?.role === 'hazard' && !editing ? <Inline space="space.100"><Lozenge>Hazard</Lozenge><Text size="small">Link the requirements that control it with “mitigates”.</Text></Inline> : null}
      {st.isDefect ? <DefectView st={st} reload={load} /> : null}
      {st.role && !editing ? <Inline><Button appearance="subtle" onClick={() => setEditing(true)}>Change role</Button></Inline> : null}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
