#!/usr/bin/env node
// LOCAL 3J WORK COPY: the live /3J tree plus the feature files (Show units, floor click, drops from the plan-zoom module and
// the 3D block-view module) plus the local-only Features button. Normal 3J wording. NEVER for deploy: it carries a marker file and
// tools/build-app.mjs refuses to start from it. Nothing is written outside atlas-3l-app\out\<run>\.
//   node tools/build-work.mjs --run <name> [--live <live output dir>]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { PATCHES, POST_PATCHES } from '../features/patches.mjs';
import { convertOutlines } from './lib/outline-data.mjs';
import { checkServed } from './lib/zoom-lock.mjs';
import { applyStatements } from '../features/statements.mjs';
import { addByline } from '../features/credit.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const RUN = arg('run');
const LOCK_CAND = process.argv.includes('--lock-candidate'), lockNotes = [];   // a candidate run may differ from the zoom lock (a new drop under test); it is marked and never final
const fail = m => { console.error('BUILD FAILED: ' + m); process.exit(3); };
if (!RUN || !/^[A-Za-z0-9_-]{1,24}$/.test(RUN)) { console.error('usage: build-work.mjs --run <name> [--live <dir>]'); process.exit(2); }
const LIVE = path.resolve(arg('live') || process.env.ATLAS_BASE_OUTPUT || fail('Give the base output folder: --live <dir> or the ATLAS_BASE_OUTPUT environment variable'));
if (!fs.existsSync(path.join(LIVE, 'config.json'))) fail('Live output not found: ' + LIVE);
if (fs.existsSync(path.join(LIVE, 'static/3j/lib/local-features.js'))) fail('The base must be the production tree, not another work copy.');
const RUN_DIR = path.join(ROOT, 'out', RUN);
if (fs.existsSync(RUN_DIR)) fail('out\\' + RUN + ' exists; pick a new run name.');
const PENDING = path.join(RUN_DIR, '.vercel', 'output.pending'), FINAL = path.join(RUN_DIR, '.vercel', 'output');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const walk = (d, rel = '') => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d, rel ? rel + '/' + e.name : e.name) : [rel ? rel + '/' + e.name : e.name]);

// 1. verbatim copy of production
const liveFiles = walk(LIVE), liveManifest = Object.fromEntries(liveFiles.map(f => [f, sha(fs.readFileSync(path.join(LIVE, f)))]));
fs.mkdirSync(path.dirname(PENDING), { recursive: true });
fs.cpSync(LIVE, PENDING, { recursive: true, errorOnExist: true });
const S3 = path.join(PENDING, 'static', '3j');
const touched = new Map();   // static-relative path -> 'patched' | 'added' | 'replaced by a drop'

// 1b. optional: the data owner's outline data (a folder holding outline-rows.csv and outline-polygons.json) -> catalog files
const outlinesDir = arg('outlines');
const converted = outlinesDir ? (() => {
  const csvF = path.join(path.resolve(outlinesDir), 'outline-rows.csv'), polyF = path.join(path.resolve(outlinesDir), 'outline-polygons.json');
  if (!fs.existsSync(csvF) || !fs.existsSync(polyF)) fail('--outlines needs outline-rows.csv and outline-polygons.json in ' + outlinesDir);
  const r = convertOutlines({ staticDir: path.join(PENDING, 'static'), csvText: fs.readFileSync(csvF, 'utf8'), polygonsJson: JSON.parse(fs.readFileSync(polyF, 'utf8')) });
  if (!r.ok) fail('Outline data rejected:\n  ' + r.problems.slice(0, 30).join('\n  '));
  for (const [k, v] of r.changed) touched.set(k, v);
  return r.report;
})() : null;

// 2. anchored patches
const patchLog = [];
function applyPatches(list, stage) {
for (const [file, from, to, expect] of list) {
  const f = path.join(S3, file);
  if (!fs.existsSync(f)) fail('Patch target missing: ' + file);
  let t = fs.readFileSync(f, 'utf8'), n = t.split(from).length - 1;
  if (n !== expect) fail(`Patch anchor in ${file} found ${n}x, expected ${expect}: ${from.slice(0, 90)}`);
  fs.writeFileSync(f, t.split(from).join(to));
  touched.set('static/3j/' + file, touched.has('static/3j/' + file) ? touched.get('static/3j/' + file) + ' + ' + stage : 'patched'); patchLog.push({ stage, file, anchor: from.slice(0, 60), count: n });
}
}
applyPatches(PATCHES, 'patched');

// 3. feature files, drops, local overlay (same relative paths under static/3j)
const SKIP = /^(?:HOOKS\.md|HOOKS\.json|README\.md|extra\.json|index\.template\.html|.*\.diff)$/i;
function addTree(src, label, onlyUnder) {
  if (!fs.existsSync(src)) return;
  for (const rel of walk(src)) {
    if (SKIP.test(path.basename(rel)) || rel.startsWith('tests/') || rel.split('/').some(p => p.startsWith('.'))) continue;
    if (onlyUnder && !/^(?:lib|assets)\//.test(rel)) continue;
    const dest = path.join(S3, rel), key = 'static/3j/' + rel, existed = fs.existsSync(dest);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(src, rel), dest);
    touched.set(key, existed ? (touched.get(key) === 'patched' ? 'patched, then replaced by ' + label : 'replaced by ' + label) : 'added (' + label + ')');
  }
}
addTree(path.join(ROOT, 'features'), 'features', true);
addTree(path.join(ROOT, 'drops', 'grid'), 'drops/grid', false);
addTree(path.join(ROOT, 'drops', 'cad'), 'drops/cad', false);
applyPatches(POST_PATCHES, 'integrator rule on the merged drop');
for (const [rel, what] of applyStatements({ out: PENDING, root: ROOT })) touched.set(rel, what);   // the three statements: FSI statement under 33(19), Built-up statement, Construction area
addTree(path.join(ROOT, 'local'), 'local overlay', true);
fs.rmSync(path.join(S3, 'features.json'), { force: true });   // the list is served by the local server from local\, never copied into the output

