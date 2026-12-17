// The browser playground's page. Decisions come from playground/core.ts (the app's own engine and
// verifier); this file only draws them. Everything is built with DOM calls and textContent: no
// HTML strings, so nothing typed or pasted can become markup.

import {
  BASE, cheated, ENGINE_VERSION, evaluate, gapsToClose, RECORD_CHEATS, RULE_FIX, RULE_LABEL, SAMPLE_KEY_ID, SAMPLE_RECORD,
  TAMPERS, checkRecordText, tracePicture, withTampers, ATTACK_NOTES, CHEAT_NOTES,
  type Finding, type LinkName, type RecordView, type ReleaseRecord, type ReleaseResult, type ReleaseSnapshot, type RuleId,
} from './core';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const pretty = (x: unknown) => JSON.stringify(x, null, 2);

// ---------- Icons (paths only, drawn with DOM calls) ----------

const ICONS: Record<string, string[]> = {
  check: ['M20 6 9 17l-5-5'],
  x: ['M18 6 6 18', 'M6 6l12 12'],
  ban: ['M5.6 5.6l12.8 12.8', 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'],
  help: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3', 'M12 17h.01'],
  alert: ['M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h16.9a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z', 'M12 9v4', 'M12 17h.01'],
  edit: ['M12 20h9', 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z'],
  link: ['M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7', 'M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7'],
  calendar: ['M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M16 2v4M8 2v4M3 10h18'],
  flask: ['M9 3h6', 'M10 3v6L4.5 18.5A2 2 0 0 0 6.2 21h11.6a2 2 0 0 0 1.7-2.5L14 9V3', 'M7 15h10'],
  user: ['M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'M4 21a8 8 0 0 1 16 0'],
  shield: ['M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z'],
  bug: ['M9 9h6v6a3 3 0 0 1-6 0Z', 'M10 9V7a2 2 0 0 1 4 0v2', 'M4 13h5M15 13h5M5 19l4-2M19 19l-4-2M6 7l3 2M18 7l-3 2'],
  eyeoff: ['M3 3l18 18', 'M10.6 6.1A10 10 0 0 1 12 6c6 0 10 6 10 6a17 17 0 0 1-3 3.6', 'M6.6 6.6C3.9 8.4 2 12 2 12s4 7 10 7a9.6 9.6 0 0 0 5.4-1.6'],
  usergone: ['M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'M2 21a8 8 0 0 1 13-6.2', 'M17 17l4 4M21 17l-4 4'],
  file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z', 'M14 2v6h6'],
  key: ['M12 15a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'M10.8 12.2 20 3', 'M17 6l3 3'],
  lock: ['M7 11V7a5 5 0 0 1 10 0v4', 'M5 11h14v10H5Z'],
  trash: ['M3 6h18', 'M8 6V4h8v2', 'M6 6l1 15h10l1-15'],
  arrow: ['M5 12h14', 'M13 6l6 6-6 6'],
  sun: ['M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z', 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'],
  moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z'],
};
function icon(name: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'i');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of ICONS[name] ?? []) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}

const LINK_LABEL: Record<LinkName, [string, string]> = {
  requirement: ['Requirement', 'file'], control: ['Risk control', 'shield'], test: ['Passing test', 'flask'], approval: ['Approval', 'user'],
};

// ---------- State ----------

const on = new Set<number>();
let custom: ReleaseSnapshot | null = null; // set when the person edits the release data by hand
const tried = new Set<number>();
const caught = new Set<number>();
let lastVerdict = '';

// ---------- The gate ----------

function currentSnapshot(): ReleaseSnapshot {
  return custom ?? withTampers([...on].sort((a, b) => a - b));
}

function drawGate(announce?: number) {
  let snap: ReleaseSnapshot;
  try { snap = currentSnapshot(); } catch (e: any) { showGateError(String(e?.message ?? e)); return; }
  if (!custom) $<HTMLTextAreaElement>('release-json').value = pretty(snap);
  let r: ReleaseResult;
  try { r = evaluate(snap); } catch (e: any) { showGateError(`The engine could not read this release: ${e?.message ?? e}`); return; }
  $('gate-error').hidden = true;
  drawVerdict(r);
  try { drawTrace(snap, r); } catch { $('trace').replaceChildren(el('p', 'hint', 'This release can’t be drawn as a chain; the verdict above and the Findings tab still hold.')); }
  drawFindings(r);
  drawMatrix(r);
  drawAttacks();
  $('custom-note').hidden = !custom;
  if (announce !== undefined) noteAttempt(announce, r);
  updateHash();
}

function showGateError(msg: string) {
  const box = $('gate-error');
  box.replaceChildren(icon('alert'), el('span', '', msg));
  box.hidden = false;
  // No verdict for input the engine can't read: never leave the last one showing beside the error.
  setVerdictLook('none', 'help');
  $('verdict-word').textContent = 'No verdict';
  $('verdict-line').textContent = 'The release data can’t be read. Fix it to see what the engine decides.';
  $('verdict-counts').textContent = '';
  for (const id of ['m-ok', 'm-gap', 'm-inc']) $(id).style.width = '0';
  $('findings').replaceChildren();
  $('trace').replaceChildren();
  $('matrix-body').replaceChildren();
  $('gap-count').textContent = '–';
  lastVerdict = '';
  drawAttacks();
}

function setVerdictLook(kind: string, ic: string) {
  $('verdict').className = `verdict ${kind}`;
  $('verdict-icon').replaceChildren(icon(ic));
}

function drawVerdict(r: ReleaseResult) {
  const kind = r.verdict.toLowerCase();
  setVerdictLook(kind, r.verdict === 'READY' ? 'check' : r.verdict === 'BLOCKED' ? 'ban' : 'help');
  if (lastVerdict && lastVerdict !== r.verdict) {
    const v = $('verdict'); v.classList.remove('pop'); void v.offsetWidth; v.classList.add('pop');
  }
  lastVerdict = r.verdict;
  const gaps = gapsToClose(r);
  $('verdict-word').textContent = r.verdict;
  $('verdict-line').textContent = r.verdict === 'READY'
    ? `${r.projectKey} ${r.version} can ship: all ${r.counts.total} requirements traced, their hazards controlled, each one approved, by someone other than its author for class B and C.`
    : r.verdict === 'BLOCKED'
      ? `${r.projectKey} ${r.version} can't ship: ${gaps} gap${gaps === 1 ? '' : 's'} to close.`
      : `${r.projectKey} ${r.version} can't be decided: something it needs couldn't be read. Not ready, and not guessed.`;
  const t = Math.max(1, r.counts.total);
  $('verdict-counts').textContent = `${r.counts.traced} traced · ${r.counts.gap} with gaps · ${r.counts.inconclusive} unknown`;
  $('m-ok').style.width = `${(100 * r.counts.traced) / t}%`;
  $('m-gap').style.width = `${(100 * r.counts.gap) / t}%`;
  $('m-inc').style.width = `${(100 * r.counts.inconclusive) / t}%`;
  const all = [...r.releaseFindings, ...r.requirements.flatMap((q) => q.findings)];
  const gc = $('gap-count');
  gc.textContent = String(all.length);
  gc.className = `count${all.length ? ' hot' : ''}`;
}

function ruleChip(f: Finding) {
  const c = el('span', `rchip${f.kind === 'INCONCLUSIVE' ? ' inc' : ''}`, RULE_LABEL[f.rule] ?? f.rule);
  c.title = `${f.rule}: ${f.message}`;
  return c;
}

function drawTrace(snap: ReleaseSnapshot, r: ReleaseResult) {
  const pic = tracePicture(snap, r);
  const box = $('trace');
  box.replaceChildren();
  for (const row of pic.rows) {
    const wrap = el('div', 'trace-row');
    const h = el('div', 'trace-row-h');
    h.append(el('b', '', row.key), el('span', 'cls', `CLASS ${row.safetyClass}`), el('span', 'sum', row.summary), el('span', `pill ${row.verdict.toLowerCase()}`, row.verdict));
    const chain = el('div', 'chain');
    let broken = false; let unsure = false;
    (['requirement', 'control', 'test', 'approval'] as LinkName[]).forEach((name) => {
      const link = row.links[name];
      const lw = el('div', `link-wrap${broken ? ' broken' : unsure ? ' unsure' : ''}`);
      const node = el('div', `node ${link.state}`);
      const nl = el('div', 'nl');
      const st = el('span', 'state');
      st.append(icon(link.state === 'gap' ? 'x' : link.state === 'unknown' ? 'help' : link.state === 'none' ? 'arrow' : 'check'));
      st.title = link.state === 'gap' ? 'Gap' : link.state === 'unknown' ? 'Can’t tell' : link.state === 'none' ? 'Not needed' : 'Traced';
      nl.append(icon(LINK_LABEL[name][1]), el('span', '', LINK_LABEL[name][0]), st);
      node.append(nl, el('div', 'nt', link.title));
      for (const line of link.lines) node.append(el('div', 'nd', line));
      if (link.findings.length) {
        const nf = el('div', 'nf');
        for (const f of link.findings) nf.append(ruleChip(f));
        node.append(nf);
      }
      lw.append(node);
      chain.append(lw);
      if (link.state === 'gap') broken = true;
      if (link.state === 'unknown') unsure = true;
    });
    wrap.append(h, chain);
    box.append(wrap);
  }
  if (pic.loose.length) {
    const lo = el('div', 'loose');
    for (const f of pic.loose) lo.append(findingCard(f));
    box.append(lo);
  }
}

function findingCard(f: Finding) {
  const item = el('div', `finding${f.kind === 'INCONCLUSIVE' ? ' inc' : ''}`);
  const head = el('div', 'finding-h');
  head.append(ruleChip(f), el('span', 'subject', f.subject), el('code', '', f.rule));
  const next = el('div', 'next');
  next.append(icon('arrow'), el('span', '', RULE_FIX[f.rule] ?? ''));
  const keys = el('div', 'keys');
  for (const k of f.evidence) keys.append(el('span', 'key', k));
  item.append(head, el('p', '', f.message), next, keys);
  return item;
}

function drawFindings(r: ReleaseResult) {
  const list = $('findings');
  list.replaceChildren();
  const all = [...r.releaseFindings, ...r.requirements.flatMap((q) => q.findings)];
  if (all.length === 0) {
    const e = el('div', 'empty');
    e.append(icon('check'), el('span', '', 'Nothing to close. Turn on a change on the left and see which rule catches it.'));
    list.append(e);
    return;
  }
  for (const f of all) list.append(findingCard(f));
}

function drawMatrix(r: ReleaseResult) {
  const body = $('matrix-body');
  body.replaceChildren();
  for (const q of r.requirements) {
    const tr = el('tr');
    const verdict = el('td');
    verdict.append(el('span', `pill ${q.verdict.toLowerCase()}`, q.verdict));
    tr.append(el('td', 'k', q.key), el('td', '', q.summary), el('td', '', q.safetyClass), el('td', '', q.tests.join(', ') || '–'),
      el('td', '', q.hazards.join(', ') || '–'), el('td', '', q.approvedBy ?? '–'), verdict);
    body.append(tr);
  }
}

// ---------- Attacks ----------

const rulesOf = (r: ReleaseResult) => [...new Set([...r.releaseFindings, ...r.requirements.flatMap((q) => q.findings)].map((f) => f.rule))] as RuleId[];

function buildAttacks() {
  const list = $('tampers');
  TAMPERS.forEach((t, i) => {
    const b = el('button', 'attack');
    b.type = 'button';
    b.dataset.i = String(i);
    b.setAttribute('aria-pressed', 'false');
    const ic = el('span', 'ic'); ic.append(icon(ATTACK_NOTES[i].icon));
    const text = el('span');
    text.append(el('div', 't', t.change), el('div', 'd', ATTACK_NOTES[i].inJira), el('div', 'caught'));
    b.append(ic, text, el('span', 'switch'));
    b.addEventListener('click', () => toggle(i));
    list.append(b);
  });
}

function toggle(i: number) {
  custom = null;
  const want = !on.has(i);
  if (want) on.add(i); else on.delete(i);
  drawGate(want ? i : undefined);
}

/** What this change alone does to the clean release: the rules a switched-on card names. */
const aloneCache = new Map<number, { verdict: string; rules: RuleId[] }>();
function alone(i: number) {
  if (!aloneCache.has(i)) {
    const r = evaluate(withTampers([i]));
    aloneCache.set(i, { verdict: r.verdict, rules: rulesOf(r) });
  }
  return aloneCache.get(i)!;
}

function drawAttacks() {
  document.querySelectorAll<HTMLButtonElement>('#tampers .attack').forEach((b) => {
    const i = Number(b.dataset.i);
    const isOn = on.has(i) && !custom;
    b.setAttribute('aria-pressed', String(isOn));
    const c = b.querySelector('.caught') as HTMLElement;
    if (isOn) {
      const a = alone(i);
      c.className = `caught${a.verdict === 'INCONCLUSIVE' ? ' inc' : ''}`;
      c.textContent = `${a.verdict === 'INCONCLUSIVE' ? 'Not decided' : a.verdict === 'READY' ? 'Not caught' : 'Caught'}: ${a.rules.map((x) => RULE_LABEL[x]).join(' · ')}`;
    } else c.textContent = '';
  });
  $('on-count').textContent = custom ? 'your edit' : `${on.size} on`;
}

function noteAttempt(i: number, r: ReleaseResult) {
  tried.add(i);
  const a = alone(i);
  if (a.verdict !== 'READY') caught.add(i);
  $('tried').textContent = String(tried.size);
  $('caught').textContent = String(caught.size);
  $('shipped').textContent = String(tried.size - caught.size);
  toast(a.verdict === 'READY' ? 'ok' : a.verdict === 'INCONCLUSIVE' ? 'inc' : 'bad',
    a.verdict === 'READY' ? 'Not caught' : a.verdict === 'INCONCLUSIVE' ? 'Can’t be decided, so it doesn’t ship' : `Caught: the release is ${r.verdict}`,
    a.rules.map((x) => RULE_LABEL[x]).join(' · '));
}

let toastTimer: number | undefined;
function toast(kind: 'ok' | 'bad' | 'inc', title: string, detail: string) {
  const t = $('toast');
  t.className = `toast${kind === 'bad' ? '' : ` ${kind}`}`;
  const body = el('div');
  body.append(el('b', '', title), el('span', '', detail));
  t.replaceChildren(icon(kind === 'ok' ? 'check' : kind === 'inc' ? 'help' : 'ban'), body);
  void t.offsetWidth;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 3200);
}

function resetGate() {
  on.clear(); custom = null;
  drawGate();
}

// ---------- Tabs ----------

function setupTabs() {
  const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const select = (t: HTMLButtonElement, focus = false) => {
    for (const x of tabs) {
      const sel = x === t;
      x.setAttribute('aria-selected', String(sel));
      x.tabIndex = sel ? 0 : -1;
      $(x.getAttribute('aria-controls')!).hidden = !sel;
    }
    if (focus) t.focus();
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => select(t));
    t.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        select(tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length], true);
      }
    });
  });
  return (id: string) => select($<HTMLButtonElement>(id));
}

