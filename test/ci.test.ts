import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { beforeEach, describe, expect, it } from 'vitest';
import { adfText, parseJunit, parseResultComment, recordResultComment, resultCommentText, resultsByIssue } from '../src/ci';
import { seedSample } from '../src/jira/seed';
import { keys, type JiraFetch, type TestRecord } from '../src/jira/ports';
import { checkRelease } from '../src/service';
import { FakeJira, MemStore } from './fake-jira';

const JUNIT = readFileSync('eval/ci/glucodose-junit.xml', 'utf8');

describe('reading a CI report (offline)', () => {
  it('JUnit cases: a failure or error fails, skipped did not run, everything else passed', () => {
    const cases = parseJunit(JUNIT);
    expect(cases.map((c) => c.result)).toEqual(['PASS', 'PASS', 'FAIL', 'SKIPPED', 'PASS', 'PASS']);
    expect(cases[4].name).toBe('GLU-14 units shown as U & mg/dL');
    expect(parseJunit('<testsuite><testcase name="GLU-9 a"><error message="boom"/></testcase></testsuite>')[0].result).toBe('FAIL');
    // A <testcase> inside a comment or CDATA is not a test case.
    expect(parseJunit('<!-- <testcase name="GLU-1"/> --><x><![CDATA[<testcase name="GLU-2"/>]]></x>')).toEqual([]);
    // A comment marker inside CDATA output must not hide the failing case after it (verifier S2-c).
    const snap = '<testcase name="GLU-16 a"/><testcase name="snap"><system-out><![CDATA[<html><!-- header]]></system-out></testcase>'
      + '<testcase name="GLU-16 b"><failure/></testcase><!-- end -->';
    expect(Object.fromEntries(resultsByIssue(parseJunit(snap), 'GLU').results)).toEqual({ 'GLU-16': 'FAIL' });
    // ">" inside an attribute value is legal XML (verifier S3).
    expect(parseJunit('<testcase name="GLU-16 dose > max"><failure/></testcase>')).toEqual([{ name: 'GLU-16 dose > max', classname: '', result: 'FAIL' }]);
  });

  it('groups by issue key: any failing case fails the test; skipped cases count for nothing; other projects are ignored', () => {
    const { results, unmatched } = resultsByIssue(parseJunit(JUNIT), 'GLU');
    expect(Object.fromEntries(results)).toEqual({ 'GLU-13': 'PASS', 'GLU-16': 'FAIL', 'GLU-14': 'PASS' });
    expect(unmatched).toEqual(['ui.smoke app starts']);
    const other = resultsByIssue(parseJunit('<testcase name="GLUX-13 and XGLU-14 and GLU-15"/>'), 'GLU');
    expect([...other.results.keys()]).toEqual(['GLU-15']);
    // A fail later in the report is not overwritten by a later pass, and vice versa.
    const mixed = resultsByIssue(parseJunit('<testcase name="GLU-1 a"><failure/></testcase><testcase name="GLU-1 b"/>'), 'GLU');
    expect(mixed.results.get('GLU-1')).toBe('FAIL');
  });

  it('the result line round-trips, inside a longer comment; nothing else counts as one', () => {
    const r = { result: 'FAIL' as const, version: '2.4.0', build: '1843', commit: '9f3c2e1' };
    expect(parseResultComment(`CI run\n${resultCommentText(r)}\nsee logs`)).toEqual(r);
    expect(parseResultComment('Traceline result: PASS on 2.4.0')).toEqual({ result: 'PASS', version: '2.4.0' });
    expect(parseResultComment('I think the Traceline result: PASS on 2.4.0 is fine')).toBeUndefined();
    // Quoting a result line inside a sentence is not reporting one (C09).
    expect(parseResultComment('Not a Traceline result: PASS on 2.4.0')).toBeUndefined();
    expect(parseResultComment('> Traceline result: PASS on 2.4.0')).toBeUndefined();
    expect(parseResultComment('Traceline result: MAYBE on 2.4.0')).toBeUndefined();
    // A build or commit that is not a plain token is dropped, not stored.
    expect(parseResultComment('Traceline result: PASS on 2.4.0 (build <b>x</b>, commit ab12)')).toEqual({ result: 'PASS', version: '2.4.0', commit: 'ab12' });
  });

  it('reads the text of a Jira comment body (Atlassian Document Format)', () => {
    const body = { type: 'doc', version: 1, content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Nightly' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Traceline result: ' }, { type: 'text', text: 'PASS on 2.4.0', marks: [{ type: 'strong' }] }] },
    ] };
    expect(parseResultComment(adfText(body))).toEqual({ result: 'PASS', version: '2.4.0' });
  });

  it('the CI script turns the report into one comment per test issue (dry run, no Jira)', () => {
    const out = execFileSync('npx', ['tsx', 'scripts/junit-to-jira.ts', 'eval/ci/glucodose-junit.xml', '--project', 'GLU', '--version', '2.4.0', '--build', '1843', '--dry-run'], { encoding: 'utf8' });
    expect(out).toContain('GLU-16: Traceline result: FAIL on 2.4.0 (build 1843)');
    expect(out).toContain('GLU-13: Traceline result: PASS on 2.4.0 (build 1843)');
    expect(out).not.toContain('GLU-21');
  }, 30_000);
});

