#!/usr/bin/env node
// node tools/zoom-lock.mjs verify <run>        checks the served 3J tree of out\<run> (work or combined copy) and the sources
// node tools/zoom-lock.mjs --update "<the owner's approval, date>" <run>   re-locks to the files of that run (only on the owner's approval)
import path from 'node:path';
import { checkServed, checkSources, updateLock } from './lib/zoom-lock.mjs';
const ROOT = path.resolve(import.meta.dirname, '..');
const a = process.argv.slice(2);
if (a[0] === '--update') { updateLock(ROOT, path.join(ROOT, 'out', a[2], '.vercel/output/static/3j'), a[1]); console.log('locked again to ' + a[2] + ' on: ' + a[1]); process.exit(0); }
const run = a[1]; if (a[0] !== 'verify' || !run) { console.error('usage: zoom-lock.mjs verify <run> | --update "<word>" <run>'); process.exit(2); }
const problems = [...checkServed(ROOT, path.join(ROOT, 'out', run, '.vercel/output/static/3j')), ...checkSources(ROOT)];
console.log(problems.length ? problems.join('\n') : `zoom lock holds: every locked file of ${run} and every source is byte-identical to drops\\locked-zoom`);
process.exit(problems.length ? 1 : 0);