// ---------- Share link (the scenario lives in the page address; nothing is sent) ----------

function updateHash() {
  const h = custom ? '' : on.size ? `#t=${[...on].sort((a, b) => a - b).join(',')}` : '';
  if (h !== location.hash && (h || location.hash.startsWith('#t='))) history.replaceState(null, '', h || location.pathname + location.search);
}
function readHash() {
  const m = /^#t=([\d,]+)$/.exec(location.hash);
  if (!m) return;
  for (const s of m[1].split(',')) { if (s === '') continue; const i = Number(s); if (Number.isInteger(i) && i >= 0 && i < TAMPERS.length) on.add(i); }
}

// ---------- The signed record ----------

let verifySeq = 0;

async function drawRecord() {
  const seq = ++verifySeq;
  // Clear the last answer first, so a check that is slow or fails never leaves an old VALID showing.
  paintRecord({ tone: 'warn', label: 'Checking…', problems: [] }, true);
  const view = await checkRecordText($<HTMLTextAreaElement>('record-json').value, $<HTMLInputElement>('record-key').value);
  if (seq !== verifySeq) return; // a newer edit is being checked
  paintRecord(view, false);
}

function paintRecord(view: RecordView, pending: boolean) {
  $('cert').className = `cert${pending ? '' : ` ${view.tone}`}`;
  $('seal').replaceChildren(icon(pending ? 'lock' : view.tone === 'good' ? 'check' : view.tone === 'bad' ? 'x' : 'help'));
  const cut = view.label.indexOf(': ');
  $('record-result').textContent = pending ? 'Checking…' : cut > 0 ? view.label.slice(0, cut) : view.label;
  $('cert-sub').textContent = pending || cut < 0 ? '' : view.label.slice(cut + 2);
  const f = $('cert-fields');
  f.replaceChildren();
  if (view.header && !pending) {
    const h = view.header;
    const add = (k: string, v: string, title?: string) => { const d = el('div'); const b = el('b', '', v); if (title) b.title = title; d.append(el('span', '', k), b); f.append(d); };
    add('Release', `${h.project} ${h.version}`);
    add('Verdict signed', h.verdict);
    add('Meaning', h.meaning);
    add('Signed by', h.signer);
    add('Date', h.date);
    add('Key id', `${h.keyId.slice(0, 12)}…`, h.keyId);
  }
  f.hidden = !f.childElementCount;
  $('record-problems').replaceChildren(...(pending ? [] : view.problems.map((p) => { const li = el('li'); li.append(icon('x'), el('span', '', p)); return li; })));
  // The chain picture: the entries as given; from the verifier's first broken entry on, red.
  const blocks = $('blocks');
  blocks.replaceChildren();
  const note = $('chain-note');
  if (pending) { note.textContent = ''; return; }
  if (!view.entries) { note.textContent = 'No entries to draw.'; return; }
  const firstBad = view.brokenAt ? view.entries.findIndex((e) => e.id === view.brokenAt) : -1;
  view.entries.forEach((e, i) => {
    // Only the entry the verifier names is marked: each hash is checked against the one before it,
    // so the entries after it still link up.
    // Entries after it are drawn neutral: the verifier stopped vouching for them there.
    const b = el('div', `blk${i === firstBad ? ' broken first' : firstBad >= 0 && i > firstBad ? ' after' : ''}`);
    b.title = `${e.id}\n${e.hash}`;
    b.append(el('div', 'bi', `#${i + 1}`), el('div', 'bn', e.id), el('div', 'bh', e.hash.slice(0, 10) || '–'));
    blocks.append(b);
  });
  const sig = el('div', `blk sig${view.tone === 'good' ? '' : ` ${view.tone}`}`);
  sig.append(el('div', 'bi', 'SEAL'), el('div', 'bn', 'Ed25519 signature'),
    el('div', 'bh', view.tone === 'good' ? 'checked' : view.tone === 'warn' ? 'key id not given' : 'record not valid'));
  blocks.append(sig);
  note.textContent = firstBad >= 0
    ? `Entry ${firstBad + 1} (${view.entries[firstBad].id}) no longer matches the chain. The verifier names the first entry that fails.`
    : view.tone === 'bad'
      ? `Every hash links to the one before it, yet the record fails the checks above: a hash can be recomputed, a signature can’t.`
      : `${view.entries.length} entries, each hash covering the one before it, then a signature over the last.`;
}

