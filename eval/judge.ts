// Tamper test for judges: offline, no Jira, no keys.
//
//   npx tsx eval/judge.ts                  clean release, then one small change at a time
//   npx tsx eval/judge.ts <path> <json>    your own change, for example
//   npx tsx eval/judge.ts requirements/0/changedAt '"2026-11-21T09:01:00Z"'
//
// It starts from the clean release in eval/cases.json (READY), changes one thing the way a person
// could in Jira, and runs the same engine the app runs. Exit code 1 if the clean release is not
// READY or if any change still comes out READY.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateRelease, gapsToClose } from '../src/engine/evaluate';
import type { ReleaseSnapshot } from '../src/engine/types';

type Op = { path: string; value: unknown };
const NOW = new Date('2026-12-10T12:00:00Z');
const base: ReleaseSnapshot = JSON.parse(readFileSync(join(__dirname, 'cases.json'), 'utf8')).base;

function apply(ops: Op[]): ReleaseSnapshot {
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

function check(snap: ReleaseSnapshot) {
  const r = evaluateRelease(snap, undefined, NOW);
  const rules = [...new Set([...r.requirements.flatMap((q) => q.findings), ...r.releaseFindings].map((f) => f.rule))].sort();
  return { verdict: r.verdict, gaps: gapsToClose(r), rules };
}

// Each row: one change a person could make in Jira or in Traceline's data, smallest first.
const TAMPERS: Array<{ change: string; ops: Op[] }> = [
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

const pad = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s.padEnd(n));
let bad = 0;
const args = process.argv.slice(2);

if (args.length) {
  if (args.length !== 2) { console.error('Usage: npx tsx eval/judge.ts <path> <json value>'); process.exit(2); }
  let value: unknown;
  try { value = JSON.parse(args[1]); } catch { value = args[1]; }
  const got = check(apply([{ path: args[0], value }]));
  console.log(`Your change: ${args[0]} = ${JSON.stringify(value)}`);
  console.log(`Verdict: ${got.verdict}, ${got.gaps} gaps to close${got.rules.length ? `, rules: ${got.rules.join(', ')}` : ''}`);
  process.exit(0);
}

const clean = check(base);
console.log('Traceline tamper test (offline, same engine as the app)\n');
console.log(`${pad('Change', 62)} ${pad('Verdict', 13)} Rule that caught it`);
console.log(`${pad('none: the clean release (control)', 62)} ${pad(clean.verdict, 13)} -`);
if (clean.verdict !== 'READY') bad++;
let refused = 0;
for (const t of TAMPERS) {
  const got = check(apply(t.ops));
  if (got.verdict === 'READY') bad++; else refused++;
  console.log(`${pad(t.change, 62)} ${pad(got.verdict, 13)} ${got.rules.join(', ')}`);
}
console.log(`\nClean release READY: ${clean.verdict === 'READY' ? '1/1' : '0/1'}. Changed releases kept from READY: ${refused}/${TAMPERS.length}.`);
console.log("Try your own: npx tsx eval/judge.ts requirements/0/changedAt '\"2026-11-21T09:01:00Z\"'");
process.exit(bad ? 1 : 0);
