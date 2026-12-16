import { describe, expect, it } from 'vitest';
import { evaluateRelease } from '../src/engine/evaluate';
import { linkOnly, statusOnly } from '../src/engine/baselines';
import type { ReleaseSnapshot } from '../src/engine/types';
import { EXPECTED, GLUCODOSE } from '../src/sample/glucodose';

const NOW = new Date('2026-12-10T12:00:00Z');
const clone = (s: ReleaseSnapshot): ReleaseSnapshot => JSON.parse(JSON.stringify(s));

/** A one-requirement release that traces cleanly; tests break one thing at a time. */
function clean(): ReleaseSnapshot {
  return {
    projectKey: 'T', version: '1.0', approverRole: 'Quality',
    people: [
      { accountId: 'a', displayName: 'Author', roles: ['Developers'] },
      { accountId: 'q', displayName: 'Quality', roles: ['Quality'] },
    ],
    requirements: [{ key: 'T-1', summary: 'r', safetyClass: 'C', changedAt: '2026-11-01T00:00:00Z', authorId: 'a', readable: true }],
    tests: [{ key: 'T-2', summary: 't', runs: [{ version: '1.0', result: 'PASS', executedAt: '2026-11-02T00:00:00Z' }], readable: true }],
    hazards: [{ key: 'T-3', summary: 'h', controlledBy: ['T-1'], readable: true }],
    links: [{ from: 'T-2', to: 'T-1', type: 'verifies' }],
    approvals: [{ requirementKey: 'T-1', approverId: 'q', approvedAt: '2026-11-03T00:00:00Z' }],
    anomalies: [],
  };
}
const rules = (s: ReleaseSnapshot) => {
  const r = evaluateRelease(s, undefined, NOW);
  return [...r.requirements.flatMap((x) => x.findings), ...r.releaseFindings].map((f) => f.rule).sort();
};

describe('clean release', () => {
  it('is READY with no findings', () => {
    const r = evaluateRelease(clean(), undefined, NOW);
    expect(r.verdict).toBe('READY');
    expect(rules(clean())).toEqual([]);
    expect(r.counts).toEqual({ traced: 1, gap: 0, inconclusive: 0, total: 1 });
  });
  it('is deterministic', () => {
    expect(evaluateRelease(clean(), undefined, NOW)).toEqual(evaluateRelease(clean(), undefined, NOW));
  });
});