// 4. tags in the page
const extra = JSON.parse(fs.readFileSync(path.join(ROOT, 'features', 'extra.json'), 'utf8'));
const dropExtra = ['grid', 'cad'].map(d => path.join(ROOT, 'drops', d, 'extra.json')).filter(fs.existsSync).map(f => JSON.parse(fs.readFileSync(f, 'utf8')));
const css = [...(extra.css || []), ...dropExtra.flatMap(x => x.css || []), '/3j/assets/local-features.css'];
const mods = [...(extra.modules || []), ...dropExtra.flatMap(x => x.modules || []), '/3j/lib/local-features.js'];
const pageFile = path.join(S3, 'atlas-view.html');
let html = fs.readFileSync(pageFile, 'utf8');
if (html.split('</head>').length !== 2) fail('atlas-view.html: </head> not found exactly once');
const tags = css.map(h => `<link rel="stylesheet" href="${h}">`).concat(mods.map(h => `<script type="module" src="${h}"></script>`)).join('\n');
html = html.replace('</head>', tags + '\n</head>');
html = addByline(html, 'atlas-view.html');   // the credit line: second line of the brand block, absolutely positioned (no layout room)
fs.writeFileSync(pageFile, html); touched.set('static/3j/atlas-view.html', 'patched (tags, credit line)');

// 5. checks
const problems = [];
const nowFiles = walk(PENDING), nowSet = new Set(nowFiles);
for (const f of liveFiles) {
  if (!nowSet.has(f)) { problems.push('Missing: ' + f); continue; }
  if (sha(fs.readFileSync(path.join(PENDING, f))) !== liveManifest[f] && !touched.has(f)) problems.push('Changed without a patch: ' + f);
}
for (const f of nowFiles) if (!(f in liveManifest) && !touched.has(f)) problems.push('Added without record: ' + f);
for (const f of nowFiles) if (!(f in liveManifest) && !f.startsWith('static/3j/') && !f.startsWith('functions/atlas-gate.func/data/3j/')) problems.push('Added outside static/3j and the statement stocks: ' + f);
for (const p of checkServed(ROOT, S3)) (LOCK_CAND ? lockNotes : problems).push(p);   // zoom lock: the zoom / camera files are byte-identical to the locked ones
const tmp = path.join(ROOT, 'work', 'syntax-' + RUN); fs.mkdirSync(tmp, { recursive: true });
for (const [k] of touched) {
  if (!/\.js$/.test(k)) continue;
  const f = path.join(tmp, k.replace(/\//g, '__') + '.mjs'); fs.copyFileSync(path.join(PENDING, k), f);
  try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { problems.push('Syntax error: ' + k + ' ' + String(e.stderr || e.message).split('\n').slice(0, 3).join(' | ').slice(0, 260)); }
}
fs.rmSync(tmp, { recursive: true, force: true });
for (const [k] of touched) {
  if (!/^static\/3j\/lib\/.*\.js$/.test(k)) continue;
  const t = fs.readFileSync(path.join(PENDING, k), 'utf8');
  for (const m of t.matchAll(/(?:from\s+|import\(\s*)['"](\.\/[^'"]+)['"]/g)) if (!nowSet.has('static/3j/lib/' + m[1].slice(2))) problems.push(`Missing module ${m[1]} imported by ${k}`);
}
for (const h of [...css, ...mods]) if (!nowSet.has('static' + h)) problems.push('Tag points at a missing file: ' + h);
const receipt = { run: RUN, kind: 'LOCAL 3J WORK COPY, not for deploy', builtAt: new Date().toISOString(), base: 'production tree (byte-identical except the listed files)', liveFiles: liveFiles.length,
  touched: Object.fromEntries([...touched].sort()), patches: patchLog, outlineData: converted, tags: { css, mods }, problems };
fs.writeFileSync(path.join(RUN_DIR, 'LOCAL-WORK-COPY-NOT-FOR-DEPLOY.txt'), 'This folder is a local work copy of /3J with local-only files (Features button, test helpers).\nIt must never be deployed. tools/build-app.mjs refuses to build from it and fails if any local-only file reaches a deploy build.\n');
fs.writeFileSync(path.join(RUN_DIR, 'BUILD-RECEIPT-WORK.json'), JSON.stringify(receipt, null, 2) + '\n');
if (problems.length) { fs.writeFileSync(path.join(RUN_DIR, 'BUILD-FAILED.txt'), problems.join('\n') + '\n'); console.error('BUILD CHECKS FAILED (' + problems.length + '):\n' + problems.slice(0, 30).join('\n')); process.exit(3); }
if (lockNotes.length) fs.writeFileSync(path.join(RUN_DIR, 'LOCK-CANDIDATE.txt'), 'LOCK CANDIDATE (built with --lock-candidate): the files below differ from drops\\locked-zoom. This run is for the real-click check by the QA gate only. The lock changes ONLY on the owner\'s approval: node tools/zoom-lock.mjs --update "<word>" <run>; then rebuild without the flag.\n' + lockNotes.join('\n') + '\n');
fs.renameSync(PENDING, FINAL);
console.log(JSON.stringify({ ok: true, output: FINAL, touched: touched.size, patches: patchLog.length }));
