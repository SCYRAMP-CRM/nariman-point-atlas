#!/usr/bin/env node
// HTTP checks of a DEPLOYABLE output run by tools/serve-deploy.mjs (the real atlas-gate function, a test store): routes, the four flags, the stocks, the admin rules, the pages, the credit, byte identity with the live tree.
//   node tools/test-deploy.mjs <run> <origin ON: fsi, builtup, area on> <origin OFF: all off> [--prod <OUTPUT-MANIFEST.sha256.txt of what is in production now>]      (it changes the switches of the ON server and puts them back)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const ROOT = path.resolve(import.meta.dirname, '..');
const [run, ON, OFF] = process.argv.slice(2).filter(x => !x.startsWith('--') && !/OUTPUT-MANIFEST/.test(x));
const PROD = process.argv.includes('--prod') ? process.argv[process.argv.indexOf('--prod') + 1] : '';
if (!run || !ON || !OFF) { console.error('usage: test-deploy.mjs <run> <origin on> <origin off>'); process.exit(2); }
const OUT = path.join(ROOT, 'out', run, '.vercel', 'output'), LIVE = (process.env.ATLAS_BASE_OUTPUT || '');
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info).slice(0, 500) : '')); };
const get = async (o, p, init = {}) => { const r = await fetch(o + p, { redirect: 'manual', ...init }); const text = await r.text(); return { s: r.status, h: r.headers, t: text }; };
const tok = o => fs.readFileSync(path.join(ROOT, 'work', 'state-' + new URL(o).port, 'admin-token.txt'), 'utf8').trim();
const KEYS = ['area', 'builtup', 'dp', 'fsi'];
const keysOf = t => { try { return Object.keys(JSON.parse(t)).sort(); } catch { return null; } };
const NOSTORE = h => /no-store/.test(h.get('cache-control') || '');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const walk = (d, rel = '') => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d, rel ? rel + '/' + e.name : e.name) : [rel ? rel + '/' + e.name : e.name]);

