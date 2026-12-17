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
  return readFileSync(join(__dirname, 'template.html'), 'utf8').replace('/*BUNDLE*/', () => banner + js);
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
