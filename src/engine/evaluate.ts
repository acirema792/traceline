// The release gate. Pure and deterministic: the same snapshot always gives the
// same verdict. No model is involved here; Rovo only explains the findings.

import type {
  Finding,
  ReleaseResult,
  ReleaseSnapshot,
  Requirement,
  RequirementResult,
  RequirementVerdict,
  SafetyClass,
  TestCase,
  TestRun,
} from './types';

export const ENGINE_VERSION = '0.3.0';

export interface Policy {
  /** Safety classes whose requirements must be approved by someone other than their author. */
  independentApprovalFor: SafetyClass[];
  /** Open anomalies at these severities need a documented residual-risk rationale. */
  rationaleRequiredFor: Array<'Minor' | 'Major' | 'Critical'>;
}

export const DEFAULT_POLICY: Policy = {
  independentApprovalFor: ['B', 'C'],
  rationaleRequiredFor: ['Major', 'Critical'],
};

const t = (iso: string): number => {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`Invalid timestamp: ${iso}`);
  return ms;
};

function latestRun(runs: TestRun[], version: string): TestRun | undefined {
  return runs
    .filter((r) => r.version === version)
    .sort((a, b) => t(b.executedAt) - t(a.executedAt))[0];
}

/** Checks one test against one requirement. Returns findings; empty means the test verifies it now. */
function checkTest(req: Requirement, test: TestCase, version: string): Finding[] {
  if (!test.readable) {
    return [{
      rule: 'UNREADABLE', kind: 'INCONCLUSIVE', subject: req.key, evidence: [test.key],
      message: `${test.key} is linked as verifying ${req.key} but could not be read, so its result is unknown.`,
    }];
  }
  const run = latestRun(test.runs, version);
  if (!run) {
    if (test.runs.length > 0) {
      const other = [...new Set(test.runs.map((r) => r.version))].join(', ');
      return [{
        rule: 'TEST_WRONG_VERSION', kind: 'GAP', subject: req.key, evidence: [test.key],
        message: `${test.key} was only run against ${other}, not ${version}.`,
      }];
    }
    return [{
      rule: 'TEST_NOT_PASSED', kind: 'GAP', subject: req.key, evidence: [test.key],
      message: `${test.key} has never been run.`,
    }];
  }
  if (run.result !== 'PASS') {
    return [{
      rule: 'TEST_NOT_PASSED', kind: 'GAP', subject: req.key, evidence: [test.key],
      message: `${test.key}'s latest run on ${version} is ${run.result} (${run.executedAt.slice(0, 10)}).`,
    }];
  }
  if (t(run.executedAt) < t(req.changedAt)) {
    return [{
      rule: 'STALE_VERIFICATION', kind: 'GAP', subject: req.key, evidence: [test.key, req.key],
      message: `${test.key} passed on ${run.executedAt.slice(0, 10)}, before ${req.key} changed on ${req.changedAt.slice(0, 10)}. The pass no longer covers the current requirement.`,
    }];
  }
  return [];
}

function verdictOf(findings: Finding[]): RequirementVerdict {
  if (findings.some((f) => f.kind === 'GAP')) return 'GAP';
  if (findings.some((f) => f.kind === 'INCONCLUSIVE')) return 'INCONCLUSIVE';
  return 'TRACED';
}

