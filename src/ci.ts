// Test results from CI, through Jira itself. A pipeline's Jira account, named as a tester in
// Traceline's settings, comments on the test issue:
//
//   Traceline result: FAIL on 2.4.0 (build 1843, commit 9f3c2e1)
//
// Traceline's comment trigger records that run against the commenter. Jira says who wrote the
// comment, the comment stays on the issue as the record of the result, and no data leaves
// Atlassian. scripts/junit-to-jira.ts turns a JUnit XML report into these comments.
import { keys, ProjectConfig, TestRecord } from './jira/ports';
import { loadConfig, roleFor, searchAll } from './jira/snapshot';
import { Deps } from './service';

export type CaseResult = 'PASS' | 'FAIL' | 'SKIPPED';
export interface JunitCase { name: string; classname: string; result: CaseResult }
export interface ResultComment { result: 'PASS' | 'FAIL' | 'BLOCKED'; version: string; build?: string; commit?: string }
export type CommentOutcome = { recorded: true; key: string; run: ResultComment } | { recorded: false; reason: string };

const MAX_CASES = 5000;

const decode = (s: string) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&amp;/g, '&');

const attr = (tag: string, name: string) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)')`));
  return m ? decode(m[2] ?? m[3] ?? '') : '';
};

/**
 * Reads the test cases out of JUnit XML (written by Jest, Vitest, pytest, JUnit, Maven, Gradle, Go
 * and most CI runners). A case with <failure> or <error> failed; one with <skipped> did not run.
 */
