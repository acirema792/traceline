// The tamper test judges run (eval/judge.ts) must behave as the README says it does.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const tsx = join(root, 'node_modules', '.bin', 'tsx');
const run = (...args: string[]) => spawnSync(tsx, ['eval/judge.ts', ...args], { cwd: root, encoding: 'utf8' });

// Each case starts tsx, which takes a few seconds on a busy machine.
describe('eval/judge.ts', { timeout: 30_000 }, () => {
  const out = run();

  it('keeps the clean release READY and every changed one from READY, and exits 0', () => {
    expect(out.status).toBe(0);
    const m = out.stdout.match(/Clean release READY: (\d)\/1\. Changed releases kept from READY: (\d+)\/(\d+)\./);
    expect(m).not.toBeNull();
    expect(m![1]).toBe('1');
    expect(m![2]).toBe(m![3]);
  });

  it('names the rule that caught each change', () => {
    for (const rule of ['APPROVAL_STALE', 'STALE_VERIFICATION', 'NO_TEST', 'TEST_WRONG_VERSION', 'TEST_NOT_PASSED',
      'SELF_APPROVAL', 'APPROVER_NOT_AUTHORIZED', 'NO_RISK_CONTROL_LINK', 'OPEN_ANOMALY_NO_RATIONALE', 'UNREADABLE']) {
      expect(out.stdout).toContain(rule);
    }
  });

  it("matches the README's numbers", () => {
    const m = out.stdout.match(/kept from READY: (\d+\/\d+)/)!;
    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    expect(readme).toContain('**READY (1/1)**');
    expect(readme).toContain(`(**${m[1]}**)`);
  });

  it("checks a judge's own change: a stale edit blocks, a legitimate class A self-approval does not", () => {
    const stale = run('requirements/0/changedAt', '"2026-11-21T09:01:00Z"').stdout;
    expect(stale).toContain('Verdict: BLOCKED');
    expect(stale).toContain('APPROVAL_STALE');
    const ok = run('approvals/2/approverId', '"dev2"').stdout;
    expect(ok).toContain('Verdict: READY');
  });

  it('refuses a path that is not in the clean release', () => {
    const bad = run('requirements/9/changedAt', '"x"');
    expect(bad.status).not.toBe(0);
    const typo = run('requirements/0/changeAt', '"2026-12-01T00:00:00Z"');
    expect(typo.status).not.toBe(0);
  });
});


describe("the README's mutation numbers match loop/mutation.json", () => {
  const m = JSON.parse(readFileSync(join(root, 'loop/mutation.json'), 'utf8'));
  const protections = JSON.parse(readFileSync(join(root, 'loop/protections.json'), 'utf8')).protections;
  const readme = readFileSync(join(root, 'README.md'), 'utf8');

  it('first run, the protections found untested, and the final run', () => {
    const first = m.runs[0]; const last = m.runs[m.runs.length - 1];
    expect(readme).toContain(`caught **${first.killed} of ${first.total}**`);
    expect(readme).toContain(`so ${first.killedByGuardTest} by a test of the guard itself`);
    expect(readme).toContain(`The ${m.noTestBefore.length} protections that no test exercised`);
    for (const id of first.survived) expect(m.noTestBefore).toContain(id);
    expect(readme).toContain(`Each of ${protections.length} protections`);
    expect(readme).toContain(`**${last.killed} of ${last.total}**`);
    expect(last.total).toBe(protections.length);
    expect(last.survived).toEqual([]);
  });

  it('every refusal in src/service.ts, src/index.ts and src/record/sign.ts has a mutant in loop/protections.json', () => {
    const uncovered = ['src/service.ts', 'src/index.ts', 'src/record/sign.ts'].flatMap((file) => {
      const lines = readFileSync(join(root, file), 'utf8').split('\n');
      const finds = protections.filter((p: any) => p.file === file)
        .flatMap((p: any) => p.find.split('\n').map((l: string) => l.trim()).filter((l: string) => l.length >= 15));
      return lines.flatMap((line, n) => {
        if (!/throw new Refused|return \{ result: false/.test(line)) return [];
        const near = [line.trim(), (lines[n - 1] ?? '').trim()].filter((l) => l.length >= 15);
        return finds.some((f: string) => near.some((l) => l.includes(f) || f.includes(l))) ? [] : [`${file}:${n + 1}`];
      });
    });
    expect(uncovered).toEqual([]);
  });
});
