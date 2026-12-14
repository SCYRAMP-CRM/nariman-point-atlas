#!/usr/bin/env node
// Local smoke for a build: route matrix + browser load of "/" and "/3J". Writes only atlas-3l-app\evidence\ and work\.
//   node tools/smoke.mjs <run> [--browser]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { serve } from './serve-output.mjs';
import { launch } from './browser.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const run = process.argv[2];
if (!run) { console.error('usage: smoke.mjs <run> [--browser]'); process.exit(2); }
const out = path.join(ROOT, 'out', run, '.vercel', 'output');
const liveArg = process.argv.indexOf('--live');
const LIVE = liveArg > 0 ? path.resolve(process.argv[liveArg + 1]) : (process.env.ATLAS_BASE_OUTPUT || '');
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const results = [];
const check = (name, ok, info) => { results.push({ name, ok: !!ok, ...(info === undefined ? {} : { info }) }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (info !== undefined && !ok ? '  ' + JSON.stringify(info) : '')); };

const mine = await serve({ output: out, port: 50881 });
const live = await serve({ output: LIVE, port: 50882 });
const get = async (o, p, opt = {}) => { const r = await fetch(o.origin + p, { redirect: 'manual', ...opt }); const b = Buffer.from(await r.arrayBuffer()); return { status: r.status, headers: r.headers, body: b, text: b.toString('utf8') }; };

// ---- route matrix: everything that existed answers exactly as before; "/" is new
const sameAsLive = ['/3J', '/3j', '/3J/', '/3j/', '/3j/atlas-view.html', '/3D', '/3D/floor/7', '/nariman-atlas', '/3j-directory', '/3j/admin', '/3j/admin/', '/3j/admin/admin.js', '/3j-admin', '/3j-admin/', '/api/atlas/features', '/api/atlas/section', '/atlas-gate', '/3j/lib/b3d-core.js', '/3j/data/3j-release.json', '/3j/data/3j-model.json', '/3j/data/3j-search-index.json', '/releases/3j-preview-RELEASEID/plans/LVL-7.svg', '/3j/releases/3j-preview-RELEASEID/plans/LVL-7.svg', '/3j/releases/3j-preview-RELEASEID/pdf/3J/LVL-7.pdf', '/nothing-here'];
for (const p of sameAsLive) {
  const a = await get(mine, p), b = await get(live, p);
  const hdr = h => JSON.stringify([...h.entries()].filter(([k]) => !['date', 'content-length'].includes(k)).sort());
  check('unchanged: ' + p, a.status === b.status && sha(a.body) === sha(b.body) && hdr(a.headers) === hdr(b.headers), { mine: a.status, live: b.status });
}
const root = await get(mine, '/');
check('"/" is 200 and is the new page', root.status === 200 && /<title>[^<]+<\/title>/.test(root.text), { status: root.status });
check('live "/" still redirected in the live output (baseline)', (await get(live, '/')).status === 302);
check('"/" page carries no old wording', !/3[Jj]\b|statements|opt3j|option3j/.test(root.text), root.text.match(/.{20}3[Jj].{20}/)?.[0]);
check('"/" has the standard security headers', /default-src 'self'/.test(root.headers.get('content-security-policy') || '') && root.headers.get('x-frame-options') === 'DENY');
check('plan alias works', (await get(mine, '/atlas/releases/rel-RELEASEID/plans/LVL-7.svg')).status === 200);
check('no PDF under /atlas', (await get(mine, '/atlas/releases/rel-RELEASEID/pdf/3J/LVL-7.pdf')).status === 404);
check('no statements module under /atlas', (await get(mine, '/atlas/assets/statements.js')).status === 404);
check('/atlas serves catalog', (await get(mine, '/atlas/data/catalog.json')).status === 200);

// ---- browser pass
if (process.argv.includes('--browser')) {
  const b = await launch({ width: 1366, height: 860 });
  try {
    await b.goto(mine.origin + '/');
    await b.until(`window.B3D && window.B3D.ready === true`, 45000, 'B3D ready');
    await b.sleep(1500);
    const snap = await b.ev(`(() => ({ title: document.title, h1: document.querySelector('h1')?.textContent, url: location.href, err: document.getElementById('err')?.textContent || '', text: document.body.innerText }))()`);
    check('browser: title and heading say Nariman Point Atlas (the second page keeps the heading)', snap.title.startsWith('Nariman Point Atlas') && /Nariman Point Atlas/.test(snap.h1), { title: snap.title, h1: snap.h1 });
    check('browser: no error banner', !snap.err, snap.err);
    check('browser: address bar has no old wording', !/3[Jj]|opt3j|statements|rel-|x\.issue/.test(snap.url), snap.url);
    check('browser: visible text has no old wording', !/\b3J\b|earlier submission|\bbatch\b|\bAI\b/i.test(snap.text), snap.text.match(/.{20}(3J|batch|\bAI\b).{20}/i)?.[0]);
    const external = b.events.requests.filter(u => !u.startsWith(mine.origin) && !u.startsWith('data:') && !u.startsWith('blob:'));
    check('browser: no off-origin requests', external.length === 0, external.slice(0, 5));
    const bad = b.events.statuses.filter(s => s.status >= 400);
    check('browser: no HTTP errors', bad.length === 0, bad.slice(0, 8));
    check('browser: no /api/atlas request', !b.events.requests.some(u => /\/api\/atlas\//.test(u)), b.events.requests.filter(u => /\/api\/atlas\//.test(u)));
    check('browser: no script errors', b.events.exceptions.length === 0 && b.events.console.filter(c => c.type !== 'warning').length === 0, { ex: b.events.exceptions.slice(0, 3), con: b.events.console.slice(0, 5) });
    await b.shot(path.join(ROOT, 'evidence', run + '-home-1366.png'));
    fs.writeFileSync(path.join(ROOT, 'evidence', run + '-home-text.txt'), snap.text);
  } catch (e) {
    check('browser run', false, String(e.message).slice(0, 400));
    try { await b.shot(path.join(ROOT, 'evidence', run + '-failure.png')); } catch {}
  } finally { await b.close(); }
}
await mine.close(); await live.close();
const failed = results.filter(r => !r.ok);
fs.mkdirSync(path.join(ROOT, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'evidence', run + '-smoke.json'), JSON.stringify({ run, at: new Date().toISOString(), passed: results.length - failed.length, failed: failed.length, results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
