// Runs eval/cases.json through the Traceline engine and the two baselines.
// Writes eval/results/latest.json and eval/results/latest.md. Exit code 0 always;
// the numbers are the result, misses included.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluateRelease, ENGINE_VERSION } from '../src/engine/evaluate';
import { linkOnly, statusOnly } from '../src/engine/baselines';
import type { ReleaseSnapshot, RuleId } from '../src/engine/types';

type Op = { op: 'set' | 'push' | 'remove'; path: string; value?: unknown };
interface Case { id: string; group: string; title: string; patch: Op[]; expect: { verdict: string; rules: RuleId[] } }

function apply(base: ReleaseSnapshot, ops: Op[]): ReleaseSnapshot {
  const s = JSON.parse(JSON.stringify(base));
  for (const o of ops) {
    const parts = o.path.split('/');
    const last = parts.pop()!;
    let parent: any = s;
    for (const p of parts) parent = parent[p];
    if (o.op === 'set') parent[last] = JSON.parse(JSON.stringify(o.value));
    else if (o.op === 'push') parent[last].push(JSON.parse(JSON.stringify(o.value)));
    else if (o.op === 'remove') parent.splice(Number(last), 1);
  }
  return s;
}

const root = join(__dirname, '..');
const data = JSON.parse(readFileSync(join(root, 'eval/cases.json'), 'utf8'));
const NOW = new Date('2026-12-10T12:00:00Z');

const rows = (data.cases as Case[]).map((c) => {
  const snap = apply(data.base, c.patch);
  const r = evaluateRelease(snap, undefined, NOW);
  const got = [...new Set([...r.requirements.flatMap((x) => x.findings), ...r.releaseFindings].map((f) => f.rule))].sort();
  const exp = [...new Set(c.expect.rules)].sort();
  const verdictOk = r.verdict === c.expect.verdict;
  const rulesOk = JSON.stringify(got) === JSON.stringify(exp);
  return {
    id: c.id, group: c.group, title: c.title,
    expected: { verdict: c.expect.verdict, rules: exp },
    got: { verdict: r.verdict, rules: got },
    verdictOk, rulesOk, pass: verdictOk && rulesOk,
    baselines: { statusOnly: statusOnly(snap), linkOnly: linkOnly(snap) },
  };
});

const n = rows.length;
const byGroup = (g: string) => rows.filter((r) => r.group === g);
const gaps = byGroup('gap');
const looks = [...byGroup('lookalike'), ...byGroup('control')];
const unknowns = byGroup('unknown');
const summary = {
  engineVersion: ENGINE_VERSION,
  cases: n,
  exact: rows.filter((r) => r.pass).length,
  verdictCorrect: rows.filter((r) => r.verdictOk).length,
  falseReady: rows.filter((r) => r.got.verdict === 'READY' && r.expected.verdict !== 'READY').length,
  gapsBlocked: { traceline: gaps.filter((r) => r.got.verdict === 'BLOCKED').length, statusOnly: gaps.filter((r) => r.baselines.statusOnly === 'BLOCKED').length, linkOnly: gaps.filter((r) => r.baselines.linkOnly === 'BLOCKED').length, of: gaps.length },
  cleanCleared: { traceline: looks.filter((r) => r.got.verdict === 'READY').length, of: looks.length },
  unknownNeverReady: { traceline: unknowns.filter((r) => r.got.verdict !== 'READY').length, statusOnly: unknowns.filter((r) => r.baselines.statusOnly !== 'READY').length, linkOnly: unknowns.filter((r) => r.baselines.linkOnly !== 'READY').length, of: unknowns.length },
};

mkdirSync(join(root, 'eval/results'), { recursive: true });
writeFileSync(join(root, 'eval/results/latest.json'), JSON.stringify({ summary, rows }, null, 2) + '\n');

const md = [
  `# Traceline eval: ${summary.exact}/${n} exact, ${summary.falseReady} false READY`,
  '',
  `Engine ${ENGINE_VERSION}. Cases: \`eval/cases.json\` (committed before this runner). Rerun: \`npm run eval\`.`,
  '',
  '| | Traceline | "Requirements and tests all Done" | "Every requirement has a test link" |',
  '|---|---|---|---|',
  `| Planted gaps blocked | ${summary.gapsBlocked.traceline}/${summary.gapsBlocked.of} | ${summary.gapsBlocked.statusOnly}/${summary.gapsBlocked.of} | ${summary.gapsBlocked.linkOnly}/${summary.gapsBlocked.of} |`,
  `| Clean and look-alike releases cleared | ${summary.cleanCleared.traceline}/${summary.cleanCleared.of} | | |`,
  `| Missing-information cases not called READY | ${summary.unknownNeverReady.traceline}/${summary.unknownNeverReady.of} | ${summary.unknownNeverReady.statusOnly}/${summary.unknownNeverReady.of} | ${summary.unknownNeverReady.linkOnly}/${summary.unknownNeverReady.of} |`,
  '',
  '| Case | Group | Expected | Got | Exact |',
  '|---|---|---|---|---|',
  ...rows.map((r) => `| ${r.id} ${r.title} | ${r.group} | ${r.expected.verdict} ${r.expected.rules.join(', ')} | ${r.got.verdict} ${r.got.rules.join(', ')} | ${r.pass ? 'yes' : '**no**'} |`),
  '',
].join('\n');
writeFileSync(join(root, 'eval/results/latest.md'), md);
console.log(JSON.stringify(summary, null, 2));
for (const r of rows.filter((x) => !x.pass)) console.log('MISS', r.id, JSON.stringify(r.expected), '->', JSON.stringify(r.got));
