// LOCAL development adaptor for the statements (the same contract as the production function, admin\CONTRACT.md, with the four keys of this work):
//   GET   /api/atlas/features?option=3j               -> exactly {dp,fsi,builtup,area} (literal booleans)
//   GET   /api/atlas/section?option=3j&key=<key>      -> the private stock itself, only while that flag is on, else 404 with no body
//   GET   /api/atlas/admin/features?option=3j         -> the flags, only with the local admin token (Authorization: Bearer <token>)
//   PATCH /api/atlas/admin/features?option=3j         -> {"<key>": true|false}: exactly one key, a literal boolean; returns the flags
// The stocks are read from the build itself (functions/atlas-gate.func/data/3j/<key>.json, the production place); the flags live in <stateDir>/features.json
// and the operator token in <stateDir>/admin-token.txt (a local development token, created on first use; never a production credential). No cookies, no CORS, no caching.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
export const KEYS = ['dp', 'fsi', 'builtup', 'area'];
const HEAD = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' };
const send = (res, status, body, method) => { const b = body == null ? '' : JSON.stringify(body); res.writeHead(status, { ...HEAD, 'Content-Length': Buffer.byteLength(b) }); res.end(method === 'HEAD' ? undefined : b); };
export function createLocalApi({ output, stateDir }) {
  fs.mkdirSync(stateDir, { recursive: true });
  const featFile = path.join(stateDir, 'features.json'), tokFile = path.join(stateDir, 'admin-token.txt'), stockDir = path.join(path.resolve(output), 'functions/atlas-gate.func/data/3j');
  if (!fs.existsSync(tokFile)) fs.writeFileSync(tokFile, crypto.randomBytes(24).toString('hex') + '\n');
  const token = () => fs.readFileSync(tokFile, 'utf8').trim();
  const flags = () => { let j = {}; try { j = JSON.parse(fs.readFileSync(featFile, 'utf8')); } catch { /* new store */ } return Object.fromEntries(KEYS.map(k => [k, j[k] === true])); };
  const save = f => fs.writeFileSync(featFile, JSON.stringify(f, null, 1) + '\n');
  const authed = req => { const m = /^Bearer (.+)$/.exec(req.headers.authorization || ''); if (!m) return false; const a = Buffer.from(m[1]), b = Buffer.from(token()); return a.length === b.length && crypto.timingSafeEqual(a, b); };
  const body = req => new Promise((ok, no) => { const c = []; let n = 0; req.on('data', d => { n += d.length; if (n > 4096) { no(new Error('big')); req.destroy(); } else c.push(d); }); req.on('end', () => ok(Buffer.concat(c).toString('utf8'))); req.on('error', no); });
  // returns true if the request was an API request (and has been answered)
  return async function handle(req, res, pathname, query) {
    if (!pathname.startsWith('/api/atlas/')) return false;
    const q = new URLSearchParams(query), m = req.method;
    if (q.get('option') !== '3j') { send(res, 404, null, m); return true; }
    if (pathname === '/api/atlas/features' && (m === 'GET' || m === 'HEAD')) { send(res, 200, flags(), m); return true; }
    if (pathname === '/api/atlas/section' && (m === 'GET' || m === 'HEAD')) {
      const key = q.get('key'), f = flags();
      if (!KEYS.includes(key) || !f[key]) { send(res, 404, null, m); return true; }
      const file = path.join(stockDir, key + '.json');
      if (!fs.existsSync(file)) { send(res, 404, null, m); return true; }
      const b = fs.readFileSync(file); res.writeHead(200, { ...HEAD, 'Content-Length': b.length }); res.end(m === 'HEAD' ? undefined : b); return true;
    }
    if (pathname === '/api/atlas/admin/features') {
      if (!authed(req)) { send(res, 401, { error: 'sign-in needed' }, m); return true; }
      if (m === 'GET' || m === 'HEAD') { send(res, 200, flags(), m); return true; }
      if (m === 'PATCH') {
        let j; try { j = JSON.parse(await body(req)); } catch { send(res, 400, { error: 'bad body' }, m); return true; }
        const names = j && typeof j === 'object' && !Array.isArray(j) ? Object.keys(j) : [];
        if (names.length !== 1 || !KEYS.includes(names[0]) || typeof j[names[0]] !== 'boolean') { send(res, 400, { error: 'one flag, a literal boolean' }, m); return true; }
        const f = flags(); f[names[0]] = j[names[0]]; save(f); send(res, 200, f, m); return true;
      }
      send(res, 405, { error: 'method' }, m); return true;
    }
    send(res, 404, null, m); return true;
  };
}
