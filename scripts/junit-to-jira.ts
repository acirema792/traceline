// Posts one "Traceline result:" comment per test issue named in a JUnit XML report.
// Run it in CI as a Jira account that Traceline's settings name as a tester:
//
//   JIRA_BASE_URL=https://your-site.atlassian.net JIRA_EMAIL=ci@example.com JIRA_API_TOKEN=... \
//     npx tsx scripts/junit-to-jira.ts report.xml --project GLU --version 2.4.0 --build 1843 --commit 9f3c2e1
//
// --dry-run prints the comments and posts nothing (no Jira needed).
import { readFileSync } from 'node:fs';
import { parseJunit, resultCommentText, resultsByIssue } from '../src/ci';

const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const file = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
const project = opt('project') ?? ''; const version = opt('version') ?? '';
if (!file || !project || !version) {
  console.error('Usage: junit-to-jira.ts <report.xml> --project KEY --version NAME [--build ID] [--commit SHA] [--dry-run]');
  process.exit(2);
}
const cases = parseJunit(readFileSync(file, 'utf8'));
const { results, unmatched } = resultsByIssue(cases, project);
const dry = args.includes('--dry-run');
const base = process.env.JIRA_BASE_URL?.replace(/\/$/, '');
const auth = process.env.JIRA_EMAIL && process.env.JIRA_API_TOKEN
  ? `Basic ${Buffer.from(`${process.env.JIRA_EMAIL}:${process.env.JIRA_API_TOKEN}`).toString('base64')}` : undefined;
if (!dry && (!base || !auth)) { console.error('Set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN, or pass --dry-run.'); process.exit(2); }

async function main() {
let failed = 0;
for (const [key, result] of results) {
  const text = resultCommentText({ result, version, build: opt('build'), commit: opt('commit') });
  if (dry) { console.log(`${key}: ${text}`); continue; }
  const res = await fetch(`${base}/rest/api/3/issue/${key}/comment`, {
    method: 'POST',
    headers: { Authorization: auth!, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }),
  });
  console.log(`${key}: ${text} -> ${res.status}`);
  if (!res.ok) failed++;
}
if (unmatched.length) console.log(`${unmatched.length} case(s) name no ${project} issue and were not posted.`);
const lost = cases.filter((c) => c.result === 'FAIL' && unmatched.includes(`${c.classname} ${c.name}`.trim())).length;
if (lost) { console.log(`ERROR: ${lost} failing case(s) name no ${project} issue, so no test issue shows them.`); failed++; }
process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e?.message ?? e); process.exit(1); });
