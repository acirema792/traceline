// Builds the browser playground into one self-contained file, docs/index.html (served by GitHub
// Pages, and it also works when opened straight from disk).
//
//   npx tsx playground/build.ts            write docs/index.html
//   npx tsx playground/build.ts --check    exit 1 if docs/index.html is not what the source builds

// esbuild is not a direct dependency: it comes with vite/vitest, at the version package-lock.json
// pins (0.28.2 when this was written). A different esbuild can produce different bytes, which the
// "docs/index.html is what the source builds" test would report.
import { build, type BuildOptions } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const shims = join(__dirname, 'shims');

/** node:crypto and Buffer swapped for the browser versions; everything else is the app's own source. */
export const browserOptions = (entry: string): BuildOptions => ({
  entryPoints: [entry],
  bundle: true,
  write: false,
  platform: 'browser',
  target: 'es2020',
  alias: { 'node:crypto': join(shims, 'node-crypto.ts') },
  inject: [join(shims, 'buffer.ts')],
  legalComments: 'none',
  logLevel: 'silent',
});

type Row = { group: string; title: string; got: { verdict: string }; baselines: { statusOnly: string } };
const gapRows = (): Row[] => JSON.parse(readFileSync(join(root, 'eval/results/latest.json'), 'utf8')).rows.filter((r: Row) => r.group === 'gap');
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** One square per planted-gap release, from the recorded results: solid when it was let through. */
const squares = (verdict: (r: Row) => string) => gapRows()
  .map((r) => `<i class="${verdict(r) === 'READY' ? 'through' : 'stopped'}" title="${esc(r.title)}"></i>`).join('');

/** The same picture for the README. */
export function gapsSvg(): string {
  const rows = gapRows(), W = 1200, S = 48, G = 10, X = 28;
  const line = (y: number, name: string, verdict: (r: Row) => string, colour: string) => {
    const stopped = rows.filter((r) => verdict(r) !== 'READY').length;
    return `<text x="${X}" y="${y}" class="n">${name}</text><text x="${W - X}" y="${y}" class="n" text-anchor="end" fill="${colour}">${stopped} of ${rows.length} blocked</text>`
      + rows.map((r, i) => verdict(r) === 'READY'
        ? `<rect x="${X + i * (S + G + 2.5)}" y="${y + 16}" width="${S}" height="${S}" rx="8" fill="#e5484d"/>`
        : `<rect x="${X + 1.5 + i * (S + G + 2.5)}" y="${y + 17.5}" width="${S - 3}" height="${S - 3}" rx="8" fill="#10382a" stroke="#4cc38a" stroke-width="3"/>`).join('');
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 286" role="img" aria-label="${rows.length} releases with planted gaps. A Done check blocks ${rows.filter((r) => r.baselines.statusOnly !== 'READY').length}; Traceline blocks ${rows.filter((r) => r.got.verdict !== 'READY').length}.">`
    + `<style>text{font-family:system-ui,-apple-system,'Segoe UI',sans-serif}.n{font-size:25px;font-weight:650}</style><rect width="${W}" height="286" rx="18" fill="#0b1326"/><g fill="#e6ebf7">`
    + line(50, 'A check that every requirement and test is Done', (r) => r.baselines.statusOnly, '#ff8a8e')
    + line(166, 'Traceline', (r) => r.got.verdict, '#6fe0a3')
    + `</g><text x="${X}" y="266" font-size="19" fill="#aeb9d3">${rows.length} releases with planted gaps. Red: let through as ready. Green outline: blocked.</text></svg>\n`;
}

export async function pageHtml(): Promise<string> {
  const out = await build({ ...browserOptions(join(__dirname, 'main.ts')), format: 'iife' });
  const js = out.outputFiles![0].text.replace(/<\/script/gi, '<\\/script');
  const banner = '// Built by playground/build.ts from playground/main.ts and the app source it imports. Do not edit here.\n';
  // The proof numbers come from the committed result files, so the page can't drift from them.
  const ev = JSON.parse(readFileSync(join(root, 'eval/results/latest.json'), 'utf8')).summary;
  const runs = JSON.parse(readFileSync(join(root, 'loop/mutation.json'), 'utf8')).runs;
  const last = runs[runs.length - 1];
  const nums: Record<string, number> = {
    CASES: ev.cases, CORRECT: ev.verdictCorrect, FALSE_READY: ev.falseReady,
    GAPS_T: ev.gapsBlocked.traceline, GAPS_OF: ev.gapsBlocked.of, GAPS_STATUS: ev.gapsBlocked.statusOnly,
    KILLED: last.killed, TOTAL: last.total,
  };
  let html = readFileSync(join(__dirname, 'template.html'), 'utf8');
  for (const [k, v] of Object.entries(nums)) {
    if (typeof v !== 'number') throw new Error(`No number for {{${k}}}`);
    html = html.split(`{{${k}}}`).join(String(v));
  }
  html = html.replace('{{SQ_DONE}}', squares((r) => r.baselines.statusOnly)).replace('{{SQ_TRACELINE}}', squares((r) => r.got.verdict));
  if (/\{\{[A-Z_]+\}\}/.test(html)) throw new Error(`Unfilled placeholder: ${html.match(/\{\{[A-Z_]+\}\}/)![0]}`);
  return html.replace('/*BUNDLE*/', () => banner + js);
}

if (require.main === module) {
  (async () => {
    const html = await pageHtml();
    const target = join(root, 'docs', 'index.html');
    if (process.argv.includes('--check')) {
      let now = '';
      try { now = readFileSync(target, 'utf8'); } catch { /* missing */ }
      let svg = '';
      try { svg = readFileSync(join(root, 'docs/img/gaps.svg'), 'utf8'); } catch { /* missing */ }
      if (now !== html || svg !== gapsSvg()) { console.error('docs/ is out of date: run npx tsx playground/build.ts'); process.exit(1); }
      console.log('docs/index.html and docs/img/gaps.svg match the source.');
      return;
    }
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(target, html);
    writeFileSync(join(root, 'docs/img/gaps.svg'), gapsSvg());
    console.log(`Wrote docs/index.html (${Math.round(html.length / 1024)} KB).`);
  })().catch((e) => { console.error(e); process.exit(1); });
}