function setRecord(r: ReleaseRecord) {
  $<HTMLTextAreaElement>('record-json').value = pretty(r);
  drawRecord();
}

function markCheat(i: number) {
  document.querySelectorAll('#record-cheats .cheat').forEach((b, j) => { b.classList.toggle('active', j === i); b.setAttribute('aria-pressed', String(j === i)); });
}
function buildCheats() {
  const box = $('record-cheats');
  RECORD_CHEATS.forEach((c, i) => {
    const b = el('button', 'cheat');
    b.type = 'button';
    b.setAttribute('aria-pressed', 'false');
    const ic = el('span', 'ic'); ic.append(icon(CHEAT_NOTES[i].icon));
    const text = el('span');
    text.append(el('div', 't', c.change), el('div', 'd', CHEAT_NOTES[i].how));
    b.append(ic, text);
    b.addEventListener('click', () => applyCheat(i));
    box.append(b);
  });
}
function applyCheat(i: number) { markCheat(i); setRecord(cheated(i)); }
function resetRecord() { markCheat(-1); setRecord(SAMPLE_RECORD); }

// ---------- How it decides ----------

function buildRules() {
  const list = $('rule-list');
  const ids = Object.keys(RULE_LABEL) as RuleId[];
  $('rule-count').textContent = String(ids.length);
  for (const id of ids) {
    const c = el('div', 'card rule');
    const h = el('div', 'rh');
    h.append(el('b', '', RULE_LABEL[id]), el('code', '', id));
    c.append(h, el('p', '', RULE_FIX[id]));
    list.append(c);
  }
}