describe('a named tester\'s result comment records a run (the comment trigger)', () => {
  let jira: FakeJira; let store: MemStore; let keyMap: Record<string, string>;
  /** Comments Jira holds, by id: the trigger re-reads them, so the event payload proves nothing. */
  let comments: Map<string, { issueKey: string; author: string; text: string; created: string; updated?: string; body?: any }>;
  /** Accounts Jira lets edit tests (EDIT_ISSUES), answered by the permission search. */
  let editors: Set<string>;
  /** When false, the wrapper serves any comment id under any issue (to show the app checks it itself). */
  let strictIssue = true;
  const clock = new Date('2026-12-12T08:00:00Z');
  const withComments: () => JiraFetch = () => async (path, init) => {
    const m = path.match(/^\/rest\/api\/3\/issue\/([A-Z0-9_]+-\d+)\/comment\/(\d+)$/);
    if (m) {
      const c = comments.get(m[2]);
      if (!c || (strictIssue && c.issueKey !== m[1])) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
      const body = c.body ?? { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: c.text }] }] };
      const self = `https://example.atlassian.net/rest/api/3/issue/${jira.issues.get(c.issueKey)!.id}/comment/${m[2]}`;
      return { ok: true, status: 200, json: async () => ({ id: m[2], self, author: { accountId: c.author }, body, created: c.created, updated: c.updated ?? c.created }), text: async () => '' };
    }
    const p = path.match(/^\/rest\/api\/3\/user\/permission\/search\?accountId=([^&]+)&issueKey=([^&]+)&permissions=EDIT_ISSUES$/);
    if (p) {
      const id = decodeURIComponent(p[1]);
      return { ok: true, status: 200, json: async () => (editors.has(id) ? [{ accountId: id }] : []), text: async () => '' };
    }
    return jira.appFetch(path, init);
  };
  const appDeps = () => ({ jira: withComments(), store, now: () => clock });
  const userDeps = () => ({ jira: jira.fetch, store, now: () => clock, userJira: jira.fetch, appJira: jira.appFetch });
  let nextId = 100;
  const comment = (issueKey: string, author: string, text: string, extra: { updated?: string; body?: any } = {}) => {
    const id = String(nextId++);
    comments.set(id, { issueKey, author, text, created: '2026-12-12T07:59:30.000+0000', ...extra });
    return { issue: { key: issueKey }, comment: { id } };
  };
  const runsOf = async (key: string) => {
    const issue = jira.issues.get(key)!;
    return (await store.get<TestRecord>(keys.test(issue.id)))?.runs ?? [];
  };

  beforeEach(async () => {
    jira = new FakeJira(); store = new MemStore(); comments = new Map(); editors = new Set(['me', 'someone-else']); strictIssue = true;
    ({ keyMap } = await seedSample(jira.appFetch, store, 'me'));
  });

  it('records the run as the commenter, at the time Jira gave the comment, with build and commit; the gate reflects it', async () => {
    const test = keyMap['GLU-201']; // verifies GLU-101, fully traced in the sample
    const before = (await checkRelease(userDeps(), 'GLU', '2.4.0')).result;
    expect(before.requirements.find((r) => r.key === keyMap['GLU-101'])!.verdict).toBe('TRACED');

    const out = await recordResultComment(appDeps(), comment(test, 'me', 'Traceline result: FAIL on 2.4.0 (build 1843, commit 9f3c2e1)'));
    expect(out).toEqual({ recorded: true, key: test, run: { result: 'FAIL', version: '2.4.0', build: '1843', commit: '9f3c2e1' } });
    const last = (await runsOf(test)).at(-1)!;
    expect(last).toMatchObject({ version: '2.4.0', result: 'FAIL', recordedBy: 'me', source: 'ci', build: '1843', commit: '9f3c2e1', executedAt: '2026-12-12T07:59:30.000Z' });

    const after = (await checkRelease(userDeps(), 'GLU', '2.4.0')).result;
    const req = after.requirements.find((r) => r.key === keyMap['GLU-101'])!;
    expect(req.verdict).toBe('GAP');
    expect(req.findings.map((f) => f.rule)).toContain('TEST_NOT_PASSED');
  });

  it('refuses a comment by someone who is not a named tester, and records nothing', async () => {
    const test = keyMap['GLU-201'];
    const n = (await runsOf(test)).length;
    expect(await recordResultComment(appDeps(), comment(test, 'someone-else', 'Traceline result: PASS on 2.4.0')))
      .toEqual({ recorded: false, reason: 'author is not a named tester' });
    expect((await runsOf(test)).length).toBe(n);
  });

  it('trusts Jira\'s copy of the comment, not the event: a forged event body or author changes nothing', async () => {
    const test = keyMap['GLU-201'];
    const ev: any = comment(test, 'someone-else', 'Traceline result: PASS on 2.4.0');
    ev.comment.author = { accountId: 'me' };
    ev.comment.body = 'Traceline result: PASS on 2.4.0';
    expect((await recordResultComment(appDeps(), ev)).recorded).toBe(false);
    // A comment id that belongs to another issue is not read as this one's.
    const other = comment(keyMap['GLU-202'], 'me', 'Traceline result: PASS on 2.4.0');
    expect(await recordResultComment(appDeps(), { issue: { key: test }, comment: other.comment }))
      .toMatchObject({ recorded: false, reason: expect.stringMatching(/not readable/) });
  });

  it('refuses a comment on an issue that is not a test, or on a version the project does not have', async () => {
    expect(await recordResultComment(appDeps(), comment(keyMap['GLU-101'], 'me', 'Traceline result: PASS on 2.4.0')))
      .toEqual({ recorded: false, reason: 'not marked as a test' });
    expect(await recordResultComment(appDeps(), comment(keyMap['GLU-201'], 'me', 'Traceline result: PASS on 9.9.9')))
      .toEqual({ recorded: false, reason: 'no version 9.9.9' });
  });

  it('one comment is one run, even if Forge delivers the event twice; ordinary comments are ignored', async () => {
    const test = keyMap['GLU-201'];
    const n = (await runsOf(test)).length;
    const ev = comment(test, 'me', 'Traceline result: PASS on 2.4.0 (build 7)');
    await recordResultComment(appDeps(), ev);
    expect(await recordResultComment(appDeps(), ev)).toEqual({ recorded: false, reason: 'already recorded' });
    expect(await recordResultComment(appDeps(), comment(test, 'me', 'Looks good to me'))).toEqual({ recorded: false, reason: 'no result line' });
    expect((await runsOf(test)).length).toBe(n + 1);
  });

  it('an old comment edited into a result line records nothing: it would date the run in the past (verifier S2-a)', async () => {
    const test = keyMap['GLU-201'];
    const n = (await runsOf(test)).length;
    const ev = comment(test, 'me', 'Traceline result: PASS on 2.4.0', { updated: '2026-12-12T09:00:00.000+0000' });
    expect(await recordResultComment(appDeps(), ev)).toEqual({ recorded: false, reason: 'edited comment' });
    expect((await runsOf(test)).length).toBe(n);
  });

  it('a result line quoted or pasted in a code block is not a report (verifier S2-b)', async () => {
    const test = keyMap['GLU-201'];
    const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const quoted = { type: 'doc', version: 1, content: [para('Still failing, unlike yesterday:'), { type: 'blockquote', content: [para('Traceline result: PASS on 2.4.0 (build 7)')] }] };
    const code = { type: 'doc', version: 1, content: [{ type: 'codeBlock', content: [{ type: 'text', text: 'Traceline result: PASS on 2.4.0' }] }] };
    expect(await recordResultComment(appDeps(), comment(test, 'me', '', { body: quoted }))).toEqual({ recorded: false, reason: 'no result line' });
    expect(await recordResultComment(appDeps(), comment(test, 'me', '', { body: code }))).toEqual({ recorded: false, reason: 'no result line' });
  });

  it('two result lines in one comment are ambiguous and record nothing (verifier S3)', async () => {
    expect(parseResultComment('Traceline result: PASS on 2.4.0\nTraceline result: FAIL on 2.4.0')).toBeUndefined();
    // A malformed FAIL line next to a good PASS line doesn't leave the PASS standing (C16).
    expect(parseResultComment('Traceline result: PASS on 2.4.0\nTraceline result: FAIL on 2.4.0 - see log')).toBeUndefined();
    expect(parseResultComment('Traceline result: FAIL\nTraceline result: PASS on 2.4.0')).toBeUndefined();
    // A whole result line written as inline code is pasted, not reported (C17).
    expect(parseResultComment(adfText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Traceline result: PASS on 2.4.0', marks: [{ type: 'code' }] }] }] }))).toBeUndefined();
  });

  it('checks for itself that the comment is on this issue, even if Jira served it (verifier S3)', async () => {
    strictIssue = false;
    const other = comment(keyMap['GLU-202'], 'me', 'Traceline result: PASS on 2.4.0');
    expect(await recordResultComment(appDeps(), { issue: { key: keyMap['GLU-201'] }, comment: other.comment }))
      .toEqual({ recorded: false, reason: 'comment is not on this issue' });
  });

  it('as in the panel, a named tester who cannot edit the test cannot record its result (verifier S3)', async () => {
    editors.delete('me');
    expect(await recordResultComment(appDeps(), comment(keyMap['GLU-201'], 'me', 'Traceline result: PASS on 2.4.0')))
      .toEqual({ recorded: false, reason: 'author cannot edit the test' });
  });

  it('ignores events that are not comment events', async () => {
    expect((await recordResultComment(appDeps(), { issue: { key: 'GLU-1' } })).recorded).toBe(false);
    expect((await recordResultComment(appDeps(), { issue: { key: 'not a key' }, comment: { id: '1' } })).recorded).toBe(false);
  });
});
