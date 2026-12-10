// SAMPLE DATA. GlucoDose is a fictional insulin bolus calculator app; every
// person, issue and date here is invented for the demo.
//
// The reference scenario: every Jira issue in release 2.4.0 is Done and every
// requirement has a test linked to it, so a status check and a link check both
// say "ready". Only a full trace finds what is wrong. The expected verdict for
// each requirement is written down in EXPECTED below, before any run.

import type { ReleaseSnapshot, RequirementVerdict, RuleId } from '../engine/types';

const MAYA = 'sample-maya';     // developer
const PRIYA = 'sample-priya';   // developer and Quality reviewer
const DANIEL = 'sample-daniel'; // Quality
const SAM = 'sample-sam';       // product owner

const V = '2.4.0';
const pass = (executedAt: string, version = V) => ({ version, result: 'PASS' as const, executedAt });

export const GLUCODOSE: ReleaseSnapshot = {
  projectKey: 'GLU',
  version: V,
  approverRole: 'Quality',
  people: [
    { accountId: MAYA, displayName: 'Maya Okafor', roles: ['Developers'] },
    { accountId: PRIYA, displayName: 'Priya Nair', roles: ['Developers', 'Quality'] },
    { accountId: DANIEL, displayName: 'Daniel Reyes', roles: ['Quality'] },
    { accountId: SAM, displayName: 'Sam Lee', roles: ['Product'] },
  ],
  requirements: [
    { key: 'GLU-101', summary: 'Bolus dose = carbs / ICR + (BG - target) / ISF', safetyClass: 'C', changedAt: '2026-11-18T10:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-102', summary: 'Round each suggested dose DOWN to the pen increment (0.5 U)', safetyClass: 'C', changedAt: '2026-12-03T15:20:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-103', summary: 'Cap a single suggested bolus at the clinician-set maximum (default 25 U)', safetyClass: 'C', changedAt: '2026-11-12T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-104', summary: 'Subtract insulin on board from every suggestion', safetyClass: 'C', changedAt: '2026-11-05T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-105', summary: 'Below 70 mg/dL, show a low-glucose warning and suggest no bolus', safetyClass: 'C', changedAt: '2026-11-20T11:00:00Z', authorId: PRIYA, status: 'Done', readable: true },
    { key: 'GLU-106', summary: 'Show glucose in mg/dL or mmol/L as set, never mixed on one screen', safetyClass: 'B', changedAt: '2026-11-10T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-107', summary: 'Export the logbook as PDF', safetyClass: 'A', changedAt: '2026-11-14T09:00:00Z', authorId: PRIYA, status: 'Done', readable: true },
    { key: 'GLU-108', summary: 'Dark mode', safetyClass: 'A', changedAt: '2026-11-15T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-109', summary: 'Flag any CGM reading older than 15 minutes as stale', safetyClass: 'B', changedAt: '2026-11-08T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-110', summary: 'Remind the user about a missed mealtime bolus', safetyClass: 'B', changedAt: '2026-11-09T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-111', summary: 'Record every confirmed dose in a tamper-evident audit log', safetyClass: 'B', changedAt: '2026-11-11T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
    { key: 'GLU-112', summary: 'Spanish translation of all dosing screens', safetyClass: 'A', changedAt: '2026-11-16T09:00:00Z', authorId: MAYA, status: 'Done', readable: true },
  ],
  tests: [
    { key: 'GLU-201', summary: 'Bolus formula: 40 dosing vectors', runs: [pass('2026-12-04T10:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-202', summary: 'Dose rounding to pen increment', runs: [pass('2026-11-28T10:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-203', summary: 'Max bolus cap, default and clinician-set', runs: [pass('2026-12-04T11:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-204', summary: 'Insulin on board subtraction', runs: [pass('2026-10-20T10:00:00Z', '2.3.0')], status: 'Done', readable: true },
    { key: 'GLU-205', summary: 'Hypoglycemia lockout at 69, 70 and 71 mg/dL', runs: [pass('2026-12-04T12:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-206', summary: 'Unit display in both unit settings', runs: [pass('2026-12-04T13:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-207', summary: 'Logbook PDF export', runs: [pass('2026-12-04T14:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-208', summary: 'Visual check of dark theme', runs: [pass('2026-12-04T15:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-209', summary: 'Stale CGM reading flag at 14, 15 and 16 minutes', runs: [pass('2026-12-05T10:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-210', summary: 'Missed bolus reminder', runs: [pass('2026-12-05T11:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-211', summary: 'Audit log entries and hash chain', runs: [pass('2026-12-05T12:00:00Z')], status: 'Done', readable: true },
    { key: 'GLU-212', summary: 'Spanish strings on dosing screens', runs: [{ version: V, result: 'FAIL', executedAt: '2026-12-01T10:00:00Z' }, pass('2026-12-05T13:00:00Z')], status: 'Done', readable: true },
  ],
  hazards: [
    { key: 'GLU-401', summary: 'Overdose from a rounding error', controlledBy: ['GLU-102', 'GLU-103'], readable: true },
    { key: 'GLU-402', summary: 'Bolus suggested during hypoglycemia', controlledBy: ['GLU-105'], readable: true },
    { key: 'GLU-403', summary: 'Stacked boluses when insulin on board is ignored', controlledBy: ['GLU-104'], readable: true },
    { key: 'GLU-404', summary: 'Dose decided on stale CGM data', controlledBy: ['GLU-109'], readable: true },
    { key: 'GLU-405', summary: 'Wrong units read as the other unit', controlledBy: ['GLU-106'], readable: true },
    { key: 'GLU-406', summary: 'Dose history lost after reinstall', controlledBy: [], readable: true },
  ],
  links: [
    ...['101', '102', '103', '104', '105', '106', '107', '109', '110', '111', '112']
      .map((n) => ({ from: `GLU-2${n.slice(1)}`, to: `GLU-${n}`, type: 'verifies' as const })),
    // Dark mode's test was linked with the wrong link type.
    { from: 'GLU-208', to: 'GLU-108', type: 'relates' as const },
  ],
  approvals: [
    { requirementKey: 'GLU-101', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
    // Approved before the rounding rule changed on Dec 3.
    { requirementKey: 'GLU-102', approverId: DANIEL, approvedAt: '2026-11-29T16:00:00Z' },
    { requirementKey: 'GLU-103', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
    { requirementKey: 'GLU-104', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
    // Priya is in Quality, but she wrote GLU-105, a class C requirement.
    { requirementKey: 'GLU-105', approverId: PRIYA, approvedAt: '2026-12-05T16:00:00Z' },
    { requirementKey: 'GLU-106', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
    // Same author and approver, but class A: allowed by policy.
    { requirementKey: 'GLU-107', approverId: PRIYA, approvedAt: '2026-12-05T16:00:00Z' },
    { requirementKey: 'GLU-108', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
    { requirementKey: 'GLU-109', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
    { requirementKey: 'GLU-110', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
    // Product owner, not Quality.
    { requirementKey: 'GLU-111', approverId: SAM, approvedAt: '2026-12-05T16:00:00Z' },
    { requirementKey: 'GLU-112', approverId: DANIEL, approvedAt: '2026-12-05T16:00:00Z' },
  ],
  anomalies: [
    { key: 'GLU-301', summary: 'Stale flag not shown after the phone wakes from sleep', severity: 'Major', open: true, affects: ['GLU-109'], readable: true },
    { key: 'GLU-302', summary: 'Reminder text truncated on small screens', severity: 'Minor', open: true, affects: ['GLU-110'], readable: true },
    { key: 'GLU-303', summary: 'Reminder fires twice after a time-zone change', severity: 'Major', open: true, affects: ['GLU-110'], residualRiskRationale: 'Duplicate reminder only; no dose is suggested or changed. Reviewed by Daniel Reyes, 2026-12-05.', readable: true },
    { key: 'GLU-304', summary: 'Rounding used nearest instead of down', severity: 'Critical', open: false, affects: ['GLU-102'], readable: true },
  ],
};

/** Written before the first run. Rules listed are the ones that must fire. */
export const EXPECTED: {
  release: 'BLOCKED';
  requirements: Record<string, { verdict: RequirementVerdict; rules: RuleId[] }>;
  hazards: Record<string, RuleId[]>;
} = {
  release: 'BLOCKED',
  requirements: {
    'GLU-101': { verdict: 'TRACED', rules: [] },
    'GLU-102': { verdict: 'GAP', rules: ['STALE_VERIFICATION', 'APPROVAL_STALE'] },
    'GLU-103': { verdict: 'TRACED', rules: [] },
    'GLU-104': { verdict: 'GAP', rules: ['TEST_WRONG_VERSION'] },
    'GLU-105': { verdict: 'GAP', rules: ['SELF_APPROVAL'] },
    'GLU-106': { verdict: 'TRACED', rules: [] },
    'GLU-107': { verdict: 'TRACED', rules: [] },
    'GLU-108': { verdict: 'GAP', rules: ['NO_TEST'] },
    'GLU-109': { verdict: 'GAP', rules: ['OPEN_ANOMALY_NO_RATIONALE'] },
    'GLU-110': { verdict: 'TRACED', rules: [] },
    'GLU-111': { verdict: 'GAP', rules: ['APPROVER_NOT_AUTHORIZED'] },
    'GLU-112': { verdict: 'TRACED', rules: [] },
  },
  hazards: {
    'GLU-401': ['HAZARD_CONTROL_UNVERIFIED'],
    'GLU-402': ['HAZARD_CONTROL_UNVERIFIED'],
    'GLU-403': ['HAZARD_CONTROL_UNVERIFIED'],
    'GLU-404': ['HAZARD_CONTROL_UNVERIFIED'],
    'GLU-405': [],
    'GLU-406': ['NO_RISK_CONTROL_LINK'],
  },
};
