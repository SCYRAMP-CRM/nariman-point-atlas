#!/usr/bin/env node
// Runs a DEPLOYABLE output (out\<run>\.vercel\output) on a loopback scratch port with its REAL atlas-gate function (gate.js, unchanged) and a TEST flag store.
//   node tools/serve-deploy.mjs --output <dir> --port 50981 --store <dir> [--on fsi,builtup,area,dp] [--reset]
// The store is a plain file (<store>\flags.json) with the same contract as the production Blob store (read / patch of the four keys dp, area, fsi, builtup); a key that was never written reads OFF.
// The test admin token is generated here (<store>\admin-token.txt, a local test token, never a production credential). Nothing here reads an .env file, an environment variable, a Vercel token or a production store.
// Loopback only, ports >= 50000. Static pages are served byte for byte (no shim, no local overlay).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { serve } from './serve-output.mjs';
const require = createRequire(import.meta.url);
const a = process.argv.slice(2), get = n => { const i = a.indexOf('--' + n); return i < 0 ? undefined : a[i + 1]; };
const output = get('output'), port = Number(get('port') || 0), storeDir = get('store');
if (!output || !storeDir || port < 50000) { console.error('usage: --output <dir> --port >=50000 --store <dir> [--on fsi,builtup,area] [--reset]'); process.exit(2); }
const out = path.resolve(output), fnDir = path.join(out, 'functions/atlas-gate.func');
const gateMod = require(path.join(fnDir, 'gate.js'));
const KEYS = [...gateMod.FLAG_KEYS];
fs.mkdirSync(storeDir, { recursive: true });
const flagFile = path.join(storeDir, 'flags.json'), tokFile = path.join(storeDir, 'admin-token.txt');
if (a.includes('--reset') || !fs.existsSync(flagFile)) { const on = new Set(String(get('on') || '').split(',').filter(Boolean)); for (const k of on) if (!KEYS.includes(k)) { console.error('unknown key ' + k); process.exit(2); } fs.writeFileSync(flagFile, JSON.stringify(Object.fromEntries(KEYS.filter(k => on.has(k)).map(k => [k, true]))) + '\n'); }
if (!fs.existsSync(tokFile)) fs.writeFileSync(tokFile, crypto.randomBytes(24).toString('hex') + '\n');
const flags = () => { let j = {}; try { j = JSON.parse(fs.readFileSync(flagFile, 'utf8')); } catch { /* new store */ } return Object.fromEntries(KEYS.map(k => [k, j[k] === true])); };   // a key never written reads OFF
const store = {
  async read(option) { if (option !== '3j') throw new Error('option'); return flags(); },
  async patch(option, key, value) { if (option !== '3j' || !KEYS.includes(key) || typeof value !== 'boolean') throw new Error('patch'); const f = flags(); f[key] = value; fs.writeFileSync(flagFile, JSON.stringify(f) + '\n'); return flags(); },
};
const handler = gateMod.createHandler({ store, adminToken: fs.readFileSync(tokFile, 'utf8').trim(), dataRoot: path.join(fnDir, 'data'), logger: { error: () => {} } });
const s = await serve({ output: out, port, gate: handler, log: () => {} });
console.log(JSON.stringify({ origin: s.origin, output: out, keys: KEYS, flags: flags(), tokenFile: tokFile }));
process.on('SIGINT', () => s.close().then(() => process.exit(0)));