export function parseJunit(xml: string): JunitCase[] {
  // One pass, leftmost first: a "<!--" inside CDATA output (an HTML snapshot) must not swallow the
  // test cases after it, and a CDATA marker inside a comment must not either.
  const body = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, '');
  const cases: JunitCase[] = [];
  // Attribute values may contain ">" (legal XML), so step over quoted values.
  const re = /<testcase\b((?:[^>"']|"[^"]*"|'[^']*')*?)(\/>|>([\s\S]*?)<\/testcase\s*>)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body))) {
    if (cases.length >= MAX_CASES) throw new Error(`More than ${MAX_CASES} test cases.`);
    const inner = m[3] ?? '';
    const result: CaseResult = /<(failure|error)\b/.test(inner) ? 'FAIL' : /<skipped\b/.test(inner) ? 'SKIPPED' : 'PASS';
    cases.push({ name: attr(m[1], 'name'), classname: attr(m[1], 'classname'), result });
  }
  return cases;
}

/**
 * Groups JUnit cases by the test issue keys of one project named in them. A test with any failing
 * case fails; skipped cases count for nothing. Cases that name no issue are listed apart.
 */
export function resultsByIssue(cases: JunitCase[], projectKey: string): { results: Map<string, 'PASS' | 'FAIL'>; unmatched: string[] } {
  if (!/^[A-Z][A-Z0-9_]{1,9}$/.test(projectKey)) throw new Error(`"${projectKey}" is not a Jira project key.`);
  const keyRe = new RegExp(`\\b${projectKey}-\\d+\\b`, 'g');
  const results = new Map<string, 'PASS' | 'FAIL'>();
  const unmatched: string[] = [];
  for (const c of cases) {
    const label = `${c.classname} ${c.name}`.trim();
    const found = [...new Set(label.match(keyRe) ?? [])];
    if (found.length === 0) { unmatched.push(label); continue; }
    if (c.result === 'SKIPPED') continue;
    for (const k of found) results.set(k, results.get(k) === 'FAIL' || c.result === 'FAIL' ? 'FAIL' : 'PASS');
  }
  return { results, unmatched };
}

export function resultCommentText(r: ResultComment): string {
  const extra = [r.build && `build ${r.build}`, r.commit && `commit ${r.commit}`].filter(Boolean).join(', ');
  return `Traceline result: ${r.result} on ${r.version}${extra ? ` (${extra})` : ''}`;
}

const TOKEN = /^[\w.\-/+#:]{1,80}$/;

/** The result line, if the text has one. Anything else in the comment is ignored. */
export function parseResultComment(text: string): ResultComment | undefined {
  const all = [...text.matchAll(/^[ \t]*Traceline result:[ \t]*(PASS|FAIL|BLOCKED)[ \t]+on[ \t]+(\S{1,100}?)[ \t]*(?:\(([^)\n]*)\))?[ \t]*$/gim)];
  // Two result lines in one comment are ambiguous: record neither. Count every line that starts
  // like one, well-formed or not, so a malformed FAIL line can't leave a PASS line standing.
  const starts = text.match(/^[ \t]*Traceline result:/gim)?.length ?? 0;
  if (all.length !== 1 || starts !== 1) return undefined;
  const m = all[0];
  const out: ResultComment = { result: m[1].toUpperCase() as ResultComment['result'], version: m[2] };
  for (const part of (m[3] ?? '').split(',')) {
    const [k, v] = part.trim().split(/\s+/, 2);
    if (v && TOKEN.test(v) && (k === 'build' || k === 'commit')) out[k] = v.slice(0, k === 'commit' ? 64 : 80);
  }
  return out;
}

/** Plain text of an Atlassian Document Format body (or a plain string). */
export function adfText(node: any): string {
  if (typeof node === 'string') return node;
  if (!node || typeof node !== 'object') return '';
  if (node.type === 'text') return (node.marks ?? []).some((m: any) => m?.type === 'code') ? '' : String(node.text ?? '');
  if (node.type === 'hardBreak') return '\n';
  // Quoting or pasting a result line is not reporting one.
  if (node.type === 'blockquote' || node.type === 'codeBlock') return '\n';
  const inner = (Array.isArray(node.content) ? node.content : []).map(adfText).join('');
  return ['paragraph', 'heading', 'listItem'].includes(node.type) ? `${inner}\n` : inner;
}

/**
 * Comment trigger: records the run a result comment states. Runs as the app, so it re-reads the
 * comment from Jira and trusts only Jira's word for who wrote it. Refuses (records nothing) unless
 * the author is a tester named for the project, the issue is a test, and the version exists.
 */
export async function recordResultComment(deps: Deps, event: any): Promise<CommentOutcome> {
  const issueKey = String(event?.issue?.key ?? '');
  const commentId = String(event?.comment?.id ?? '');
  if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(issueKey) || !/^\d{1,20}$/.test(commentId)) return { recorded: false, reason: 'not a comment event' };
  const res = await deps.jira(`/rest/api/3/issue/${issueKey}/comment/${commentId}`);
  if (!res.ok) return { recorded: false, reason: `comment not readable (${res.status})` };
  const comment = await res.json();
  const run = parseResultComment(adfText(comment?.body));
  if (!run) return { recorded: false, reason: 'no result line' };
  const author = String(comment?.author?.accountId ?? '');
  // The event also fires on edits. A result counts only as first written: an old comment edited
  // into a result line would otherwise date a new run in the past.
  const created = Date.parse(String(comment?.created ?? ''));
  const updated = Date.parse(String(comment?.updated ?? comment?.created ?? ''));
  if (Number.isNaN(created) || Number.isNaN(updated) || updated - created > 2000) return { recorded: false, reason: 'edited comment' };

  const [issue] = await searchAll(deps.jira, `key = "${issueKey}"`);
  if (!issue) return { recorded: false, reason: 'issue not found' };
  // The comment must be this issue's (Jira names the issue id in the comment's own address).
  if (!String(comment?.self ?? '').includes(`/issue/${issue.id}/comment/${commentId}`)) return { recorded: false, reason: 'comment is not on this issue' };
  if ((await roleFor(deps.store, issue))?.role !== 'test') return { recorded: false, reason: 'not marked as a test' };
  const projectKey = issue.key.split('-')[0];
  const config: ProjectConfig = await loadConfig(deps.store, projectKey);
  if (!author || !(config.testerIds ?? []).includes(author)) return { recorded: false, reason: 'author is not a named tester' };
  // As in the panel: only someone Jira lets edit the test may record its result.
  const perm = await deps.jira(`/rest/api/3/user/permission/search?accountId=${encodeURIComponent(author)}&issueKey=${encodeURIComponent(issue.key)}&permissions=EDIT_ISSUES`);
  if (!perm.ok || !((await perm.json()) as any[]).some((u) => u?.accountId === author)) return { recorded: false, reason: 'author cannot edit the test' };
  const versions = await deps.jira(`/rest/api/3/project/${projectKey}/versions`);
  if (!versions.ok || !(await versions.json()).some((v: any) => v.name === run.version)) {
    return { recorded: false, reason: `no version ${run.version}` };
  }

  const k = keys.test(issue.id);
  const rec = (await deps.store.get<TestRecord>(k)) ?? { runs: [] };
  // Forge may deliver an event twice; one comment is one run.
  if (rec.runs.some((r) => r.commentId === commentId)) return { recorded: false, reason: 'already recorded' };
  rec.runs.push({
    version: run.version, result: run.result,
    executedAt: new Date(created).toISOString(),
    recordedBy: author, source: 'ci', build: run.build, commit: run.commit, commentId,
  });
  await deps.store.set(k, rec);
  return { recorded: true, key: issue.key, run };
}