// ---------- Guided tour ----------

interface Step { title: string; text: string; go: () => void; spot: string }
let selectTab: (id: string) => void = () => {};
const smooth = () => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth') as ScrollBehavior;
const only = (...xs: number[]) => {
  on.clear(); custom = null; xs.forEach((x) => on.add(x));
  drawGate();
  if (xs.length) noteAttempt(xs[0], evaluate(withTampers(xs)));
};

const STEPS: Step[] = [
  { title: 'A clean release', spot: 'verdict', text: 'Three requirements, their tests, one hazard and its control. Every link is traced, so the engine says READY.',
    go: () => { only(); selectTab('tab-trace'); } },
  { title: 'Edit the text one minute after sign-off', spot: 'verdict', text: 'Traceline fingerprints each requirement. The pass and the approval no longer cover the new text, and the hazard EV-1 controls goes red with it.',
    go: () => { only(0); selectTab('tab-trace'); } },
  { title: 'Link the test as “relates to”', spot: 'verdict', text: 'Every requirement still has a test linked, which is all a status check looks for. A “relates to” link isn’t verification.',
    go: () => { only(1); selectTab('tab-trace'); } },
  { title: 'Approve your own work', spot: 'verdict', text: 'A developer who is also in Quality approves their own class B requirement. Being in the role isn’t enough: it must be someone else.',
    go: () => { only(4); selectTab('tab-trace'); } },
  { title: 'A test you can’t see', spot: 'verdict', text: 'When the person checking can’t open the test, the answer is INCONCLUSIVE: never READY by default, and never a guess.',
    go: () => { only(8); selectTab('tab-trace'); } },
  { title: 'Now forge the evidence', spot: 'cert', text: 'Moving one test run to last version inside the signed record breaks the hash chain at that entry. The record reads NOT VALID.',
    go: () => { applyCheat(0); } },
  { title: 'Your turn', spot: 'attack-card', text: 'Turn on any combination, edit the release data, or paste a record from Jira. Nothing you do leaves this page.',
    go: () => { only(); resetRecord(); } },
];

