#!/usr/bin/env node
// Local loopback server for a built output folder. Routes come from the output's own config.json (a local
// emulation of Build Output v3, tools/lib/router.cjs; it is NOT Vercel's router). Functions are not run here.
//   node tools/serve-output.mjs --output <dir> [--port 50xxx]      or import { serve } from './serve-output.mjs'
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createLocalApi } from './lib/local-api.mjs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { createRouter } = require('./lib/router.cjs');

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.pdf': 'application/pdf', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };

function walk(dir, rel = '') {
  const out = [];
  for (const n of fs.readdirSync(path.join(dir, rel))) {
    const r = rel ? rel + '/' + n : n;
    const st = fs.lstatSync(path.join(dir, r));
    if (st.isDirectory()) out.push(...walk(dir, r)); else if (st.isFile()) out.push(r);
  }
  return out;
}

// shim = LOCAL aid for http pages that are not on localhost (for example a tailnet host name): browsers hide
// crypto.subtle there, so the viewer cannot check its data files. With shim on, HTML pages get one extra script tag
// (served from this server only) that adds a SHA-256 digest. Files on disk and every build stay untouched.
const SHIM_URL = '/__local-shim/sha256.js';
const SHIM_FILE = path.join(import.meta.dirname, 'lib', 'sha256-shim.js');
export async function serve({ output, port = 0, log = () => {}, shim = false, localDir = null, stateDir = null, gate = null }) {   // gate: (req, res) => the REAL atlas-gate function of the output (tools/serve-deploy.mjs), with a test store
  const out = path.resolve(output);
  const config = JSON.parse(fs.readFileSync(path.join(out, 'config.json'), 'utf8'));
  const staticFiles = new Set(walk(path.join(out, 'static')));
  const fnDir = path.join(out, 'functions');
  const functions = new Set(fs.existsSync(fnDir) ? fs.readdirSync(fnDir).filter(n => n.endsWith('.func')).map(n => '/' + n.slice(0, -5)) : []);
  const router = createRouter(config, { staticFiles, functions });
  const hits = [];
  const api = stateDir ? createLocalApi({ output: out, stateDir: path.resolve(stateDir) }) : null;   // LOCAL ONLY: the statements adaptor (features, sections, admin) instead of the production function
  const server = http.createServer((req, res) => {
    if (req.socket.remoteAddress !== '127.0.0.1' && req.socket.remoteAddress !== '::ffff:127.0.0.1') { res.writeHead(403); return res.end('loopback only'); }
    const raw = req.url || '/';
    const qi = raw.indexOf('?');
    const pathname = qi < 0 ? raw : raw.slice(0, qi), rawQuery = qi < 0 ? '' : raw.slice(qi + 1);
    if (localDir && (pathname === '/3j/lib/local-features.js' || pathname === '/3j/assets/local-features.css')) {   // LOCAL ONLY: the Features overlay is read from local\ at request time (edit, then reload the page)
      const f = path.join(localDir, pathname.endsWith('.js') ? 'lib/local-features.js' : 'assets/local-features.css');
      if (fs.existsSync(f)) { const body = fs.readFileSync(f); res.writeHead(200, { 'Content-Type': pathname.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); return res.end(req.method === 'HEAD' ? undefined : body); }
    }
    if (localDir && pathname === '/local/features.json') {   // LOCAL ONLY: merge atlas-3l-app\local\features*.json by id (features.json first, features-<name>.json override), read at request time
      const slug = x => String(x || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const byId = new Map(); let updated = '';
      const files = fs.readdirSync(localDir).filter(n => /^features.*\.json$/i.test(n)).sort((x, y) => (x.toLowerCase() === 'features.json' ? -1 : 0) - (y.toLowerCase() === 'features.json' ? -1 : 0) || x.localeCompare(y));
      for (const n of files) {
        try {
          const j = JSON.parse(fs.readFileSync(path.join(localDir, n), 'utf8').replace(/^\uFEFF/, '')), list = Array.isArray(j) ? j : (j.features || []);
          for (const f of list) { if (!f || !f.name) continue; const id = f.id || slug(f.name); byId.set(id, { ...(byId.get(id) || {}), owner: Array.isArray(j) ? undefined : j.owner, ...f, id }); }
          const m = fs.statSync(path.join(localDir, n)).mtime.toISOString(); if (m > updated) updated = m;
        } catch (e) { /* a broken file is skipped */ }
      }
      const seen = new Set(), feats = [...byId.values()].filter(f => { const k = slug(f.name); if (seen.has(k)) return false; seen.add(k); return true; });
      const body = Buffer.from(JSON.stringify({ updated: updated.slice(0, 16).replace('T', ' '), features: feats }));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (shim && pathname === SHIM_URL) {
      const body = fs.readFileSync(SHIM_FILE);
      res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    if (api && pathname.startsWith('/api/atlas/')) { api(req, res, pathname, rawQuery).catch(() => { try { res.writeHead(500); res.end(); } catch { /* closed */ } }); return; }
    const d = router.route({ method: req.method, pathname, rawQuery });
    hits.push({ method: req.method, url: raw, kind: d.kind, file: d.file, status: d.status });
    const h = { ...d.headers };
    const ok = (status, body, extra = {}) => { res.writeHead(status, { ...h, ...extra }); res.end(req.method === 'HEAD' ? undefined : body); };
    if (d.kind === 'static') {
      const f = path.join(out, 'static', d.file);
      if (!f.startsWith(path.join(out, 'static') + path.sep)) return ok(403, 'no');
      let body = fs.readFileSync(f);
      // only for a host name the browser does not treat as secure: pages opened on 127.0.0.1 / localhost are served byte for byte
      if (shim && f.toLowerCase().endsWith('.html') && !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(req.headers.host || '')) {
        const html = body.toString('utf8'), m = /<head(\s[^>]*)?>/i.exec(html);
        if (m) body = Buffer.from(html.slice(0, m.index + m[0].length) + '<script src="' + SHIM_URL + '"></script>' + html.slice(m.index + m[0].length), 'utf8');
      }
      return ok(200, body, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Content-Length': body.length });
    }
    if (d.kind === 'status') return ok(d.status, '', d.location ? { Location: d.location } : {});
    if (d.kind === 'function' && gate && d.fn === '/atlas-gate') { req.url = d.pathname + (d.rawQuery ? '?' + d.rawQuery : ''); try { Promise.resolve(gate(req, res)).catch(() => { try { res.writeHead(500); res.end(); } catch { /* closed */ } }); } catch { try { res.writeHead(500); res.end(); } catch { /* closed */ } } return; }   // the function answers with its own headers (no-store, no cookies, no CORS)
    if (d.kind === 'function') return ok(501, JSON.stringify({ error: 'function not run by this server', fn: d.fn }), { 'Content-Type': 'application/json' });
    return ok(404, 'Not found', { 'Content-Type': 'text/plain; charset=utf-8' });
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  log('serving ' + out + ' at ' + origin);
  return { origin, hits, router, close: () => new Promise(r => server.close(() => r())) };
}

if (import.meta.url === new URL(process.argv[1], 'file:///').href || process.argv[1]?.endsWith('serve-output.mjs')) {
  const a = process.argv.slice(2);
  const get = n => { const i = a.indexOf('--' + n); return i < 0 ? undefined : a[i + 1]; };
  const output = get('output'), port = Number(get('port') || 50871);
  if (!output || port < 50000) { console.error('usage: --output <dir> [--port >=50000]'); process.exit(2); }
  const s = await serve({ output, port, log: console.log, shim: a.includes('--insecure-context-shim'), localDir: get('local-dir'), stateDir: get('state-dir') });
  console.log(JSON.stringify({ origin: s.origin }));
  process.on('SIGINT', () => s.close().then(() => process.exit(0)));
}