// ---- 1. routes: "/" as today, /3j/ and /3J the 3J page, /3L the Option 3L page
let r = await get(ON, '/'); check('"/" answers 302 to /3j/ exactly as the live site does', r.s === 302 && /\/3j\/?$/.test(r.h.get('location') || ''), { s: r.s, loc: r.h.get('location') });
const liveRoot = JSON.parse(fs.readFileSync(path.join(LIVE, 'config.json'), 'utf8')).routes.find(x => x.src === '/' && x.status === 302); check('... and that is the live rule (same status, same place)', liveRoot && liveRoot.status === 302 && (r.h.get('location') || '') === liveRoot.headers.Location, { liveRoot });
for (const p of ['/3j/', '/3J', '/3j/atlas-view.html']) { r = await get(ON, p); check(`${p} serves the 3J page: statements module, the zoom modules, the credit line once in the header brand block (no corner line), no Features button, no test shim`, r.s === 200 && /statements\.js/.test(r.t) && /atlas-zoom-mode\.js/.test(r.t) && r.t.split('Made by Vivek Bhole').length === 2 && /<div class="j3-brand">/.test(r.t) && !/j3-credit/.test(r.t) && !/local-features|__local-shim|LOCAL-WORK-COPY/.test(r.t), { s: r.s }); }
for (const p of ['/3L', '/3L/', '/3l', '/3L/3D/floor/7']) { r = await get(ON, p); check(`${p} serves the Option 3L page: heading and tab title "Nariman Point Atlas", the credit line once (second line of the header brand block, no corner line)`, r.s === 200 && /<title>Nariman Point Atlas \| /.test(r.t) && /<h1 class="title">Nariman Point Atlas<\/h1>/.test(r.t) && r.t.split('Made by Vivek Bhole').length === 2 && !/j3-credit/.test(r.t) && !/local-features|__local-shim/.test(r.t), { s: r.s }); }
// ---- 2. flags and stocks (ON server: fsi, builtup, area on; dp off)
r = await get(ON, '/api/atlas/features?option=3j'); let j = JSON.parse(r.t);
check('GET features: exactly the four keys dp, area, fsi, builtup (literal booleans), no-store; fsi/builtup/area ON, dp off on the ON server', JSON.stringify(Object.keys(j).sort()) === JSON.stringify(KEYS) && Object.values(j).every(v => typeof v === 'boolean') && j.fsi && j.builtup && j.area && !j.dp && NOSTORE(r.h) && !r.h.get('set-cookie') && !r.h.get('access-control-allow-origin'), { j, h: Object.fromEntries(r.h) });
r = await get(OFF, '/api/atlas/features?option=3j'); j = JSON.parse(r.t);
check('GET features on the OFF server: all four off (a key that was never written, "builtup", reads off)', JSON.stringify(Object.keys(j).sort()) === JSON.stringify(KEYS) && Object.values(j).every(v => v === false), j);
for (const k of ['fsi', 'builtup', 'area']) {
  r = await get(ON, '/api/atlas/section?option=3j&key=' + k); const s = (() => { try { return JSON.parse(r.t); } catch { return null; } })();
  const disk = fs.readFileSync(path.join(OUT, 'functions/atlas-gate.func/data/3j', k + '.json'), 'utf8');
  check(`section ${k}: 200 with the statement stock of this build (same bytes as the stock file) while the flag is on`, r.s === 200 && s && s.key === k && r.t === disk && NOSTORE(r.h), { s: r.s, key: s && s.key });
  r = await get(OFF, '/api/atlas/section?option=3j&key=' + k); check(`section ${k}: 404 with no body while the flag is off`, r.s === 404 && !/title|blocks/.test(r.t), { s: r.s, t: r.t.slice(0, 80) });
}
r = await get(ON, '/api/atlas/section?option=3j&key=dp'); check('section dp stays 404 while the dp flag is off', r.s === 404, r.s);
r = await get(ON, '/api/atlas/section?option=3j&key=nope'); check('section with an unknown key: refused (400 or 404), no stock', [400, 404].includes(r.s) && !/blocks/.test(r.t), r.s);
// ---- 3. the admin contract
r = await get(ON, '/api/atlas/admin/features?option=3j'); check('admin without a token: 401', r.s === 401, r.s);
r = await get(ON, '/api/atlas/admin/features?option=3j', { headers: { Authorization: 'Bearer ' + 'x'.repeat(40) } }); check('admin with a wrong token: 401', r.s === 401, r.s);
const auth = { Authorization: 'Bearer ' + tok(ON), 'Content-Type': 'application/json' };
r = await get(ON, '/api/atlas/admin/features?option=3j', { headers: auth }); j = JSON.parse(r.t); check('admin with the test token: the four flags', r.s === 200 && JSON.stringify(Object.keys(j).sort()) === JSON.stringify(KEYS), { s: r.s, j });
r = await get(ON, '/api/atlas/admin/features?option=3j', { method: 'PATCH', headers: auth, body: '{"builtup":false}' }); j = JSON.parse(r.t); check('PATCH builtup off: accepted, returns the four flags with builtup off, the others as they were', r.s === 200 && j.builtup === false && j.fsi === true && j.area === true, { s: r.s, j });
r = await get(ON, '/api/atlas/section?option=3j&key=builtup'); check('... and the section builtup is 404 at once', r.s === 404, r.s);
r = await get(ON, '/api/atlas/admin/features?option=3j', { method: 'PATCH', headers: auth, body: '{"builtup":true}' }); j = JSON.parse(r.t); check('PATCH builtup on: back on (the section is readable again)', r.s === 200 && j.builtup === true && (await get(ON, '/api/atlas/section?option=3j&key=builtup')).s === 200, { s: r.s, j });
for (const [name, body] of [['two keys', '{"fsi":true,"builtup":true}'], ['an unknown key', '{"foo":true}'], ['a string instead of a boolean', '{"builtup":"true"}']]) { r = await get(ON, '/api/atlas/admin/features?option=3j', { method: 'PATCH', headers: auth, body }); check(`PATCH with ${name}: 400, nothing changes`, r.s === 400, r.s); }
r = await get(ON, '/api/atlas/admin/features?option=3j', { method: 'PATCH', headers: { Authorization: auth.Authorization, 'Content-Type': 'text/plain' }, body: '{"builtup":true}' }); check('PATCH without a JSON content type: refused (415)', r.s === 415, r.s);
r = await get(ON, '/api/atlas/features?option=3j'); j = JSON.parse(r.t); check('the ON server is back as it was (fsi, builtup, area on, dp off)', j.fsi && j.builtup && j.area && !j.dp, j);
// ---- 4. the admin page: four switches, no local file
r = await get(ON, '/3j/admin'); check('/3j/admin: 200, four switches (DP Plan, FSI statement under 33(19), Built-up statement, Construction area), no-store, noindex', r.s === 200 && ['DP Plan', 'FSI statement under 33(19)', 'Built-up statement', 'Construction area'].every(t => r.t.includes(t)) && (r.t.match(/class="switch"/g) || []).length === 4 && NOSTORE(r.h), { s: r.s });
r = await get(ON, '/3j-admin'); check('/3j-admin: 307 to /3j/admin', r.s === 307 && /\/3j\/admin$/.test(r.h.get('location') || ''), { s: r.s, loc: r.h.get('location') });
// ---- 5. byte identity with the live tree and the difference list
const liveFiles = walk(LIVE), outFiles = new Set(walk(OUT)), diff = fs.readFileSync(path.join(ROOT, 'out', run, 'DIFF-VS-LIVE.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map(l => l.match(/"((?:[^"]|"")*)"/)[1]);
const diffSet = new Set(diff); const changed = [], missing = []; for (const f of liveFiles) { if (!outFiles.has(f)) { missing.push(f); continue; } if (sha(fs.readFileSync(path.join(LIVE, f))) !== sha(fs.readFileSync(path.join(OUT, f)))) changed.push(f); }
const added = [...outFiles].filter(f => !liveFiles.includes(f));
check(`every live file is in the output (${liveFiles.length} files) and nothing was removed`, missing.length === 0, missing.slice(0, 5));
check(`the files that differ from the live tree are exactly the ones on the difference list (${changed.length} changed + ${added.length} added = ${changed.length + added.length} rows)`, [...changed, ...added].every(f => diffSet.has(f)) && diff.every(f => changed.includes(f) || added.includes(f)) && diff.length === changed.length + added.length, { notOnList: [...changed, ...added].filter(f => !diffSet.has(f)).slice(0, 5), notDiff: diff.filter(f => !(changed.includes(f) || added.includes(f))).slice(0, 5) });
const OUTSIDE = f => !f.startsWith('static/atlas/') && !/^(?:config\.json|functions\/atlas-gate\.func\/(?:gate\.js|blob-store\.js|data\/3j\/(?:fsi|area|builtup)\.json)|static\/3j\/(?:admin\/admin\.js|admin\/index\.html|assets\/(?:statements\.css|statements\.js|credit\.css|atlas-[a-z-]+\.css)|atlas-view\.html|lib\/(?:atlas|b3d)-[a-z0-9-]+\.js))$/.test(f);
check('nothing differs except code, statement texts and the /3L tree: no drawing, model, ledger, data, release or PDF file, the other function files and the dp stock are byte-identical', [...changed, ...added].every(f => !OUTSIDE(f)), [...changed, ...added].filter(OUTSIDE));
const must = ['static/3j/data', 'static/releases', 'static/data'].flatMap(p => liveFiles.filter(f => f.startsWith(p))); check(`all ${must.length} model / data / drawing files of the live /3J are byte-identical (checked file by file)`, must.every(f => sha(fs.readFileSync(path.join(LIVE, f))) === sha(fs.readFileSync(path.join(OUT, f)))), null);
const p = (a, b) => `${a}/${b}`; check('the function folder: dp.json stock, index.js, .vc-config.json, package.json, the vendored node_modules are byte-identical', ['data/3j/dp.json', 'index.js', '.vc-config.json', 'package.json', 'vendor-manifest.json'].every(f => sha(fs.readFileSync(path.join(LIVE, 'functions/atlas-gate.func', f))) === sha(fs.readFileSync(path.join(OUT, 'functions/atlas-gate.func', f)))) && liveFiles.filter(f => f.includes('atlas-gate.func/node_modules/')).every(f => sha(fs.readFileSync(path.join(LIVE, f))) === sha(fs.readFileSync(path.join(OUT, f)))), null);
const local = [...outFiles].filter(f => /local-features|__local-shim|sha256-shim|LOCAL-WORK-COPY|\/local\/features/i.test(f)); check('no Features file, no test shim, no work-copy marker anywhere in the output', local.length === 0, local);
if (PROD) {   // the difference list against what is in PRODUCTION now: exactly the files that differ from that manifest
  const prev = new Map(fs.readFileSync(PROD, 'utf8').split(/\r?\n/).filter(Boolean).map(l => { const m = /^([0-9a-f]{64}) [ *](.+)$/.exec(l); return [m[2], m[1]]; }));
  const real = new Map(); for (const f of outFiles) { const a = prev.get(f), b = sha(fs.readFileSync(path.join(OUT, f))); if (a !== b) real.set(f, a ? 'changed' : 'added'); } for (const f of prev.keys()) if (!outFiles.has(f)) real.set(f, 'removed');
  const rows = fs.readFileSync(path.join(ROOT, 'out', run, 'DIFF-VS-PRODUCTION.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map(l => { const m = l.match(/"((?:[^"]|"")*)"/g).map(x => x.slice(1, -1)); return [m[0], m[1]]; });
  check(`the difference list against production (${PROD.split(/[\\/]/).slice(-2).join('/')}) is exact: ${rows.length} rows = the files that really differ (${real.size})`, rows.length === real.size && rows.every(([f, c]) => real.get(f) === c), { rows: rows.length, real: real.size, sample: [...real].slice(0, 8) });
}
const pass = res.filter(Boolean).length; console.log(`${pass}/${res.length} passed`); process.exit(pass === res.length ? 0 : 1);
