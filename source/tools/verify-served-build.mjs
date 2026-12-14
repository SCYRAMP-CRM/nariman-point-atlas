#!/usr/bin/env node
// Proof that the server on a port serves exactly ONE frozen build: every static file of out\<Build> is fetched over HTTP and compared byte for byte (sha256),
// and the local-only overlay (helper script, style, Features list) is compared with the snapshot taken for that build.
//   node tools/verify-served-build.mjs <Build> [origin=http://127.0.0.1:50900] [--skip-pdf]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const ROOT = path.resolve(import.meta.dirname, '..');
const build = process.argv[2]; if (!build) { console.error('usage: verify-served-build.mjs <Build> [origin]'); process.exit(2); }
const origin = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : 'http://127.0.0.1:50900';
const STATIC = path.join(ROOT, 'out', build, '.vercel/output/static'), SNAP = path.join(ROOT, 'work', 'local-' + build);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const walk = (d, rel = '') => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d, rel ? rel + '/' + e.name : e.name) : [rel ? rel + '/' + e.name : e.name]);
let files = walk(STATIC); if (process.argv.includes('--skip-pdf')) files = files.filter(f => !/\/pdf\//.test(f));
// files that the production routes answer with another file (rewrite) or with a function (the local server answers 501 for functions): same in every build, checked by what the route must give
const ROUTED = { '3j/directory.html': '3j/atlas-view.html' }, FUNCTION_ONLY = new Set(['3j/admin/index.html']);
const manifest = []; const diff = []; let n = 0, next = 0;
const worker = async () => { for (;;) { const f = files[next++]; if (f === undefined) return; const want = sha(fs.readFileSync(path.join(STATIC, ROUTED[f] || f))), fileHash = sha(fs.readFileSync(path.join(STATIC, f)));
  let got = null, status = 0;
  try { const r = await fetch(origin + '/' + f.split('/').map(encodeURIComponent).join('/'), { redirect: 'manual' }); status = r.status; got = sha(Buffer.from(await r.arrayBuffer())); } catch (e) { status = -1; }
  n++; manifest.push([f, fileHash]); if (FUNCTION_ONLY.has(f)) { if (status !== 501) diff.push(`${f} (HTTP ${status}, expected 501: function route)`); } else if (got !== want) diff.push(`${f} (HTTP ${status})`); } };
await Promise.all(Array.from({ length: 8 }, worker));
// the local-only overlay comes from the snapshot of this build
const over = [];
for (const [url, rel] of [['/3j/lib/local-features.js', 'lib/local-features.js'], ['/3j/assets/local-features.css', 'assets/local-features.css']]) {
  if (!fs.existsSync(path.join(SNAP, rel))) { over.push(rel + ' (no snapshot)'); continue; }
  const r = await fetch(origin + url); const got = sha(Buffer.from(await r.arrayBuffer())); if (got !== sha(fs.readFileSync(path.join(SNAP, rel)))) over.push(rel + ' differs from the snapshot');
}
const rows = await (await fetch(origin + '/local/features.json')).json(); const list = Array.isArray(rows) ? rows : rows.features || [];
const snapIds = new Set(); for (const f of fs.readdirSync(SNAP).filter(x => /^features.*\.json$/.test(x))) { const j = JSON.parse(fs.readFileSync(path.join(SNAP, f), 'utf8')); for (const x of (Array.isArray(j) ? j : j.features || [])) snapIds.add(x.id); }
if (list.length !== snapIds.size || list.some(x => !snapIds.has(x.id))) over.push(`Features list has ${list.length} rows, the snapshot ${snapIds.size}`);
fs.mkdirSync(path.join(ROOT, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'evidence', `served-manifest-${build}.csv`), 'file,sha256\r\n' + manifest.sort((a, b) => a[0] < b[0] ? -1 : 1).map(r => r.join(',')).join('\r\n') + '\r\n');
console.log(`${origin} vs out\\${build}: ${n} static files compared byte for byte, ${diff.length} differ; local overlay (helper script, style, Features list of ${list.length} rows) vs snapshot work\\local-${build}: ${over.length} differ`);
for (const d of diff.slice(0, 15)) console.log('  DIFF ' + d); for (const o of over) console.log('  OVERLAY ' + o);
process.exit(diff.length || over.length ? 1 : 0);
