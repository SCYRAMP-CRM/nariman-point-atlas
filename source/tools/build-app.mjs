#!/usr/bin/env node
// Builds the Option 3L app ("/") as a new Vercel Build Output v3 folder next to the unchanged live output.
//   node tools/build-app.mjs --run <name> [--live <live output dir>] [--data <neutral data folder>] [--features] [--l3 <3L app-data folder>]
//   --features  also builds in the integrator's feature files, patches and the drops of the plan-zoom module and the 3D block-view module (Show units, floor click, plan zoom, 3D block view)
//   --at <name>   mounts the Option 3L page at /<name> (for example 3L) and KEEPS the old "/" redirect (deploy variants)
//   --zoom3j      also upgrades /3J in the output with the locked zoom code (Show units, floor click + ISO, plan zoom): no Features button, no helper script, no marker
//   --statements  with --zoom3j: the three statements on /3J (FSI statement under 33(19), Built-up statement, Construction area: code, admin switches, statement texts) and the gate function taking the key "builtup"
//   --prev <manifest>  the sha256 manifest of what is in PRODUCTION now (a previous deployable's OUTPUT-MANIFEST.sha256.txt): a second difference list, DIFF-VS-PRODUCTION.csv, is written beside the output
//   --lock-candidate   a run that may differ from the zoom lock (a new drop under test by the QA gate): marked LOCK-CANDIDATE.txt, never final; the lock changes only on the owner's approval
//   --clean-locked-comments  with --zoom3j: the locked zoom files are served with the reference numbers / dates in their COMMENTS reworded (code identical)
//   --l3        converts a private data folder into the data files of the page (tools/lib/l3-convert.mjs: not part of the public package)
// Writes ONLY under atlas-3l-app\out\<name>\ (a new folder; an existing one is never overwritten) and
// atlas-3l-app\evidence\. Reads the live output and the drops read-only. Stock Node, no installs, no network.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { WORDING, WORDING_RE } from './wording.mjs';
import { PATCHES as FEATURE_PATCHES } from '../features/patches.mjs';
import { convertL3 } from './lib/l3-convert.mjs';
import { scanText, isScannable } from './lib/served-scan.mjs';
import { checkSources, checkServed, COMMENT_CLEANUP, expectedLocked } from './lib/zoom-lock.mjs';
import { applyStatements, applyGate } from '../features/statements.mjs';
import { addByline } from '../features/credit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const posix = p => p.split(path.sep).join('/');
const fail = m => { throw new Error(m); };

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : argv[i + 1]; };
const RUN = arg('run');
if (!RUN || !/^[A-Za-z0-9._-]{1,40}$/.test(RUN)) fail('usage: --run <name> [--live dir] [--data dir]');
const LIVE = path.resolve(arg('live') || process.env.ATLAS_BASE_OUTPUT || fail('Give the base output folder: --live <dir> or the ATLAS_BASE_OUTPUT environment variable'));
const DATA = arg('data') ? path.resolve(arg('data')) : null;
const FEATURES = argv.includes('--features');
const AT = arg('at') || '';
if (AT && !/^[A-Za-z0-9]{1,16}$/.test(AT)) fail('--at needs a short path name, for example 3L');
const AT_PAT = AT.split('').map(c => /[a-z]/i.test(c) ? '[' + c.toLowerCase() + c.toUpperCase() + ']' : c).join('');
const ZOOM3J = argv.includes('--zoom3j'), CLEAN_LOCKED = argv.includes('--clean-locked-comments'), STATEMENTS = argv.includes('--statements'), LOCK_CAND = argv.includes('--lock-candidate'), lockNotes = [];   // a candidate run may differ from the zoom lock (a new drop under test); it is marked and never final
if (ZOOM3J && !FEATURES) fail('--zoom3j needs --features');
if (STATEMENTS && !ZOOM3J) fail('--statements needs --zoom3j');
const L3 = arg('l3') ? path.resolve(arg('l3')) : null;
const RUN_DIR = path.join(ROOT, 'out', RUN);
if (fs.existsSync(RUN_DIR)) fail('Refusing to overwrite ' + RUN_DIR);
if (!fs.existsSync(path.join(LIVE, 'config.json'))) fail('Live output not found: ' + LIVE);
// a local work copy (Features button, test shim) must never be the base of a deploy build
if (fs.existsSync(path.join(LIVE, '..', '..', 'LOCAL-WORK-COPY-NOT-FOR-DEPLOY.txt')) || fs.existsSync(path.join(LIVE, 'static/3j/lib/local-features.js'))) fail('The live base is a LOCAL WORK COPY. A deploy build must start from the production tree.');

// ------------------------------------------------------------------ helpers
function walk(dir, rel = '') {
  const out = [];
  for (const name of fs.readdirSync(path.join(dir, rel)).sort()) {
    const r = rel ? rel + '/' + name : name;
    const st = fs.lstatSync(path.join(dir, r));
    if (st.isSymbolicLink()) fail('Link refused: ' + r);
    if (st.isDirectory()) out.push(...walk(dir, r));
    else if (st.isFile()) out.push(r);
    else fail('Unexpected entry: ' + r);
  }
  return out;
}
const isText = p => /\.(?:js|mjs|css|html|json|svg)$/i.test(p);
function replaceAll(text, from, to, where, expect) {
  const n = typeof from === 'string' ? text.split(from).length - 1 : (text.match(from) || []).length;
  if (expect !== undefined && n !== expect) fail(`Patch anchor ${JSON.stringify(String(from)).slice(0, 80)} found ${n}x (expected ${expect}) in ${where}`);
  return { text: typeof from === 'string' ? text.split(from).join(to) : text.replace(from, to), n };
}

// ------------------------------------------------------------------ 1. live manifest
const liveFiles = walk(LIVE);
const liveManifest = Object.fromEntries(liveFiles.map(f => [f, sha(fs.readFileSync(path.join(LIVE, f)))]));

