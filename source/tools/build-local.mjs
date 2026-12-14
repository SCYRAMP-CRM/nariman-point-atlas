#!/usr/bin/env node
// LOCAL COMBINED COPY for ONE port (the owner's order: keep 3J as the / branch, not 3L): "/" and "/3J" = the local 3J work copy (e.g. w26), "/3L" = the Option 3L home page (a deploy-style build, e.g. d10).
// Never for deploy (marker file; tools/build-app.mjs refuses to start from it and fails on any local-only file).
//   node tools/build-local.mjs --run <name> --work <work run> --home <home run>
import fs from 'node:fs';
import path from 'node:path';
import { checkServed } from './lib/zoom-lock.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const arg = n => { const i = process.argv.indexOf('--' + n); return i < 0 ? undefined : process.argv[i + 1]; };
const fail = m => { console.error('BUILD FAILED: ' + m); process.exit(3); };
const RUN = arg('run'), WORK = arg('work'), HOME = arg('home');
if (!RUN || !WORK || !HOME || ![RUN, WORK, HOME].every(n => /^[A-Za-z0-9_-]{1,24}$/.test(n))) { console.error('usage: build-local.mjs --run <name> --work <work run> --home <home run>'); process.exit(2); }
const workOut = path.join(ROOT, 'out', WORK, '.vercel', 'output'), homeOut = path.join(ROOT, 'out', HOME, '.vercel', 'output');
for (const d of [workOut, homeOut]) if (!fs.existsSync(path.join(d, 'config.json'))) fail('Not a finished build: ' + d);
if (!fs.existsSync(path.join(ROOT, 'out', WORK, 'LOCAL-WORK-COPY-NOT-FOR-DEPLOY.txt'))) fail(WORK + ' is not a work copy (no marker).');
if (fs.existsSync(path.join(homeOut, 'static/3j/lib/local-features.js'))) fail(HOME + ' already carries local-only files.');
const RUN_DIR = path.join(ROOT, 'out', RUN);
if (fs.existsSync(RUN_DIR)) fail('out\\' + RUN + ' exists; pick a new run name.');
const PENDING = path.join(RUN_DIR, '.vercel', 'output.pending'), FINAL = path.join(RUN_DIR, '.vercel', 'output');
fs.mkdirSync(path.dirname(PENDING), { recursive: true });
fs.cpSync(workOut, PENDING, { recursive: true, errorOnExist: true });
if (fs.existsSync(path.join(PENDING, 'static', 'atlas'))) fail('The work copy already has static/atlas.');
fs.cpSync(path.join(homeOut, 'static', 'atlas'), path.join(PENDING, 'static', 'atlas'), { recursive: true, errorOnExist: true });
// routes: the work copy's own, with its old "/" redirect replaced: "/" serves the 3J page exactly like "/3J" (same dest and headers), "/3L" serves the Option 3L page (+ the plan aliases of the home build)
const wc = JSON.parse(fs.readFileSync(path.join(workOut, 'config.json'), 'utf8')), hc = JSON.parse(fs.readFileSync(path.join(homeOut, 'config.json'), 'utf8'));
const homeOnly = r => (r.src === '/' && r.dest) || /^\/atlas\/releases\//.test(r.src || '');
const oldRoot = r => r.src === '/' && r.status;
const hRest = hc.routes.filter(r => !homeOnly(r)), wRest = wc.routes.filter(r => !oldRoot(r));
if (JSON.stringify(hRest) !== JSON.stringify(wRest)) fail('The home build routes differ from the work copy routes beyond its "/" rule and the plan aliases.');
const idxRoot = wc.routes.findIndex(oldRoot), page3j = wc.routes.find(r => r.src === '/3[jJ]/?');
if (idxRoot < 0 || !page3j) fail('The old "/" rule or the 3J page rule was not found in the work copy.');
const homeRule = hc.routes.find(r => r.src === '/' && r.dest), aliases = hc.routes.filter(r => /^\/atlas\/releases\//.test(r.src || ''));
const routes = wc.routes.slice();
routes.splice(idxRoot, 1,
  { src: '/3[lL]/?', dest: homeRule.dest, headers: homeRule.headers },
  { src: '/3[lL]/(?:3D(?:/floor/-?[0-9]+)?/?)', dest: homeRule.dest },
  ...aliases,
  { src: '/', dest: page3j.dest, headers: page3j.headers });
fs.writeFileSync(path.join(PENDING, 'config.json'), JSON.stringify({ ...wc, routes }, null, 2) + '\n');
// the guided tour of the home page starts at "/3L" (its own test said "/"; this copy only)
{ const f = path.join(PENDING, 'static/atlas/assets/atlas-tutorial.js'), t = fs.readFileSync(f, 'utf8'), from = "location.pathname==='/'"; if (t.split(from).length !== 2) fail('The home tutorial path test was not found exactly once.'); fs.writeFileSync(f, t.replace(from, '/^\\/3L(?:\\/|$)/i.test(location.pathname)')); }

fs.writeFileSync(path.join(RUN_DIR, 'LOCAL-WORK-COPY-NOT-FOR-DEPLOY.txt'), '"/" and "/3J" from ' + WORK + ' and "/3L" from ' + HOME + ' (local work copy with local-only files).\nNever deploy this folder. tools/build-app.mjs refuses to build from it.\n');
fs.writeFileSync(path.join(RUN_DIR, 'BUILD-RECEIPT-LOCAL.json'), JSON.stringify({ run: RUN, kind: 'LOCAL combined copy, not for deploy', builtAt: new Date().toISOString(), work: WORK, home: HOME, routes: routes.length, map: { '/': WORK, '/3J': WORK, '/3L': HOME } }, null, 2) + '\n');
{ const lockProblems = checkServed(ROOT, path.join(PENDING, 'static', '3j')); if (lockProblems.length) { if (process.argv.includes('--lock-candidate')) fs.writeFileSync(path.join(RUN_DIR, 'LOCK-CANDIDATE.txt'), 'LOCK CANDIDATE (built with --lock-candidate): the files below differ from drops\\locked-zoom. This run is for the real-click check by the QA gate only. The lock changes ONLY on the owner\'s approval: node tools/zoom-lock.mjs --update "<word>" <run>; then rebuild without the flag.\n' + lockProblems.join('\n') + '\n'); else { console.error('BUILD FAILED:\n' + lockProblems.join('\n')); process.exit(3); } } }   // zoom lock (a --lock-candidate run is marked and never final)
fs.renameSync(PENDING, FINAL);
console.log(JSON.stringify({ ok: true, output: FINAL }));
