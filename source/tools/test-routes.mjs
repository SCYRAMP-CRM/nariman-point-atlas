#!/usr/bin/env node
// Routing of the local combined copy (the owner's order: keep 3J as the / branch, not 3L):
//   "/" and "/3J" = the 3J work copy (same page, no redirect), "/3L" = the Option 3L page; deep links; the SHA-256 helper for a non-localhost host name (tailnet); 1366 and 390.
//   node tools/test-routes.mjs <origin> [--browser] [--tailnet <host name>] [--run <combined run>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { launch } from './browser.mjs';
const ROOT = path.resolve(import.meta.dirname, '..');
const origin = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://127.0.0.1:50900';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const TAIL = arg('tailnet', process.env.ATLAS_TAILNET_HOST || ''), PORT = Number(new URL(origin).port), RUN = arg('run', '');
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info).slice(0, 400) : '')); };
const get = (p, host) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method: 'GET', headers: host ? { Host: host + ':' + PORT } : {} }, s => { const c = []; s.on('data', d => c.push(d)); s.on('end', () => ok({ status: s.statusCode, headers: s.headers, body: Buffer.concat(c) })); }); r.on('error', no); r.end(); });
const same = (a, b) => a.status === b.status && Buffer.compare(a.body, b.body) === 0;
const title = r => (r.body.toString('utf8').match(/<title>([^<]*)<\/title>/) || [])[1] || '';
for (const host of [null, ...(TAIL ? [TAIL] : [])]) {
  const tag = host ? 'tailnet name' : '127.0.0.1';
  const r = {}; for (const p of ['/', '/3J', '/3j', '/3J/', '/3j/', '/3L', '/3l', '/3L/', '/3J/3D/floor/7', '/3L/3D/floor/7', '/3L/3D', '/3D/floor/7']) r[p] = await get(p, host);
  check(`[${tag}] "/" answers 200 with the page itself (a rewrite, no redirect), no-cache, edition header 3j`, r['/'].status === 200 && /text\/html/.test(r['/'].headers['content-type'] || '') && /no-cache/.test(r['/'].headers['cache-control'] || '') && r['/'].headers['x-atlas-edition'] === '3j', { s: r['/'].status, h: r['/'].headers });
  check(`[${tag}] "/", "/3J", "/3j", "/3J/", "/3j/" are the same page byte for byte (the 3J work copy)`, ['/3J', '/3j', '/3J/', '/3j/'].every(p => same(r['/'], r[p])), Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.status + ':' + v.body.length])));
  check(`[${tag}] the 3J page: title "Nariman Point Atlas", the 3J page marker, not the Option 3L page`, /Nariman Point Atlas/.test(title(r['/'])) && /data-option3j-standalone/.test(r['/'].body.toString('utf8')), title(r['/']));
  check(`[${tag}] "/3L", "/3l", "/3L/" are the Option 3L page (same bytes), title "Nariman Point Atlas", without the 3J page marker`, ['/3l', '/3L/'].every(p => same(r['/3L'], r[p])) && r['/3L'].status === 200 && /^Nariman Point Atlas/.test(title(r['/3L'])) && !/data-option3j-standalone/.test(r['/3L'].body.toString('utf8')) && !same(r['/3L'], r['/']), { t: title(r['/3L']), s: r['/3L'].status });
  check(`[${tag}] deep links: /3J/3D/floor/7 = the 3J page, /3L/3D/floor/7 and /3L/3D = the Option 3L page`, same(r['/3J/3D/floor/7'], r['/']) && same(r['/3L/3D/floor/7'], r['/3L']) && same(r['/3L/3D'], r['/3L']), Object.fromEntries(['/3J/3D/floor/7', '/3L/3D/floor/7', '/3L/3D'].map(k => [k, r[k].status + ':' + r[k].body.length])));
  check(`[${tag}] the legacy /3D/floor/7 is unchanged: neither the 3J page nor the Option 3L page`, r['/3D/floor/7'].status === 200 && !same(r['/3D/floor/7'], r['/']) && !same(r['/3D/floor/7'], r['/3L']), r['/3D/floor/7'].body.length);
  const shim = p => /\/__local-shim\/sha256\.js/.test(r[p].body.toString('utf8'));
  check(`[${tag}] SHA-256 helper tag: ${host ? 'present on every page (no crypto.subtle on plain http)' : 'absent on 127.0.0.1 (localhost has crypto.subtle)'}`, ['/', '/3J', '/3L', '/3J/3D/floor/7', '/3L/3D/floor/7'].every(p => shim(p) === !!host), ['/', '/3J', '/3L'].map(p => shim(p)));
  const cat = await get('/atlas/data/catalog.json', host), rel = await get('/3j/data/3j-release.json', host), shimJs = await get('/__local-shim/sha256.js', host), feat = await get('/local/features.json', host);
  check(`[${tag}] data and helper files answer: /atlas/data/catalog.json (Option 3L), /3j/data/3j-release.json, /__local-shim/sha256.js, /local/features.json`, cat.status === 200 && /Option 3L/.test(cat.body.toString('utf8')) && rel.status === 200 && shimJs.status === 200 && feat.status === 200, [cat.status, rel.status, shimJs.status, feat.status]);
}
// the route table: the work copy's routes, in order, with the old "/" redirect replaced and four rules inserted
if (RUN) {
  const rec = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', RUN, 'BUILD-RECEIPT-LOCAL.json'), 'utf8'));
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', RUN, '.vercel/output/config.json'), 'utf8')).routes, wc = JSON.parse(fs.readFileSync(path.join(ROOT, 'out', rec.work, '.vercel/output/config.json'), 'utf8')).routes;
  const added = r => /^\/3\[lL\]/.test(r.src) || /^\/atlas\/releases\//.test(r.src) || (r.src === '/' && r.dest);
  const rest = cfg.filter(r => !added(r)), base = wc.filter(r => !(r.src === '/' && r.status));
  check(`route table of ${RUN}: every other route of ${rec.work} is unchanged and in order (${base.length} routes), "/" rule rewrites to ${cfg.find(r => r.src === '/' && r.dest)?.dest}`, JSON.stringify(rest) === JSON.stringify(base) && cfg.find(r => r.src === '/').dest === '/3j/atlas-view.html', { cfg: cfg.length, base: base.length });
}
if (process.argv.includes('--browser')) {
  for (const host of [null, ...(TAIL ? [TAIL] : [])]) for (const width of [1366, 390]) {
    const mobile = width < 500, base = host ? `http://${host}:${PORT}` : origin;
    const b = await launch({ width, height: mobile ? 844 : 860, mobile, extraArgs: host ? [`--host-resolver-rules=MAP ${host} 127.0.0.1`] : [] });
    const tag = `${host ? 'tailnet name' : '127.0.0.1'} @${width}`;
    try {
      for (const [p, kind] of [['/', '3J'], ['/3J', '3J'], ['/3L', '3L'], ['/3J/3D/floor/7', '3J'], ['/3L/3D/floor/7', '3L']]) {
        await b.goto(base + p); let ready = true; await b.until('window.B3D && window.B3D.ready === true', 90000).catch(() => { ready = false; }); await b.sleep(1500);
        const st = ready ? await b.ev(`({ title: document.title, features: [...document.querySelectorAll('button')].some(x => /^features$/i.test(x.textContent.trim())), floors: document.querySelectorAll('#flist .fr').length, selected: B3D.selected, tour: !!document.getElementById('atlasTourStart'), localTag: !!document.querySelector('script[src*="local-features"]') })`) : null;
        const deep = /floor\/7/.test(p);
        check(`[${tag}] ${p}: ${kind === '3J' ? 'the 3J work copy (Features button, 63 floors)' : 'the Option 3L page (no Features button, 63 floors)'} loads and draws${deep ? ', floor 7 selected from the path' : ''}, no page error`,
          ready && st && (kind === '3J' ? /Nariman Point Atlas/.test(st.title) && st.features : /^Nariman Point Atlas/.test(st.title) && !st.features) && st.floors === 63 && st.tour && (!deep || st.selected === 7) && b.events.exceptions.length === 0, { ready, st, ex: b.events.exceptions.slice(0, 1) });
      }
    } finally { await b.close(); }
  }
}
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
