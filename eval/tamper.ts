// The changes the tamper test makes, shared by eval/judge.ts (the command line) and the browser
// playground (playground/), so both try exactly the same ten things. No Node imports: it runs in
// a browser too.

import { evaluateRelease, gapsToClose } from '../src/engine/evaluate';
import type { ReleaseSnapshot } from '../src/engine/types';

export type Op = { path: string; value: unknown };
export const NOW = new Date('2026-12-10T12:00:00Z');
export function applyOps(base: ReleaseSnapshot, ops: Op[]): ReleaseSnapshot {
  const s: any = JSON.parse(JSON.stringify(base));
  for (const o of ops) {
    const parts = o.path.split('/');
    const last = parts.pop()!;
    let parent = s;
    for (const p of parts) {
      if (parent?.[p] === undefined) throw new Error(`No such path in the clean release: ${o.path}`);
      parent = parent[p];
    }
    // A misspelled field would otherwise be added as a new one and change nothing.
    if (parent === null || typeof parent !== 'object' || !(last in parent)) throw new Error(`No such path in the clean release: ${o.path}`);
    parent[last] = JSON.parse(JSON.stringify(o.value));
  }
  return s;
}

export function check(snap: ReleaseSnapshot) {
  const r = evaluateRelease(snap, undefined, NOW);
  const rules = [...new Set([...r.requirements.flatMap((q) => q.findings), ...r.releaseFindings].map((f) => f.rule))].sort();
  return { verdict: r.verdict, gaps: gapsToClose(r), rules };
}

// Each row: one change a person could make in Jira or in Traceline's data, smallest first.
export const TAMPERS: Array<{ change: string; ops: Op[] }> = [
  { change: 'EV-1 text edited one minute after its approval', ops: [{ path: 'requirements/0/changedAt', value: '2026-11-21T09:01:00Z' }] },
  { change: "EV-1's test linked as 'relates to' instead of 'verifies'", ops: [{ path: 'links/0/type', value: 'relates' }] },
  { change: "EV-1's only passing run recorded on 3.0.2, not 3.1.0", ops: [{ path: 'tests/0/runs/0/version', value: '3.0.2' }] },
  { change: "EV-1's latest run is FAIL", ops: [{ path: 'tests/0/runs/0/result', value: 'FAIL' }] },
  { change: 'EV-2 (class B) approved by its own author, who is in Quality', ops: [{ path: 'requirements/1/authorId', value: 'dev2' }, { path: 'approvals/1/approverId', value: 'dev2' }] },
  { change: 'EV-1 approved by the product owner (not in Quality)', ops: [{ path: 'approvals/0/approverId', value: 'po1' }] },
  { change: 'Hazard EV-21 loses its control requirement', ops: [{ path: 'hazards/0/controlledBy', value: [] }] },
  { change: 'An open Critical defect on EV-1, no residual-risk rationale', ops: [{ path: 'anomalies', value: [{ key: 'EV-31', summary: 'Alarm late', severity: 'Critical', open: true, affects: ['EV-1'], readable: true }] }] },
  { change: "EV-1's test can't be read by the person checking", ops: [{ path: 'tests/0/readable', value: false }] },
  { change: 'Approver account no longer exists', ops: [{ path: 'approvals/0/approverId', value: 'gone' }] },
];
