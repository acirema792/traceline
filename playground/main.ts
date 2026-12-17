// The browser playground's page. Decisions come from playground/core.ts (the app's own engine and
// verifier); this file only draws them.

import {
  BASE, cheated, ENGINE_VERSION, evaluate, gapsToClose, RECORD_CHEATS, RULE_FIX, RULE_LABEL, SAMPLE_KEY_ID, SAMPLE_RECORD,
  TAMPERS, checkRecordText, withTampers, type ReleaseRecord, type ReleaseResult, type ReleaseSnapshot,
} from './core';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const el = (tag: string, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const pretty = (x: unknown) => JSON.stringify(x, null, 2);

// ---------- The gate ----------

const on = new Set<number>();
let custom: ReleaseSnapshot | null = null; // set when the person edits the JSON by hand

function drawGate() {
  let snap: ReleaseSnapshot;
  try { snap = custom ?? withTampers([...on].sort((a, b) => a - b)); } catch (e: any) { showGateError(e.message); return; }
  if (!custom) ($('release-json') as HTMLTextAreaElement).value = pretty(snap);
  let r: ReleaseResult;
  try { r = evaluate(snap); } catch (e: any) { showGateError(`The engine could not read this release: ${e.message}`); return; }
  $('gate-error').hidden = true;
  drawVerdict(r);
  drawFindings(r);
  drawMatrix(r);
  $('custom-note').hidden = !custom;
}

function showGateError(msg: string) {
  const box = $('gate-error');
  box.textContent = msg;
  box.hidden = false;
  // No verdict for input the engine can't read: never leave the last one showing beside the error.
  $('verdict').className = 'verdict';
  $('verdict-word').textContent = 'No verdict';
  $('verdict-line').textContent = 'Fix the release above to see what the engine decides.';
  $('verdict-counts').textContent = '';
  $('findings').replaceChildren();
  $('matrix-body').replaceChildren();
}

function drawVerdict(r: ReleaseResult) {
  const v = $('verdict');
  v.className = `verdict ${r.verdict.toLowerCase()}`;
  const gaps = gapsToClose(r);
  $('verdict-word').textContent = r.verdict;
  $('verdict-line').textContent = r.verdict === 'READY'
    ? `${r.projectKey} ${r.version} is ready to release: all ${r.counts.total} requirements are traced, their hazards controlled, each independently approved.`
    : r.verdict === 'BLOCKED'
      ? `${r.projectKey} ${r.version} is blocked: ${gaps} gap${gaps === 1 ? '' : 's'} to close.`
      : `${r.projectKey} ${r.version} can't be decided: something needed to decide could not be read. Not ready, and not guessed.`;
  $('verdict-counts').textContent = `${r.counts.traced} traced · ${r.counts.gap} with gaps · ${r.counts.inconclusive} inconclusive · engine ${ENGINE_VERSION}`;
}

function drawFindings(r: ReleaseResult) {
  const list = $('findings');
  list.replaceChildren();
  const all = [...r.releaseFindings, ...r.requirements.flatMap((q) => q.findings)];
  if (all.length === 0) {
    list.append(el('p', 'muted', 'No findings. Change something on the left and watch what catches it.'));
    return;
  }
  for (const f of all) {
    const item = el('div', `finding ${f.kind === 'INCONCLUSIVE' ? 'inc' : 'gap'}`);
    const head = el('div', 'finding-head');
    head.append(el('span', 'chip', RULE_LABEL[f.rule]), el('code', 'rule', f.rule), el('span', 'subject', f.subject));
    item.append(head, el('p', '', f.message), el('p', 'next', `Next step: ${RULE_FIX[f.rule]}`));
    list.append(item);
  }
}

function drawMatrix(r: ReleaseResult) {
  const body = $('matrix-body');
  body.replaceChildren();
  for (const q of r.requirements) {
    const tr = el('tr');
    const verdict = el('td');
    verdict.append(el('span', `pill ${q.verdict.toLowerCase()}`, q.verdict));
    tr.append(el('td', 'key', q.key), el('td', '', q.summary), el('td', 'center', q.safetyClass), el('td', '', q.tests.join(', ') || '–'),
      el('td', '', q.hazards.join(', ') || '–'), el('td', '', q.approvedBy ?? '–'), verdict);
    body.append(tr);
  }
}

function buildTamperList() {
  const list = $('tampers');
  TAMPERS.forEach((t, i) => {
    const label = el('label', 'tamper');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.addEventListener('change', () => {
      custom = null;
      if (box.checked) on.add(i); else on.delete(i);
      drawGate();
    });
    label.append(box, el('span', '', t.change));
    list.append(label);
  });
}

function resetGate() {
  on.clear(); custom = null;
  document.querySelectorAll<HTMLInputElement>('#tampers input').forEach((b) => { b.checked = false; });
  drawGate();
}

// ---------- The signed record ----------

let verifySeq = 0;
async function drawRecord() {
  const seq = ++verifySeq;
  const out = $('record-result');
  const problems = $('record-problems');
  // Clear the last answer first, so a check that is slow or fails never leaves an old VALID showing.
  out.className = 'record-result'; out.textContent = 'Checking…'; problems.replaceChildren();
  const view = await checkRecordText(($('record-json') as HTMLTextAreaElement).value, ($('record-key') as HTMLInputElement).value);
  if (seq !== verifySeq) return; // a newer edit is being checked
  out.className = `record-result ${view.tone}`;
  out.textContent = view.label;
  problems.replaceChildren(...view.problems.map((p) => el('li', '', p)));
}

function setRecord(r: ReleaseRecord) {
  ($('record-json') as HTMLTextAreaElement).value = pretty(r);
  drawRecord();
}

function buildRecordCheats() {
  const box = $('record-cheats');
  RECORD_CHEATS.forEach((c, i) => {
    const b = el('button', 'cheat', c.change) as HTMLButtonElement;
    b.type = 'button';
    b.addEventListener('click', () => setRecord(cheated(i)));
    box.append(b);
  });
}

// ---------- Start ----------

function start() {
  $('base-name').textContent = `${BASE.projectKey} ${BASE.version}`;
  $('engine-version').textContent = ENGINE_VERSION;
  buildTamperList();
  $('reset-gate').addEventListener('click', resetGate);
  let t: number | undefined;
  $('release-json').addEventListener('input', () => {
    clearTimeout(t);
    t = window.setTimeout(() => {
      try { custom = JSON.parse(($('release-json') as HTMLTextAreaElement).value); drawGate(); } catch (e: any) { showGateError(`Not JSON yet: ${e.message}`); }
    }, 250);
  });
  drawGate();

  ($('record-key') as HTMLInputElement).value = SAMPLE_KEY_ID;
  buildRecordCheats();
  $('reset-record').addEventListener('click', () => setRecord(SAMPLE_RECORD));
  let u: number | undefined;
  const later = () => { clearTimeout(u); u = window.setTimeout(drawRecord, 250); };
  $('record-json').addEventListener('input', later);
  $('record-key').addEventListener('input', later);
  if (!globalThis.crypto?.subtle) {
    $('record-result').className = 'record-result warn';
    $('record-result').textContent = 'This page has no Web Crypto (open it over https or from a file), so signatures cannot be checked here. Use the command line (README).';
    return;
  }
  setRecord(SAMPLE_RECORD);
}

start();