describe('each rule fires on its own planted gap', () => {
  it('NO_TEST, and a "relates" link does not count', () => {
    const s = clean(); s.links = [{ from: 'T-2', to: 'T-1', type: 'relates' }];
    expect(rules(s)).toContain('NO_TEST');
    expect(evaluateRelease(s, undefined, NOW).verdict).toBe('BLOCKED');
  });
  it('TEST_NOT_PASSED when the latest run failed, even after an earlier pass', () => {
    const s = clean(); s.tests[0].runs.push({ version: '1.0', result: 'FAIL', executedAt: '2026-11-04T00:00:00Z' });
    expect(rules(s)).toContain('TEST_NOT_PASSED');
  });
  it('TEST_NOT_PASSED when a test never ran', () => {
    const s = clean(); s.tests[0].runs = [];
    expect(rules(s)).toContain('TEST_NOT_PASSED');
  });
  it('a test that never ran is a gap that blocks the release, not just a note (mutation E03)', () => {
    const s = clean(); s.tests[0].runs = [];
    const r = evaluateRelease(s, undefined, NOW);
    expect(r.requirements[0].verdict).toBe('GAP');
    expect(r.verdict).toBe('BLOCKED');
  });
  it('TEST_WRONG_VERSION when it only ran on another version', () => {
    const s = clean(); s.tests[0].runs[0].version = '0.9';
    expect(rules(s)).toContain('TEST_WRONG_VERSION');
  });
  it('STALE_VERIFICATION when the requirement changed after the pass', () => {
    const s = clean(); s.requirements[0].changedAt = '2026-11-02T12:00:00Z';
    expect(rules(s)).toContain('STALE_VERIFICATION');
  });
  it('NO_APPROVAL', () => {
    const s = clean(); s.approvals = [];
    expect(rules(s)).toContain('NO_APPROVAL');
  });
  it('APPROVER_NOT_AUTHORIZED', () => {
    const s = clean(); s.approvals[0].approverId = 'a'; s.requirements[0].safetyClass = 'A';
    // T-1 is the hazard's only control, so the hazard is unverified too.
    expect(rules(s)).toEqual(['APPROVER_NOT_AUTHORIZED', 'HAZARD_CONTROL_UNVERIFIED']);
  });
  it('SELF_APPROVAL for class B too: independent approval is not only for class C (mutation E14)', () => {
    const s = clean(); s.requirements[0].safetyClass = 'B'; s.people[0].roles.push('Quality'); s.approvals[0].approverId = 'a';
    expect(rules(s)).toEqual(['HAZARD_CONTROL_UNVERIFIED', 'SELF_APPROVAL']);
  });
  it('SELF_APPROVAL for class C even when the author holds the approver role', () => {
    const s = clean(); s.people[0].roles.push('Quality'); s.approvals[0].approverId = 'a';
    expect(rules(s)).toEqual(['HAZARD_CONTROL_UNVERIFIED', 'SELF_APPROVAL']);
  });
  it('APPROVAL_STALE', () => {
    const s = clean(); s.approvals[0].approvedAt = '2026-10-30T00:00:00Z';
    expect(rules(s)).toContain('APPROVAL_STALE');
  });
  it('APPROVED_BEFORE_VERIFIED: an approval given before the test first passed on this version (E28)', () => {
    const s = clean(); s.approvals[0].approvedAt = '2026-11-01T12:00:00Z'; // after the edit, before the pass
    expect(rules(s)).toEqual(['APPROVED_BEFORE_VERIFIED', 'HAZARD_CONTROL_UNVERIFIED']);
  });
  it('APPROVED_BEFORE_VERIFIED: an approval carried over from the previous release (E29)', () => {
    // Approved on 11-03 after a pass on 0.9; 1.0 first passed on 11-10. Only passes on 1.0 count.
    const s = clean();
    s.tests[0].runs = [{ version: '0.9', result: 'PASS', executedAt: '2026-11-02T00:00:00Z' }, { version: '1.0', result: 'PASS', executedAt: '2026-11-10T00:00:00Z' }];
    expect(rules(s)).toEqual(['APPROVED_BEFORE_VERIFIED', 'HAZARD_CONTROL_UNVERIFIED']);
  });
  it('an approval after the first covering pass stays valid when the test passes again later (nightly CI does not undo it)', () => {
    const s = clean(); s.tests[0].runs.push({ version: '1.0', result: 'PASS', executedAt: '2026-11-20T00:00:00Z' });
    expect(rules(s)).toEqual([]);
    // A pass from before the last edit does not count as the evidence an approval rests on.
    const t = clean(); t.tests[0].runs.unshift({ version: '1.0', result: 'PASS', executedAt: '2026-10-01T00:00:00Z' });
    t.approvals[0].approvedAt = '2026-11-01T12:00:00Z';
    expect(rules(t)).toEqual(['APPROVED_BEFORE_VERIFIED', 'HAZARD_CONTROL_UNVERIFIED']);
  });
  it('OPEN_ANOMALY_NO_RATIONALE for an open Major defect', () => {
    const s = clean();
    s.anomalies = [{ key: 'T-9', summary: 'd', severity: 'Major', open: true, affects: ['T-1'], readable: true }];
    expect(rules(s)).toContain('OPEN_ANOMALY_NO_RATIONALE');
  });
  it('NO_RISK_CONTROL_LINK for a hazard with no control', () => {
    const s = clean(); s.hazards[0].controlledBy = [];
    expect(rules(s)).toEqual(['NO_RISK_CONTROL_LINK']);
  });
  it('HAZARD_CONTROL_UNVERIFIED when the control requirement has a gap', () => {
    const s = clean(); s.approvals = [];
    expect(rules(s)).toEqual(['HAZARD_CONTROL_UNVERIFIED', 'NO_APPROVAL']);
  });
});

