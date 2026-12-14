#!/usr/bin/env node
// Scan of the SERVED files of a "/" build for the owner's name, dates and reference numbers (not of the rendered page: of the files).
//   node tools/scan-served.mjs <run> [--releases]       --releases also scans the plan / outline / requirement files the "/" routes alias from the release folder
import fs from 'node:fs';
import path from 'node:path';
import { scanText, isScannable } from './lib/served-scan.mjs';
const ROOT = path.resolve(import.meta.dirname, '..');
const run = process.argv[2]; if (!run) { console.error('usage: scan-served.mjs <run> [--releases]'); process.exit(2); }
const OUT = path.join(ROOT, 'out', run, '.vercel', 'output', 'static');
const walk = (d, rel = '') => fs.readdirSync(path.join(d, rel), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(d, rel ? rel + '/' + e.name : e.name) : [rel ? rel + '/' + e.name : e.name]);
const roots = [['atlas', path.join(OUT, 'atlas')]];
if (process.argv.includes('--releases')) for (const d of fs.readdirSync(path.join(OUT, 'releases'))) for (const sub of ['plans', 'outline', 'requirements']) { const p = path.join(OUT, 'releases', d, sub); if (fs.existsSync(p)) roots.push([`releases/${d}/${sub}`, p]); }
let files = 0; const hits = [];
// a plan that "/" serves from its own folder (atlas/plans) replaces the release-folder file of the same name behind the route
const own = new Set(fs.existsSync(path.join(OUT, 'atlas', 'plans')) ? fs.readdirSync(path.join(OUT, 'atlas', 'plans')) : []);
for (const [label, dir] of roots) for (const f of walk(dir)) { if (!isScannable(f) || (label.endsWith('/plans') && own.has(f))) continue; files++; hits.push(...scanText(label + '/' + f, fs.readFileSync(path.join(dir, f), 'utf8'))); }
const by = {}; for (const h of hits) by[h.file + ' [' + h.rule + ']'] = (by[h.file + ' [' + h.rule + ']'] || 0) + 1;
console.log(`served files scanned: ${files}; hits: ${hits.length}`);
for (const [k, n] of Object.entries(by)) console.log('  ' + k + ' x' + n);
for (const h of hits.slice(0, 20)) console.log('  ' + h.file + ' [' + h.rule + '] …' + h.context + '…');
process.exit(hits.length ? 1 : 0);
