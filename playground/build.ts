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
      if (now !== html) { console.error('docs/index.html is out of date: run npx tsx playground/build.ts'); process.exit(1); }
      console.log('docs/index.html matches the source.');
      return;
    }
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(target, html);
    console.log(`Wrote docs/index.html (${Math.round(html.length / 1024)} KB).`);
  })().catch((e) => { console.error(e); process.exit(1); });
}