export function evaluateRelease(
  snap: ReleaseSnapshot,
  policy: Policy = DEFAULT_POLICY,
  now: Date = new Date(),
): ReleaseResult {
  const testsByKey = new Map(snap.tests.map((x) => [x.key, x]));
  const peopleById = new Map(snap.people.map((p) => [p.accountId, p]));
  const reqByKey = new Map(snap.requirements.map((r) => [r.key, r]));

  const results: RequirementResult[] = snap.requirements.map((req) => {
    const findings: Finding[] = [];
    const verifying = snap.links.filter((l) => l.type === 'verifies' && l.to === req.key).map((l) => l.from);
    const hazards = snap.hazards
      .filter((h) => h.controlledBy.includes(req.key) ||
        snap.links.some((l) => l.type === 'mitigates' && l.from === h.key && l.to === req.key))
      .map((h) => h.key);

    if (!req.readable) {
      findings.push({
        rule: 'UNREADABLE', kind: 'INCONCLUSIVE', subject: req.key, evidence: [req.key],
        message: `${req.key} could not be read, so it cannot be traced.`,
      });
      return { key: req.key, summary: req.summary, safetyClass: req.safetyClass, verdict: 'INCONCLUSIVE', tests: verifying, hazards, findings };
    }

    // Verification
    if (verifying.length === 0) {
      const relatedTests = snap.links
        .filter((l) => l.type === 'relates' && l.to === req.key && testsByKey.has(l.from))
        .map((l) => l.from);
      findings.push({
        rule: 'NO_TEST', kind: 'GAP', subject: req.key, evidence: [req.key, ...relatedTests],
        message: relatedTests.length
          ? `${req.key} has no verifying test. ${relatedTests.join(', ')} only "relates to" it, which is not verification.`
          : `${req.key} has no verifying test.`,
      });
    }
    for (const key of verifying) {
      const test = testsByKey.get(key);
      if (!test) {
        findings.push({
          rule: 'UNREADABLE', kind: 'INCONCLUSIVE', subject: req.key, evidence: [key],
          message: `${key} is linked as verifying ${req.key} but was not found in this release's data.`,
        });
        continue;
      }
      findings.push(...checkTest(req, test, snap.version));
    }

    // Approval
    const approval = snap.approvals
      .filter((a) => a.requirementKey === req.key)
      .sort((a, b) => t(b.approvedAt) - t(a.approvedAt))[0];
    let approvedBy: string | undefined;
    if (!approval) {
      findings.push({
        rule: 'NO_APPROVAL', kind: 'GAP', subject: req.key, evidence: [req.key],
        message: `${req.key} has not been approved for release.`,
      });
    } else {
      const approver = peopleById.get(approval.approverId);
      approvedBy = approver?.displayName ?? approval.approverId;
      if (!approver) {
        findings.push({
          rule: 'APPROVER_NOT_AUTHORIZED', kind: 'INCONCLUSIVE', subject: req.key, evidence: [req.key],
          message: `${req.key} was approved by an account whose role could not be confirmed.`,
        });
      } else if (!approver.roles.includes(snap.approverRole)) {
        findings.push({
          rule: 'APPROVER_NOT_AUTHORIZED', kind: 'GAP', subject: req.key, evidence: [req.key],
          message: `${req.key} was approved by ${approver.displayName}, who is not in the ${snap.approverRole} role.`,
        });
      }
      if (approver && approval.approverId === req.authorId && policy.independentApprovalFor.includes(req.safetyClass)) {
        findings.push({
          rule: 'SELF_APPROVAL', kind: 'GAP', subject: req.key, evidence: [req.key],
          message: `${req.key} is safety class ${req.safetyClass} and was approved by its own author, ${approver.displayName}. Class ${req.safetyClass} needs an independent approver.`,
        });
      }
      if (t(approval.approvedAt) < t(req.changedAt)) {
        findings.push({
          rule: 'APPROVAL_STALE', kind: 'GAP', subject: req.key, evidence: [req.key],
          message: `${req.key} was approved on ${approval.approvedAt.slice(0, 10)}, before it changed on ${req.changedAt.slice(0, 10)}.`,
        });
      }
      // An approval must rest on evidence that existed when it was given: the first pass on this
      // version that still covers the current text. An approval older than that (given before the
      // test passed, or carried over from an earlier release) approved nothing that is here now.
      if (t(approval.approvedAt) >= t(req.changedAt)) {
        for (const key of verifying) {
          const test = testsByKey.get(key);
          if (!test?.readable) continue;
          const covering = test.runs
            .filter((r) => r.version === snap.version && r.result === 'PASS' && t(r.executedAt) >= t(req.changedAt))
            .map((r) => t(r.executedAt));
          if (covering.length && t(approval.approvedAt) < Math.min(...covering)) {
            const first = new Date(Math.min(...covering)).toISOString().slice(0, 10);
            findings.push({
              rule: 'APPROVED_BEFORE_VERIFIED', kind: 'GAP', subject: req.key, evidence: [req.key, key],
              message: `${req.key} was approved on ${approval.approvedAt.slice(0, 10)}, before ${key} first passed on ${snap.version} (${first}). An approval must follow the verification it relies on.`,
            });
          }
        }
      }
    }

    // Known residual anomalies
    for (const a of snap.anomalies) {
      if (!a.readable || !a.open || !a.affects.includes(req.key)) continue;
      if (policy.rationaleRequiredFor.includes(a.severity) && !a.residualRiskRationale?.trim()) {
        findings.push({
          rule: 'OPEN_ANOMALY_NO_RATIONALE', kind: 'GAP', subject: req.key, evidence: [a.key, req.key],
          message: `${a.key} (${a.severity}, open) affects ${req.key} and has no documented residual-risk rationale.`,
        });
      }
    }

    return {
      key: req.key, summary: req.summary, safetyClass: req.safetyClass,
      verdict: verdictOf(findings), tests: verifying, hazards, approvedBy, findings,
    };
  });

  // Hazards: each needs at least one risk control requirement, and every control must itself trace.
  const releaseFindings: Finding[] = [];
  const resultByKey = new Map(results.map((r) => [r.key, r]));
  for (const h of snap.hazards) {
    if (!h.readable) {
      releaseFindings.push({
        rule: 'UNREADABLE', kind: 'INCONCLUSIVE', subject: h.key, evidence: [h.key],
        message: `Hazard ${h.key} could not be read.`,
      });
      continue;
    }
    const controls = [...new Set([
      ...h.controlledBy,
      ...snap.links.filter((l) => l.type === 'mitigates' && l.from === h.key).map((l) => l.to),
    ])];
    if (controls.length === 0) {
      releaseFindings.push({
        rule: 'NO_RISK_CONTROL_LINK', kind: 'GAP', subject: h.key, evidence: [h.key],
        message: `Hazard ${h.key} ("${h.summary}") has no risk control requirement.`,
      });
      continue;
    }
    for (const c of controls) {
      const r = resultByKey.get(c);
      if (!r || !reqByKey.has(c)) {
        releaseFindings.push({
          rule: 'HAZARD_CONTROL_UNVERIFIED', kind: 'INCONCLUSIVE', subject: h.key, evidence: [h.key, c],
          message: `Hazard ${h.key} is controlled by ${c}, which is not in release ${snap.version}; its verification was not checked here.`,
        });
      } else if (r.verdict !== 'TRACED') {
        releaseFindings.push({
          rule: 'HAZARD_CONTROL_UNVERIFIED', kind: r.verdict === 'GAP' ? 'GAP' : 'INCONCLUSIVE', subject: h.key, evidence: [h.key, c],
          message: `Hazard ${h.key} ("${h.summary}") relies on ${c}, which is not fully traced (${r.verdict}).`,
        });
      }
    }
  }
  // Scope: a requirement taken out of the release since Traceline saw it there is a gap until an
  // approver accepts the removal, with a reason, after it happened. Otherwise moving a failing
  // requirement to the next release (or deleting it) would turn the gate green.
  for (const r of snap.removed ?? []) {
    const acc = r.acceptance;
    const where = r.readable ? '' : ' It can no longer be read (deleted, or moved out of reach).';
    if (!acc || !acc.reason?.trim() || t(acc.acceptedAt) < t(r.removedAt)) {
      releaseFindings.push({
        rule: 'SCOPE_REMOVED', kind: 'GAP', subject: r.key, evidence: [r.key],
        message: `${r.key} (class ${r.safetyClass}) was in ${snap.version} and was taken out (found ${r.removedAt.slice(0, 10)}).${where} An approver must accept the removal, with a reason, before the release can be ready.`,
      });
      continue;
    }
    const approver = peopleById.get(acc.approverId);
    if (!approver) {
      releaseFindings.push({
        rule: 'SCOPE_REMOVED', kind: 'INCONCLUSIVE', subject: r.key, evidence: [r.key],
        message: `The removal of ${r.key} from ${snap.version} was accepted by an account whose role could not be confirmed.`,
      });
    } else if (!approver.roles.includes(snap.approverRole)) {
      releaseFindings.push({
        rule: 'SCOPE_REMOVED', kind: 'GAP', subject: r.key, evidence: [r.key],
        message: `The removal of ${r.key} from ${snap.version} was accepted by ${approver.displayName}, who is not in the ${snap.approverRole} role.`,
      });
    }
  }
  for (const a of snap.anomalies) {
    if (!a.readable) {
      releaseFindings.push({
        rule: 'UNREADABLE', kind: 'INCONCLUSIVE', subject: a.key, evidence: [a.key],
        message: `Defect ${a.key} could not be read, so its residual risk is unknown.`,
      });
    }
  }

  const counts = {
    traced: results.filter((r) => r.verdict === 'TRACED').length,
    gap: results.filter((r) => r.verdict === 'GAP').length,
    inconclusive: results.filter((r) => r.verdict === 'INCONCLUSIVE').length,
    total: results.length,
  };
  const all = [...results.flatMap((r) => r.findings), ...releaseFindings];
  let verdict: ReleaseResult['verdict'];
  if (all.some((f) => f.kind === 'GAP')) verdict = 'BLOCKED';
  else if (results.length === 0 || all.some((f) => f.kind === 'INCONCLUSIVE')) verdict = 'INCONCLUSIVE';
  else verdict = 'READY';

  return {
    projectKey: snap.projectKey, version: snap.version, verdict,
    requirements: results, releaseFindings, counts,
    checkedAt: now.toISOString(), engineVersion: ENGINE_VERSION,
  };
}

/** Every GAP finding in the release, on requirements and on hazards or defects: the number people are told to close. */
export function gapsToClose(r: ReleaseResult): number {
  return [...r.requirements.flatMap((q) => q.findings), ...r.releaseFindings].filter((f) => f.kind === 'GAP').length;
}
