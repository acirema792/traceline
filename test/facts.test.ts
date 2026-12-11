// The README's numbers must match their sources. If this fails, fix the doc, not the source.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GLUCODOSE } from '../src/sample/glucodose';

const read = (p: string) => readFileSync(join(__dirname, '..', p), 'utf8');
const readme = read('README.md');
const facts = read('FACTS.md');
const s = JSON.parse(read('eval/results/latest.json')).summary;

describe('README claims match eval/results/latest.json', () => {
  it('headline', () => {
    expect(readme).toContain(`On ${s.cases} pre-registered cases`);
    expect(readme).toContain(`**${s.verdictCorrect}/${s.cases} correct verdicts, ${s.falseReady} false READY**`);
    expect(readme).toContain(`blocked **${s.gapsBlocked.statusOnly} of ${s.gapsBlocked.of}**`);
    expect(readme).toContain(`Traceline blocked **${s.gapsBlocked.traceline} of ${s.gapsBlocked.of}**`);
  });

  it('FACTS.md table', () => {
    expect(facts).toContain(`${s.cases} pre-registered cases: ${s.verdictCorrect}/${s.cases} correct verdicts, ${s.exact}/${s.cases} exact`);
    expect(facts).toContain(`Traceline ${s.gapsBlocked.traceline}/${s.gapsBlocked.of}, "requirements and tests all Done" ${s.gapsBlocked.statusOnly}/${s.gapsBlocked.of}, "every requirement has a test link" ${s.gapsBlocked.linkOnly}/${s.gapsBlocked.of}`);
    expect(facts).toContain(`cleared: ${s.cleanCleared.traceline}/${s.cleanCleared.of}`);
    expect(facts).toContain(`Traceline ${s.unknownNeverReady.traceline}/${s.unknownNeverReady.of}, baselines ${s.unknownNeverReady.statusOnly}/${s.unknownNeverReady.of} and ${s.unknownNeverReady.linkOnly}/${s.unknownNeverReady.of}`);
  });
});

describe('README claims match the code', () => {
  it('every rule in the engine is in the README table, and no others', () => {
    const types = read('src/engine/types.ts');
    const union = types.slice(types.indexOf('export type RuleId'), types.indexOf(';', types.indexOf('export type RuleId')));
    const rules = [...union.matchAll(/'([A-Z_]+)'/g)].map((m) => m[1]).sort();
    const documented = [...readme.matchAll(/^\| `([A-Z_]+)` \|/gm)].map((m) => m[1]).sort();
    expect(documented).toEqual(rules);
    expect(facts).toContain(`${rules.length} rules decide`);
  });

  it('sample size', () => {
    const n = { r: GLUCODOSE.requirements.length, t: GLUCODOSE.tests.length, h: GLUCODOSE.hazards.length, d: GLUCODOSE.anomalies.length };
    expect(facts).toContain(`${n.r} requirements, ${n.t} tests, ${n.h} hazards and ${n.d} defects (${n.r + n.t + n.h + n.d} issues)`);
  });

  it('the engine imports nothing that could call a model', () => {
    const imports = [...read('src/engine/evaluate.ts').matchAll(/from '([^']+)'/g)].map((m) => m[1]);
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.every((m) => m.startsWith('./'))).toBe(true);
  });
});
