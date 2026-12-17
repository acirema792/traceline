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
import type { ReleaseSnapshot } from '../src/engine/types';
import { applyOps, check, TAMPERS } from './tamper';

const base: ReleaseSnapshot = JSON.parse(readFileSync(join(__dirname, 'cases.json'), 'utf8')).base;
const apply = (ops: Parameters<typeof applyOps>[1]) => applyOps(base, ops);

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