describe('look-alikes are cleared, not flagged', () => {
  it('class A self-approval is allowed by the default policy', () => {
    const s = clean(); s.requirements[0].safetyClass = 'A'; s.people[0].roles.push('Quality'); s.approvals[0].approverId = 'a';
    expect(rules(s)).toEqual([]);
  });
  it('an open Minor defect needs no rationale', () => {
    const s = clean();
    s.anomalies = [{ key: 'T-9', summary: 'd', severity: 'Minor', open: true, affects: ['T-1'], readable: true }];
    expect(rules(s)).toEqual([]);
  });
  it('an open Major defect with a rationale is accepted', () => {
    const s = clean();
    s.anomalies = [{ key: 'T-9', summary: 'd', severity: 'Major', open: true, affects: ['T-1'], residualRiskRationale: 'No dosing impact.', readable: true }];
    expect(rules(s)).toEqual([]);
  });
  it('a closed Critical defect is history, not a gap', () => {
    const s = clean();
    s.anomalies = [{ key: 'T-9', summary: 'd', severity: 'Critical', open: false, affects: ['T-1'], readable: true }];
    expect(rules(s)).toEqual([]);
  });
  it('a failed run followed by a pass counts as passed', () => {
    const s = clean(); s.tests[0].runs.unshift({ version: '1.0', result: 'FAIL', executedAt: '2026-11-01T12:00:00Z' });
    expect(rules(s)).toEqual([]);
  });
  it('an approval whitespace-only rationale does not count', () => {
    const s = clean();
    s.anomalies = [{ key: 'T-9', summary: 'd', severity: 'Critical', open: true, affects: ['T-1'], residualRiskRationale: '   ', readable: true }];
    expect(rules(s)).toContain('OPEN_ANOMALY_NO_RATIONALE');
  });
});

describe('never READY on missing information', () => {
  it('an empty release is INCONCLUSIVE', () => {
    const s = clean(); s.requirements = []; s.hazards = []; s.links = []; s.approvals = [];
    expect(evaluateRelease(s, undefined, NOW).verdict).toBe('INCONCLUSIVE');
  });
  it('an unreadable test makes the requirement INCONCLUSIVE', () => {
    const s = clean(); s.tests[0].readable = false;
    const r = evaluateRelease(s, undefined, NOW);
    expect(r.requirements[0].verdict).toBe('INCONCLUSIVE');
    expect(r.verdict).toBe('INCONCLUSIVE');
  });
  it('a verifying link to a test missing from the data is INCONCLUSIVE', () => {
    const s = clean(); s.links.push({ from: 'T-404', to: 'T-1', type: 'verifies' });
    expect(evaluateRelease(s, undefined, NOW).requirements[0].verdict).toBe('INCONCLUSIVE');
  });
  it('an unknown approver is INCONCLUSIVE, not approved', () => {
    const s = clean(); s.approvals[0].approverId = 'ghost';
    expect(evaluateRelease(s, undefined, NOW).verdict).toBe('INCONCLUSIVE');
  });
  it('a hazard controlled only by a requirement outside the release is INCONCLUSIVE, not READY (mutation E21)', () => {
    const s = clean(); s.hazards[0].controlledBy = ['T-9'];
    const r = evaluateRelease(s, undefined, NOW);
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(rules(s)).toEqual(['HAZARD_CONTROL_UNVERIFIED']);
  });
  it('an unreadable requirement is INCONCLUSIVE', () => {
    const s = clean(); s.requirements[0].readable = false;
    expect(evaluateRelease(s, undefined, NOW).verdict).toBe('INCONCLUSIVE');
  });
  it('a bad timestamp throws instead of guessing', () => {
    const s = clean(); s.requirements[0].changedAt = 'yesterday';
    expect(() => evaluateRelease(s, undefined, NOW)).toThrow(/Invalid timestamp/);
  });
});

describe('GlucoDose 2.4.0 reference scenario', () => {
  const r = evaluateRelease(clone(GLUCODOSE), undefined, NOW);

  it('both shortcuts say READY', () => {
    expect(statusOnly(GLUCODOSE)).toBe('READY');
    expect(linkOnly(GLUCODOSE)).toBe('READY');
  });
  it('Traceline says BLOCKED', () => {
    expect(r.verdict).toBe(EXPECTED.release);
  });
  for (const [key, exp] of Object.entries(EXPECTED.requirements)) {
    it(`${key} is ${exp.verdict} with exactly ${exp.rules.join(', ') || 'no findings'}`, () => {
      const got = r.requirements.find((x) => x.key === key)!;
      expect(got.verdict).toBe(exp.verdict);
      expect(got.findings.map((f) => f.rule).sort()).toEqual([...exp.rules].sort());
    });
  }
  for (const [key, exp] of Object.entries(EXPECTED.hazards)) {
    it(`hazard ${key}: ${exp.join(', ') || 'no findings'}`, () => {
      const got = [...new Set(r.releaseFindings.filter((f) => f.subject === key).map((f) => f.rule))];
      expect(got.sort()).toEqual([...exp].sort());
    });
  }
  it('every finding cites at least one issue key', () => {
    for (const f of [...r.requirements.flatMap((x) => x.findings), ...r.releaseFindings]) {
      expect(f.evidence.length).toBeGreaterThan(0);
    }
  });
});