// ------------------------------------------------------------------ 2. atlas tree (virtual, text kept as utf8)
const A = new Map(); // path under static/atlas -> Buffer
const S3 = path.join(LIVE, 'static/3j'), SR = path.join(LIVE, 'static');
const EXCLUDE = [/^assets\/statements\./, /^assets\/3j-landing-/, /^assets\/3j-entry\.js$/, /^lib\/option3j-landing\.js$/, /^admin\//, /^releases\//, /^atlas-view\.html$/, /^directory\.html$/];
for (const rel of walk(S3)) if (!EXCLUDE.some(x => x.test(rel))) A.set(rel, fs.readFileSync(path.join(S3, rel)));
for (const rel of ['data/3j-model.json', 'data/3j-search-index.json']) if (!A.has(rel)) A.set(rel, fs.readFileSync(path.join(SR, rel)));
const liveView = fs.readFileSync(path.join(S3, 'atlas-view.html'), 'utf8');

// optional neutral data bundle (the swap): replaces everything under data/ with the bundle
let swap = false;
const oldShaByNeutral = new Map();
if (DATA) {
  swap = true;
  for (const k of [...A.keys()]) if (k.startsWith('data/')) A.delete(k);
  for (const rel of walk(DATA)) A.set('data/' + rel, fs.readFileSync(path.join(DATA, rel)));
}

// ------------------------------------------------------------------ 3. merge drops (same relative paths, files only)
const patchLog = [];
// integrator patches on the live module files (live names; an anchor that moved FAILS the build)
if (FEATURES) for (const [file, from, to, expect] of FEATURE_PATCHES) {
  if (!A.has(file)) fail('Feature patch target missing: ' + file);
  const r = replaceAll(A.get(file).toString('utf8'), from, to, file, expect);
  A.set(file, Buffer.from(r.text, 'utf8')); patchLog.push({ file, from: String(from).slice(0, 70), n: r.n, stage: 'feature patch' });
}
const DROPS = ['own', 'drops/grid', 'drops/cad', ...(FEATURES ? ['features'] : [])].map(d => path.join(ROOT, d));
const dropReport = [];
for (const d of DROPS) {
  if (!fs.existsSync(d)) continue;
  for (const rel of walk(d)) {
    if (/^(?:HOOKS\.md|HOOKS\.json|README\.md|extra\.json|index\.template\.html|patches\.mjs|.*\.diff)$/i.test(rel) || rel.startsWith('tests/') || rel.startsWith('.')) continue;
    if (d.endsWith('features') && !/^(?:lib|assets)\//.test(rel)) continue;
    if (/(^|\/)\.\.?(\/|$)/.test(rel)) fail('Bad drop path ' + rel);
    const existed = A.has(rel);
    A.set(rel, fs.readFileSync(path.join(d, rel)));
    dropReport.push({ drop: path.relative(ROOT, d).replace(/\\/g, '/'), file: rel, replaced: existed });
  }
}
const extra = fs.existsSync(path.join(ROOT, 'own/extra.json')) ? JSON.parse(fs.readFileSync(path.join(ROOT, 'own/extra.json'), 'utf8')) : { css: [], modules: [] };
if (FEATURES) for (const f of ['features', 'drops/grid', 'drops/cad']) {
  const p = path.join(ROOT, f, 'extra.json'); if (!fs.existsSync(p)) continue;
  const x = JSON.parse(fs.readFileSync(p, 'utf8')); extra.css = [...(extra.css || []), ...(x.css || [])]; extra.modules = [...(extra.modules || []), ...(x.modules || [])];
}

// ------------------------------------------------------------------ 4. anchored patches (fail if an anchor moved)
function patch(file, from, to, expect = 1) {
  if (!A.has(file)) { patchLog.push({ file, skipped: 'file absent' }); return; }
  const r = replaceAll(A.get(file).toString('utf8'), from, to, file, expect);
  A.set(file, Buffer.from(r.text, 'utf8')); patchLog.push({ file, from: String(from).slice(0, 70), n: r.n });
}
// no PDFs on "/": the sheets are stamped with the old name inside; they return when 3L sheets exist
patch('lib/atlas-pane.js', "pdf.hidden=!floorReady()||!safePath(path,'pdf');", 'pdf.hidden=true;');
patch('lib/b3d-3j-webgl-fallback.js', 'pdf.hidden = false;', 'pdf.hidden = true;');
// result links stay on this page ("/") instead of the old viewer path
patch('lib/b3d-3j-directory.js', "new URL(client?release.viewer:'/building-3d.html',location.origin+'/')", "new URL('" + (AT ? '/' + AT : '/') + "',location.origin+'/')");
// the guided tour only starts on its old paths; "/" is the new home
patch('assets/atlas-tutorial.js', '/^(?:\\/3j(?:\\/|$)|\\/3j-preview(?:\\/|$)|\\/nariman-atlas(?:\\/|$))/i.test(location.pathname)', AT ? '/^\\/' + AT + '(?:\\/|$)/i.test(location.pathname)' : "location.pathname==='/'");
// no release id in the address bar
patch('lib/b3d-core.js', 'if (!EXTRA.issue) EXTRA.issue=release.id;', '');
patch('lib/b3d-core.js', "'x.issue':B3D.client3j.release.id", "'x.issue':null");
patch('lib/b3d-3j-directory.js', "h.set('x.issue',release.id);", '');
// the schedule pin lived in a script attribute of the page; it is now a constant in the modules (no hash text in the page source)
const TOTALS_SHA = (liveView.match(/data-total-sha256="([a-f0-9]{64})"/) || [])[1] || fail('totals pin not found in the live page');
patch('lib/atlas-grade-tree.js', "document.querySelector('script[data-atlas-total]')?.dataset.totalSha256 || ''", `'${TOTALS_SHA}'`);
patch('lib/atlas-tender-total.js', 'const mark=setup?.dataset.totalSha256||\'\';', `const mark='${TOTALS_SHA}';`);
patch('lib/atlas-tender-floor-evidence.js', "&&isSha(tag.dataset.totalSha256)\n    ? tag.dataset.totalSha256 : null;", `\n    ? '${TOTALS_SHA}' : null;`);
// other options' names inside drawing text map to this option's name
patch('lib/b3d-core.js', '3[GHIK]', '3[GHIJK]', 3);
// a row may list more outlines than 126 (the 3L programme rows have 300)
patch('lib/atlas-tender-total-data.js', 'r.locations.length>126', 'r.locations.length>400');
// the figures schedule (Option 3L figures) is a summary table: no level / source columns, no detail page
if (L3) {
  patch('lib/atlas-tender-total.js', "'Reported or verified level','Tender source'];", "...(s.id==='option-3l-figures'?[]:['Reported or verified level','Tender source'])];");
  patch('lib/atlas-tender-total.js', "documentedLevels(row)||level,where(row)];", "...(s.id==='option-3l-figures'?[]:[documentedLevels(row)||level,where(row)])];");
  patch('lib/atlas-tender-total.js', "const where=r=>r.source.register+' · '+(r.source.page?'Page '+r.source.page:'Exact PDF page not verified')+' · Row '+r.source.rowId;", "const where=r=>r.source.register==='Option 3L register items'?r.source.register:r.source.register+' · '+(r.source.page?'Page '+r.source.page:'Exact PDF page not verified')+' · Row '+r.source.rowId;");
  patch('lib/atlas-tender-total.js', "go.dataset.totalRow=row.id;go.setAttribute('aria-label','Details for '+row.name);name.append(go);tr.append(name);", "go.dataset.totalRow=row.id;go.setAttribute('aria-label','Details for '+row.name);name.append(s.id==='option-3l-figures'?document.createTextNode(row.name):go);tr.append(name);");
}
// wording
patch('lib/atlas-tender-total.js', 'Reported in 3J;', 'Reported in this drawing;');
patch('lib/atlas-tender-total.js', 'documented 3J locations', 'documented locations');
patch('assets/atlas-tutorial.js', '3J viewer tutorial', 'Viewer tutorial', 2);
for (const [f, from, to, n] of WORDING) patch(f, from, to, n);
for (const [f, re, to, n] of WORDING_RE) patch(f, re, to, n);

// ------------------------------------------------------------------ 5. neutral names and wording (code)
const DATA_DIR_RULES = [['data/3j-release.json', 'data/catalog.json'], ['data/3j-', 'data/']];
function finalPath(rel) {
  if (rel.startsWith('data/')) {
    if (rel === 'data/3j-release.json') return 'data/catalog.json';
    return rel.startsWith('data/3j-') ? 'data/' + rel.slice('data/3j-'.length) : rel;
  }
  const base = rel.split('/').pop();
  const nb = base.replace(/^option3j-/, 'option-').replace(/^b3d-3j-/, 'b3d-').replace(/^3j-/, '');
  return rel.slice(0, rel.length - base.length) + nb;
}
const FILE_RENAMES = []; // [oldPath, newPath] under atlas/
for (const rel of [...A.keys()]) { const n = finalPath(rel); if (n !== rel) FILE_RENAMES.push([rel, n]); }
const seenFinal = new Set();
for (const rel of A.keys()) { const n = finalPath(rel); if (seenFinal.has(n)) fail('Rename collision at ' + n); seenFinal.add(n); }
// file-name tokens for code (data paths are handled by DATA_DIR_RULES)
const fileTokenRules = FILE_RENAMES.filter(([o]) => !o.startsWith('data/')).map(([o, n]) => [o.split('/').pop(), n.split('/').pop()]).sort((a, b) => b[0].length - a[0].length);

// shipped code carries no developer notes: full-line // comments and block comments that start a line are removed
// (vendor files untouched; every module is syntax-checked afterwards)
const VENDOR = /^lib\/(?:three\.module\.min|OrbitControls)\.js$/;
function stripComments(file, t) {
  if (VENDOR.test(file)) return t;
  if (file.endsWith('.css')) return t.replace(/\/\*[\s\S]*?\*\//g, '');
  if (/\.m?js$/.test(file)) return t.replace(/^[ \t]*\/\*[\s\S]*?\*\/[ \t]*\r?\n?/gm, '').replace(/^[ \t]*\/\/[^\n]*\n/gm, '');
  return t;
}
const dataSanitised = { annotationsRemoved: 0 };
const idMap = new Map();
function shortId(full) {
  const short = 'r-' + full.slice(0, 12);
  if (idMap.has(short) && idMap.get(short) !== full) fail('Short id collision ' + short);
  idMap.set(short, full);
  return short;
}
function neutralCode(file, t) {
  t = t.split('3j-preview-RELEASEID').join('rel-RELEASEID');
  if (!swap || true) for (const [a, b] of DATA_DIR_RULES) t = t.split(a).join(b);
  for (const [o, n] of fileTokenRules) t = t.replace(new RegExp('(?<![A-Za-z0-9_.-])' + o.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), n);
  t = t.replace(/\/3j\/(assets|lib|data)\//g, '/atlas/$1/');
  t = t.split('opt3j-final').join('current-final').split('opt3jfinal').join('current');
  t = t.split('option3jStandalone').join('atlasStandalone').split('option3j-standalone').join('atlas-standalone');
  t = t.replace(/\b3j-([0-9a-f]{24})\b/g, (m, h) => shortId(h));
  t = t.split('Option 3J').join('Option 3L').split('OPTION 3J').join('OPTION 3L');
  t = t.replace(/(?<![A-Za-z0-9])3J(?![A-Za-z0-9])/g, '3L');
  return t;
}

// ------------------------------------------------------------------ 6. data (copy mode only) and pins
function neutralData(file, t) {
  // the copy's search rows carry a note about an earlier plan in some titles; viewer text must not
  t = t.replace(/ \(3[GHIK] plan\)/g, () => { dataSanitised.annotationsRemoved++; return ''; });
  t = t.split('3j-preview-RELEASEID').join('rel-RELEASEID');
  for (const [a, b] of DATA_DIR_RULES) t = t.split(a).join(b);
  t = t.replace(/\b3j-([0-9a-f]{24})\b/g, (m, h) => shortId(h));
  return t;
}

const staged = new Map(); // final path -> {text|buf, oldSha}
const oldShas = new Map(); // final path -> Set of shas it had before
for (const [rel, buf] of A) {
  const finalRel = finalPath(rel);
  let out = buf;
  const isData = rel.startsWith('data/');
  if (isText(rel) && !rel.endsWith('.svg')) {
    let t = buf.toString('utf8');
    if (isData) { if (!swap) t = neutralData(rel, t); }
    else t = stripComments(rel, neutralCode(rel, t));
    if (rel === 'data/3j-release.json' && !swap) t = replaceAll(t, '"label":"Option 3J"', '"label":"Option 3L"', rel, 1).text;
    if (rel === 'data/3j-search-index.json' && !swap) t = replaceAll(t, '"option":"3J"', '"option":"3L"', rel, 1).text;
    out = Buffer.from(t, 'utf8');
  }
  staged.set(finalRel, out);
  oldShas.set(finalRel, new Set([sha(buf)]));
}

// (a data-specific step that cleans two plan drawings is not part of the public package; it is switched on by ATLAS_PLAN_NOTE)
const PLAN_NOTE = process.env.ATLAS_PLAN_NOTE || '', PLAN_NOTE_NEW = process.env.ATLAS_PLAN_NOTE_NEW || '';
const planDir = path.join(LIVE, 'static/releases/3j-preview-RELEASEID/plans');
const planCopies = new Set();
for (const lvl of (PLAN_NOTE ? [49, 50] : [])) {
  const f = path.join(planDir, 'LVL-' + lvl + '.svg'); if (!fs.existsSync(f)) continue;
  const buf = fs.readFileSync(f), txt = buf.toString('utf8');
  if (!Buffer.from(txt, 'utf8').equals(buf)) fail('LVL-' + lvl + '.svg is not plain UTF-8');
  const n = txt.split(PLAN_NOTE).length - 1; if (n !== 1) fail('Plan note in LVL-' + lvl + '.svg found ' + n + 'x (expected 1)');
  staged.set('plans/LVL-' + lvl + '.svg', Buffer.from(txt.replace(PLAN_NOTE, PLAN_NOTE_NEW), 'utf8')); oldShas.set('plans/LVL-' + lvl + '.svg', new Set([sha(buf)])); planCopies.add('LVL-' + lvl + '.svg');
}

// 3L data: the verified outlines, the audit and the tender rows come from the data owner's catalog (the old digests stay in oldShas, so every pin follows)
let l3report = null;
if (L3) {
  if (swap) fail('--l3 and --data cannot be combined');
  const r = convertL3({ staged, appData: L3 });
  if (!r.ok) fail('3L data rejected:\n  ' + r.problems.slice(0, 30).join('\n  '));
  l3report = r.report;
}

// index.html from the live viewer page
let html = liveView;
html = replaceAll(html, /<!-- atlas-statements:begin -->[\s\S]*?<!-- atlas-statements:end -->\s*/, '', 'index.html', 1).text;
// the tab title and the heading stay "Nariman Point Atlas" on the Option 3L page too
html = replaceAll(html, / data-total-sha256="[a-f0-9]{64}"/, '', 'index.html', 1).text;
html = html.split('"/3j/').join('"/atlas/');
const tags = (extra.css || []).map(h => `<link rel="stylesheet" href="${h}">`).concat((extra.modules || []).map(h => `<script type="module" src="${h}"></script>`)).join('\n');
if (tags) html = replaceAll(html, '</head>', tags + '\n</head>', 'index.html', 1).text;
if (FEATURES) html = addByline(html, 'index.html');   // the credit line: second line of the brand block, absolutely positioned (no layout room)
html = neutralCode('index.html', html);
staged.set('index.html', Buffer.from(html, 'utf8'));
oldShas.set('index.html', new Set([sha(Buffer.from(liveView))]));

// pins: every 64-hex pin of a file that changed is carried to its new value, to a fixed point
const known = new Map([...oldShas].map(([k, s]) => [k, new Set(s)]));
const lastSha = new Map([...staged].map(([k, b]) => [k, sha(b)]));
for (const [k, s] of known) s.add(lastSha.get(k));
let rounds = 0;
for (; rounds < 30; rounds++) {
  let changed = false;
  for (const [k, b] of staged) {
    const cur = sha(b);
    if (cur === lastSha.get(k)) continue;
    changed = true; lastSha.set(k, cur); known.get(k).add(cur);
  }
  for (const [k, olds] of known) {
    const cur = lastSha.get(k);
    for (const [other, b] of staged) {
      if (other === k || !isText(other) || other.endsWith('.svg')) continue;
      if (swap && other.startsWith('data/')) continue;
      let t = b.toString('utf8'), hit = false;
      for (const o of olds) if (o !== cur && t.includes(o)) { t = t.split(o).join(cur); hit = true; }
      if (hit) { staged.set(other, Buffer.from(t, 'utf8')); changed = true; }
    }
  }
  for (const [k, b] of staged) { const c = sha(b); if (c !== lastSha.get(k)) { lastSha.set(k, c); known.get(k).add(c); changed = true; } }
  if (!changed) break;
}
if (rounds >= 30) fail('Pins did not settle');

// ------------------------------------------------------------------ 7. output folder
const PENDING = path.join(RUN_DIR, '.vercel', 'output.pending');
const FINAL = path.join(RUN_DIR, '.vercel', 'output');
fs.mkdirSync(PENDING, { recursive: true });
for (const f of liveFiles) {
  const dest = path.join(PENDING, f);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(path.join(LIVE, f), dest, fs.constants.COPYFILE_EXCL);
}
for (const [rel, b] of staged) {
  const dest = path.join(PENDING, 'static/atlas', rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, b, { flag: 'wx' });
}
// ---- 7b. deploy variant B: the live /3J tree gets the locked zoom code (the same merge as the local 3J work copy, without anything local-only)
const changed3j = new Map();   // output-relative path -> { change, why }
if (ZOOM3J) {
  const S3 = path.join(PENDING, 'static', '3j');
  for (const [file, from, to, expect] of FEATURE_PATCHES) {
    const f = path.join(S3, file); if (!fs.existsSync(f)) fail('Zoom patch target missing in /3J: ' + file);
    const t = fs.readFileSync(f, 'utf8'), n = t.split(from).length - 1; if (n !== expect) fail('Zoom patch in /3J ' + file + ' found ' + n + 'x, expected ' + expect + ': ' + String(from).slice(0, 80));
    fs.writeFileSync(f, t.split(from).join(to)); changed3j.set('static/3j/' + file, { change: 'changed', why: 'integrator patch on the live module (Show units / Show floor buttons, units-lit status lines, floor info: many outlines at once)' });
  }
  const SKIP = /^(?:HOOKS\.md|HOOKS\.json|README\.md|extra\.json|index\.template\.html|patches\.mjs|.*\.diff)$/i;
  for (const [dir, who] of [['features', 'integrator'], ['drops/grid', 'the plan-zoom module'], ['drops/cad', 'the 3D block-view module']]) {
    const src = path.join(ROOT, dir); if (!fs.existsSync(src)) continue;
    for (const rel of walk(src)) {
      if (SKIP.test(path.basename(rel)) || rel.startsWith('tests/') || rel.split('/').some(p => p.startsWith('.'))) continue;
      if (dir === 'features' && !/^(?:lib|assets)\//.test(rel)) continue;
      const dest = path.join(S3, rel), existed = fs.existsSync(dest); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(path.join(src, rel), dest);
      changed3j.set('static/3j/' + rel, { change: existed ? 'changed' : 'added', why: (existed ? 'replaced by the ' : 'new file of the ') + who + ' ' + (rel === 'assets/credit.css' ? 'credit line style (absolutely positioned under the heading, no layout room)' : /atlas-plan-zoom|atlas-pane|atlas-grade|atlas-selected-req|atlas-tender-plan-link|b3d-3j-directory/.test(rel) ? '2D plan zoom / Show units in the plan and the Grades tree' : /atlas-block-view/.test(rel) ? '3D floor framing and Show units in 3D' : 'floor click, floor info, units focus, visible stage, Clear highlight') });
    }
  }
  if (CLEAN_LOCKED) for (const [file, from, to] of COMMENT_CLEANUP) {
    const f = path.join(S3, file), t = fs.readFileSync(f, 'utf8'); if (t.split(from).length !== 2) fail('Comment cleanup anchor not found exactly once in ' + file + ': ' + from);
    fs.writeFileSync(f, t.replace(from, () => to)); const w = changed3j.get('static/3j/' + file); if (w && !/comment/.test(w.why)) w.why += ' (+ a reference numbers / date in a COMMENT reworded; code identical)';
  }
  const pageFile = path.join(S3, 'atlas-view.html'); let page = fs.readFileSync(pageFile, 'utf8');
  const fx = [path.join(ROOT, 'features', 'extra.json'), path.join(ROOT, 'drops/grid/extra.json'), path.join(ROOT, 'drops/cad/extra.json')].filter(fs.existsSync).map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
  const css3 = fx.flatMap(x => x.css || []), mods3 = fx.flatMap(x => x.modules || []);
  if (page.split('</head>').length !== 2) fail('/3J page: </head> not found exactly once');
  page = page.replace('</head>', css3.map(h => '<link rel="stylesheet" href="' + h + '">').concat(mods3.map(h => '<script type="module" src="' + h + '"></script>')).join('\n') + '\n</head>');
  page = addByline(page, '/3J page');   // the credit line: second line of the brand block, absolutely positioned (no layout room)
  fs.writeFileSync(pageFile, page); changed3j.set('static/3j/atlas-view.html', { change: 'changed', why: 'tags for the added zoom stylesheets and modules (' + css3.length + ' css, ' + mods3.length + ' module scripts) before </head>, and the credit line (second line of the brand block)' });
  for (const h of [...css3, ...mods3]) if (!fs.existsSync(path.join(PENDING, 'static', h))) fail('Tag in /3J points at a missing file: ' + h);
  if (STATEMENTS) {   // the three statements on /3J: patches on the live statements and admin files, the statement texts, and the gate function with the fourth key
    for (const [rel, what] of [...applyStatements({ out: PENDING, root: ROOT }), ...applyGate({ out: PENDING })]) { const live = rel in liveManifest; changed3j.set(rel, { change: live ? 'changed' : 'added', why: what }); }
  }
}
// project link (private ids) is copied beside the output, never inside it
const liveProject = path.join(LIVE, '..', 'project.json');
if (fs.existsSync(liveProject)) fs.copyFileSync(liveProject, path.join(RUN_DIR, '.vercel', 'project.json'));

// ------------------------------------------------------------------ 8. routes
const cfg = JSON.parse(fs.readFileSync(path.join(LIVE, 'config.json'), 'utf8'));
const idxRoot = cfg.routes.findIndex(r => r.src === '/' && r.status === 302);
if (idxRoot < 0) fail('Old "/" redirect rule not found');
const NOCACHE = { 'Cache-Control': 'no-cache' };
const newRoutes = [
  ...(AT ? [{ src: '/' + AT_PAT + '/?', dest: '/atlas/index.html', headers: NOCACHE }, { src: '/' + AT_PAT + '/(?:3D(?:/floor/-?[0-9]+)?/?)', dest: '/atlas/index.html' }] : [{ src: '/', dest: '/atlas/index.html', headers: NOCACHE }]),
  ...(planCopies.size ? [{ src: '/atlas/releases/rel-RELEASEID/plans/(LVL-49|LVL-50)[.]svg', dest: '/atlas/plans/$1.svg' }] : []),
  { src: '/atlas/releases/rel-RELEASEID/(plans|outline|requirements)/(LVL-[0-9-]+[.](?:svg|json))', dest: '/releases/3j-preview-RELEASEID/$1/$2' },
];
const routes = cfg.routes.slice();
routes.splice(idxRoot, AT ? 0 : 1, ...newRoutes);
const newCfg = { ...cfg, routes };
fs.writeFileSync(path.join(PENDING, 'config.json'), JSON.stringify(newCfg, null, 2) + '\n', 'utf8');

// ------------------------------------------------------------------ 9. checks
const problems = [];
// 9a. every pre-existing file is byte-identical except config.json
const outFiles = walk(PENDING);
const outManifest = Object.fromEntries(outFiles.map(f => [f, sha(fs.readFileSync(path.join(PENDING, f)))]));
const NEVER_BASE = /^(?:functions\/|static\/(?:3j\/)?data\/|static\/releases\/|static\/3j\/releases\/|static\/data\/)|\.(?:dwg|pdf)$|ledger/i;   // drawings, model, ledger, data, functions: never
const STATEMENT_FUNCTION_FILES = /^functions\/atlas-gate\.func\/(?:gate\.js|blob-store\.js|data\/3j\/(?:fsi|area|builtup)\.json)$/;   // the only function files that may differ (statement texts, the fourth key), only with --statements
const NEVER = { test: f => NEVER_BASE.test(f) && !(STATEMENTS && STATEMENT_FUNCTION_FILES.test(f)) };
for (const f of liveFiles) if (f !== 'config.json' && outManifest[f] !== liveManifest[f]) { if (!changed3j.has(f)) problems.push('Changed existing file: ' + f); else if (NEVER.test(f)) problems.push('A drawing / model / ledger / data / function file would change: ' + f); }
const addedFiles = outFiles.filter(f => !(f in liveManifest));
for (const f of addedFiles) if (!f.startsWith('static/atlas/') && !changed3j.has(f)) problems.push('Added outside /atlas: ' + f);
for (const [f, w] of changed3j) { if (w.change === 'changed' && !(f in liveManifest)) problems.push('Listed as changed but not in the live tree: ' + f); if (NEVER.test(f)) problems.push('A drawing / model / ledger / data / function file is listed as changed: ' + f); }
// zoom lock on /3J: the served zoom files are the locked ones (comment wording aside, when asked)
if (ZOOM3J) { const lp = CLEAN_LOCKED ? checkServed(ROOT, path.join(PENDING, 'static', '3j'), { cleaned: true }) : checkServed(ROOT, path.join(PENDING, 'static', '3j')); for (const p of lp) (LOCK_CAND ? lockNotes : problems).push(p); }
// 9b. route diff: only the old "/" redirect is replaced; all others untouched and in order
const oldRest = cfg.routes.filter((_, i) => AT || i !== idxRoot).map(r => JSON.stringify(r));
const newRest = routes.filter(r => !newRoutes.includes(r)).map(r => JSON.stringify(r));
if (JSON.stringify(oldRest) !== JSON.stringify(newRest)) problems.push('Existing routes changed');
// 9c. no capital-3J / old revision / pdf path left in served code or html; no file or data name with the old prefix
const leftovers = [], reviewNeeded = [];
for (const [rel, b] of staged) {
  if (!isText(rel) || rel.endsWith('.svg')) continue;
  const t = b.toString('utf8');
  for (const re of [/(?<![A-Za-z0-9])3J(?![A-Za-z0-9])/, /opt3jfinal|opt3j-final/, /\/pdf\/3J\//]) if (re.test(t)) leftovers.push({ file: rel, re: String(re) });
  if (!rel.startsWith('data/') && /Option 3[GHIJK]\b/.test(t)) reviewNeeded.push({ file: rel, note: 'names other options in code strings; browser text scan decides' });
}
for (const l of leftovers) problems.push('Old wording left: ' + l.file + ' ' + l.re);
// 9d. every relative or absolute reference in index.html, and every literal data/ path in code, exists
const have = new Set(staged.keys());
const absentInLive = new Set();
const refs = [...html.matchAll(/(?:src|href)="(\/atlas\/[^"]+)"/g)].map(m => m[1].slice('/atlas/'.length));
for (const r of refs) if (!have.has(r)) problems.push('Missing referenced file: ' + r);
for (const [rel, b] of staged) {
  if (!/^(?:lib|assets)\/.*\.js$/.test(rel)) continue;
  const t = b.toString('utf8');
  for (const m of t.matchAll(/(?:from\s+|import\(\s*)['"](\.\.?\/[^'"]+)['"]/g)) {
    const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
    if (!have.has(target)) problems.push(`Missing module ${m[1]} imported by ${rel}`);
  }
  for (const m of t.matchAll(/['"`](data\/[A-Za-z0-9_./-]+\.json)['"`]/g)) {
    if (have.has(m[1])) continue;
    const p = m[1].slice('data/'.length);
    const inLive = [`static/3j/data/${p}`, `static/data/${p}`, `static/3j/data/3j-${p}`, `static/data/3j-${p}`].some(x => x in liveManifest);
    if (inLive) problems.push(`Missing data file ${m[1]} named in ${rel}`);
    else absentInLive.add(m[1]);
  }
}
// 9g. every shipped module still parses
{
  const tmp = path.join(ROOT, 'work', 'syntax-' + RUN);
  fs.mkdirSync(tmp, { recursive: true });
  for (const [rel, b] of staged) {
    if (!/^(?:lib|assets)\/[^/]+\.js$/.test(rel)) continue;
    const f = path.join(tmp, rel.replace(/\//g, '__') + '.mjs');
    fs.writeFileSync(f, b);
    try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { problems.push('Syntax error after rewrite: ' + rel + ' ' + String(e.stderr || e.message).split('\n').slice(0, 4).join(' | ').slice(0, 300)); }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
// 9h. nothing local-only may be in an output meant for Vercel: the Features button and its list, the test-server shim tag, the work-copy marker
{
  const LOCAL_ONLY = /local-features|__local-shim|sha256-shim|LOCAL-WORK-COPY|\/local\/features/i;
  const names = [...liveFiles, ...staged.keys().map(k => 'static/atlas/' + k)];
  for (const n of names) if (LOCAL_ONLY.test(n)) problems.push('Local-only file in a deploy build: ' + n);
  const TEXT = /\.(?:m?js|cjs|css|html?|json|txt|md|svg)$/i;
  for (const [rel, b] of staged) if (TEXT.test(rel) && LOCAL_ONLY.test(b.toString('utf8'))) problems.push('Local-only text in a deploy build: static/atlas/' + rel);
  for (const f of liveFiles) if (f !== 'config.json' && TEXT.test(f) && f.startsWith('static/') && !f.includes('/releases/') && LOCAL_ONLY.test(fs.readFileSync(path.join(LIVE, f), 'utf8'))) problems.push('Local-only text in the live base: ' + f);
  if (LOCAL_ONLY.test(JSON.stringify(routes))) problems.push('Local-only name in the routes');
  if (ZOOM3J) for (const f of outFiles) { if (!f.startsWith('static/')) continue; if (LOCAL_ONLY.test(f)) problems.push('Local-only file in the output: ' + f); if (changed3j.has(f) && TEXT.test(f) && LOCAL_ONLY.test(fs.readFileSync(path.join(PENDING, f), 'utf8'))) problems.push('Local-only text in a changed /3J file: ' + f); }
}
// 9i. nothing a reader could see names the owner, gives a date or a reference numbers: every served text file and the aliased plan, outline and requirement files
{
  const hits = [];
  for (const [rel, b] of staged) if (isScannable(rel)) hits.push(...scanText('atlas/' + rel, b.toString('utf8')));
  const relRoot = path.join(LIVE, 'static/releases/3j-preview-RELEASEID');
  for (const sub of ['plans', 'outline', 'requirements']) {
    const dir = path.join(relRoot, sub); if (!fs.existsSync(dir)) continue;
    for (const name of fs.readdirSync(dir)) { if (!/^LVL-[0-9-]+\.(?:svg|json)$/.test(name) || (sub === 'plans' && planCopies.has(name))) continue; hits.push(...scanText('releases/' + sub + '/' + name, fs.readFileSync(path.join(dir, name), 'utf8'))); }
  }
  if (ZOOM3J) for (const [f] of changed3j) if (isScannable(f) && (!f.startsWith('functions/') || f.startsWith('functions/atlas-gate.func/data/3j/'))) hits.push(...scanText(f, fs.readFileSync(path.join(PENDING, f), 'utf8')));   // the statement stocks are served through the API; the function source is not served
  for (const h of hits.slice(0, 30)) problems.push('Served text: ' + h.file + ' [' + h.rule + '] ' + h.context);
  if (hits.length > 30) problems.push('… and ' + (hits.length - 30) + ' more hits in served files');
}
// 9k. zoom lock: the drops and features that this build merges are the locked zoom files, byte for byte
if (FEATURES) for (const p of checkSources(ROOT)) (LOCK_CAND ? lockNotes : problems).push(p);
// 9j. no digest is carried: every plan as "/" serves it (own cleaned copy, else the 3J file behind the route) hashes to the digest model.json names, and the digest of an edited original is named nowhere
{
  const model = JSON.parse(staged.get('data/model.json').toString('utf8')), relPlans = path.join(LIVE, 'static/releases/3j-preview-RELEASEID/plans');
  for (const [lvl, f] of Object.entries(model.floors)) {
    const name = path.posix.basename(f.file), own = staged.get('plans/' + name), file = path.join(relPlans, name);
    const bytes = own || (fs.existsSync(file) ? fs.readFileSync(file) : null); if (!bytes) continue;
    if (sha(bytes) !== f.sha256) problems.push('Plan digest not recomputed: LVL ' + lvl + ' ' + name + ' hashes to ' + sha(bytes).slice(0, 12) + ', model.json names ' + String(f.sha256).slice(0, 12));
  }
  for (const [rel, oldSet] of oldShas) if (rel.startsWith('plans/')) for (const o of oldSet) { if (sha(staged.get(rel)) === o) continue; for (const [r2, b2] of staged) if (isText(r2) && !r2.endsWith('.svg') && b2.toString('utf8').includes(o)) problems.push('Digest of the original ' + rel + ' is still named in ' + r2); }
}
// 9e. no data file mentions a PDF path or a statements route
for (const [rel, b] of staged) if (rel.startsWith('data/') && rel.endsWith('.json') && /\/pdf\//.test(b.toString('utf8'))) problems.push('Data names a PDF: ' + rel);
// 9f. catalog is present and says Option 3L
if (!have.has('data/catalog.json')) problems.push('No data/catalog.json');
else if (!/"label":\s*"Option 3L"/.test(staged.get('data/catalog.json').toString('utf8'))) problems.push('catalog.json label is not Option 3L');

const receipt = {
  run: RUN, builtAt: new Date().toISOString(), live: path.relative(ROOT, LIVE).startsWith('..') ? LIVE : path.relative(ROOT, LIVE),
  swapMode: swap, features: FEATURES, l3: l3report, atlasFiles: staged.size, addedFiles: addedFiles.length, pinRounds: rounds,
  drops: dropReport, patches: patchLog, renamedFiles: FILE_RENAMES.length, extra,
  dataSanitised, idsShortened: idMap.size, reviewNeeded, dataNamedButAbsentInLiveToo: [...absentInLive].sort(),
  problems, pinned: Object.fromEntries([...staged].filter(([k]) => k.startsWith('data/') && !k.includes('/LVL-')).map(([k, b]) => [k, sha(b)])),
  configRoutes: { live: cfg.routes.length, out: routes.length },
  variant: { at: AT || null, zoom3j: ZOOM3J, cleanLockedComments: CLEAN_LOCKED, changedIn3J: [...changed3j].map(([f, w]) => ({ file: f, ...w })) },
};
fs.mkdirSync(path.join(ROOT, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(RUN_DIR, 'BUILD-RECEIPT.json'), JSON.stringify(receipt, null, 2) + '\n');
if (!fs.existsSync(path.join(ROOT, 'evidence/live-manifest.json')))
  fs.writeFileSync(path.join(ROOT, 'evidence/live-manifest.json'), JSON.stringify({ note: 'sha256 of every file of the live output (config.json included); the byte-identity baseline', live: LIVE, files: liveManifest }, null, 1) + '\n');

if (ZOOM3J || AT) {   // every file that differs from the live tree, with both digests and the reason
  const esc = v => '"' + String(v).replace(/"/g, '""') + '"', rows = [['file', 'change', 'live sha256', 'built sha256', 'live bytes', 'built bytes', 'why']];
  for (const f of outFiles.slice().sort()) { const live = f in liveManifest, now = outManifest[f]; if (live && now === liveManifest[f]) continue; if (f === 'config.json') { rows.push([f, 'changed', liveManifest[f], now, fs.statSync(path.join(LIVE, f)).size, fs.statSync(path.join(PENDING, f)).size, 'routes added for the Option 3L page at /' + (AT || '') + ' (every live route unchanged and in order)']); continue; }
    const w = changed3j.get(f); rows.push([f, live ? 'changed' : 'added', live ? liveManifest[f] : '', now, live ? fs.statSync(path.join(LIVE, f)).size : '', fs.statSync(path.join(PENDING, f)).size, w ? w.why : f.startsWith('static/atlas/') ? 'the Option 3L page (new tree under /atlas)' : 'new']); }
  fs.writeFileSync(path.join(ROOT, 'tools', 'deploy-diff-' + RUN + '.csv'), rows.map(r => r.map(esc).join(',')).join('\r\n') + '\r\n');
}
if (lockNotes.length) fs.writeFileSync(path.join(RUN_DIR, 'LOCK-CANDIDATE.txt'), 'LOCK CANDIDATE (built with --lock-candidate): the files below differ from drops\\locked-zoom. This run is for the real-click check by the QA gate only; the lock changes ONLY on the owner\'s approval (node tools/zoom-lock.mjs --update "<word>" <run>), then the run is rebuilt without the flag.\n' + lockNotes.join('\n') + '\n');
if (problems.length) {
  fs.writeFileSync(path.join(RUN_DIR, 'BUILD-FAILED.txt'), problems.join('\n') + '\n');
  console.error('BUILD CHECKS FAILED (' + problems.length + '):\n' + problems.slice(0, 40).join('\n'));
  process.exit(3);
}
fs.renameSync(PENDING, FINAL);
{   // the sha256 manifest of the finished output (beside it, never inside it) and a copy of the diff list
  const files = walk(FINAL), lines = files.map(f => sha(fs.readFileSync(path.join(FINAL, f))) + '  ' + f);
  fs.writeFileSync(path.join(RUN_DIR, 'OUTPUT-MANIFEST.sha256.txt'), lines.join('\n') + '\n');
  const d = path.join(ROOT, 'tools', 'deploy-diff-' + RUN + '.csv'); if (fs.existsSync(d)) fs.copyFileSync(d, path.join(RUN_DIR, 'DIFF-VS-LIVE.csv'));
  const prevFile = arg('prev');
  if (prevFile) {   // the difference list against what is in PRODUCTION now (the previous deployable's manifest), file by file
    const prev = new Map(fs.readFileSync(path.resolve(prevFile), 'utf8').split(/\r?\n/).filter(Boolean).map(l => { const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(l); if (!m) fail('Bad line in the production manifest: ' + l.slice(0, 80)); return [m[2], m[1]]; }));
    const esc = v => '"' + String(v).replace(/"/g, '""') + '"', rows = [['file', 'change', 'production sha256', 'built sha256', 'why']], now = new Map(files.map((f, i) => [f, lines[i].slice(0, 64)]));
    for (const f of [...new Set([...prev.keys(), ...now.keys()])].sort()) { const a = prev.get(f), b = now.get(f); if (a === b) continue; const w = changed3j.get(f); rows.push([f, a && b ? 'changed' : b ? 'added' : 'removed', a || '', b || '', w ? w.why : f.startsWith('static/atlas/') ? 'the Option 3L page (tree under /atlas)' : f === 'config.json' ? 'routes' : '']); }
    fs.writeFileSync(path.join(RUN_DIR, 'DIFF-VS-PRODUCTION.csv'), rows.map(r => r.map(esc).join(',')).join('\r\n') + '\r\n');
    console.log('difference list against the production manifest: ' + (rows.length - 1) + ' files differ (DIFF-VS-PRODUCTION.csv)');
  }
}
console.log(JSON.stringify({ ok: true, output: FINAL, atlasFiles: staged.size, pinRounds: rounds }));