let step = -1;
function showStep(n: number) {
  step = Math.max(0, Math.min(STEPS.length - 1, n));
  const s = STEPS[step];
  s.go();
  $('tour').hidden = false;
  $('tour-progress').textContent = `Step ${step + 1} of ${STEPS.length}`;
  $('tour-title').textContent = s.title;
  $('tour-text').textContent = s.text;
  $('tour-dots').replaceChildren(...STEPS.map((_, i) => el('i', i <= step ? 'on' : '')));
  $<HTMLButtonElement>('tour-back').disabled = step === 0;
  $('tour-next').textContent = step === STEPS.length - 1 ? 'Done' : 'Next';
  const target = $(s.spot);
  if (!tourReturn && document.activeElement !== document.body) tourReturn = document.activeElement as HTMLElement | null;
  target.scrollIntoView({ behavior: smooth(), block: 'start' });
  target.classList.remove('spot'); void target.offsetWidth; target.classList.add('spot');
  $('tour-next').focus({ preventScroll: true });
}
let tourReturn: HTMLElement | null = null;
function endTour() { $('tour').hidden = true; step = -1; tourReturn?.focus({ preventScroll: true }); tourReturn = null; }

// ---------- Theme ----------

function setupTheme() {
  const stored = (() => { try { return localStorage.getItem('traceline-theme'); } catch { return null; } })();
  let theme = stored === 'dark' || stored === 'light' ? stored : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const apply = () => {
    document.documentElement.dataset.theme = theme;
    $('theme').replaceChildren(icon(theme === 'dark' ? 'sun' : 'moon'));
    $('theme').setAttribute('aria-label', theme === 'dark' ? 'Switch to light' : 'Switch to dark');
  };
  apply();
  $('theme').addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('traceline-theme', theme); } catch { /* private mode */ }
    apply();
  });
}

// ---------- Start ----------

function start() {
  setupTheme();
  for (const id of ['engine-version', 'engine-version-2']) $(id).textContent = ENGINE_VERSION;
  $('base-name').textContent = `${BASE.projectKey} ${BASE.version}`;
  buildAttacks();
  buildRules();
  selectTab = setupTabs();
  $('reset-gate').addEventListener('click', resetGate);
  $('share').addEventListener('click', async () => {
    updateHash();
    const note = custom ? 'Your hand edits to the release data are not in the link; only switches are.' : 'It opens this page with the same changes turned on.';
    try { await navigator.clipboard.writeText(location.href); toast('ok', 'Link copied', note); }
    catch { toast('inc', 'Copy the address bar', custom ? 'The switches are in the page address; your hand edits are not.' : 'The scenario is in the page address.'); }
  });
  let t: number | undefined;
  $('release-json').addEventListener('input', () => {
    clearTimeout(t);
    t = window.setTimeout(() => {
      try {
        const v = JSON.parse($<HTMLTextAreaElement>('release-json').value);
        custom = v && typeof v === 'object' && !Array.isArray(v) ? v : ({} as ReleaseSnapshot);
        if (custom === v) drawGate(); else showGateError('The release data must be a JSON object.');
      }
      catch (e: any) { custom = {} as ReleaseSnapshot; showGateError(`Not valid JSON yet: ${e?.message ?? e}`); }
    }, 250);
  });
  readHash();
  drawGate();

  $<HTMLInputElement>('record-key').value = SAMPLE_KEY_ID;
  buildCheats();
  $('reset-record').addEventListener('click', resetRecord);
  let u: number | undefined;
  const later = () => { markCheat(-1); clearTimeout(u); u = window.setTimeout(drawRecord, 250); };
  $('record-json').addEventListener('input', later);
  $('record-key').addEventListener('input', later);

  $('tour-start').addEventListener('click', () => showStep(0));
  $('tour-next').addEventListener('click', () => (step >= STEPS.length - 1 ? endTour() : showStep(step + 1)));
  $('tour-back').addEventListener('click', () => showStep(step - 1));
  $('tour-close').addEventListener('click', endTour);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && step >= 0) endTour(); });

  if (!globalThis.crypto?.subtle) {
    paintRecord({ tone: 'warn', label: 'NOT CHECKED: this page has no Web Crypto (open it over https), so signatures can’t be checked here. Use the command line.', problems: [] }, false);
    return;
  }
  setRecord(SAMPLE_RECORD);
}

start();
