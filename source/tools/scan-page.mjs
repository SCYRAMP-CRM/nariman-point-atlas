#!/usr/bin/env node
// Wording scan of the rendered "/" page in many UI states (headless browser, loopback only).
//   node tools/scan-page.mjs <run> [--width 1366] [--port 50884]
// Terms = the fail list of the QA gate (a private fail list).
// Output: one short summary line per state; full hits in evidence\<run>-scan-<width>.json
import fs from 'node:fs';
import path from 'node:path';
import { serve } from './serve-output.mjs';
import { launch } from './browser.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const run = process.argv[2];
const get = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const width = Number(get('width', 1366)), port = Number(get('port', 50884));
if (!run) { console.error('usage: scan-page.mjs <run> [--width N]'); process.exit(2); }
const TERMS = String.raw`3\s?-?J|3G|3H|submitted|submission|resubmitted|revisions?|batch(?:es)?|hash(?:es)?|sha\d*|checksum|A\.I\.|staged|staging|verifier|ledger|closeout|draft|scratch|agent|Claude|Codex|GPT|LLM|preview|earlier|previous|3j|opt3j|accepted|approved?`;
const re = new RegExp(String.raw`(?<![A-Za-z0-9])(?:${TERMS})(?![A-Za-z0-9])`, 'gi');
const reAI = /(?<![A-Za-z0-9])AI(?![A-Za-z0-9])/g;

const s = await serve({ output: path.join(ROOT, 'out', run, '.vercel', 'output'), port });
const b = await launch({ width, height: width < 500 ? 844 : 860, mobile: width < 500 });
const states = [];
const hitsOf = (label, text) => {
  const out = [];
  for (const r of [re, reAI]) { r.lastIndex = 0; let m; while ((m = r.exec(text))) out.push({ term: m[0], ctx: text.slice(Math.max(0, m.index - 35), m.index + m[0].length + 35).replace(/\s+/g, ' ') }); }
  return out;
};
const COLLECT = `(() => {
  const strip = n => { const c = n.cloneNode(true); c.querySelectorAll('script,style').forEach(x => x.remove()); return c; };
  const CR = 'Made by Vivek Bhole';   // the one allowed occurrence of the name: this exact line, nothing else
  const text = document.body.innerText.split(CR).join('');
  const hidden = strip(document.body).textContent.replace(/\\s+/g, ' ').split(CR).join('');
  const attrs = [];
  const take = (e, a) => { const v = e.getAttribute(a); if (v) attrs.push(e.tagName.toLowerCase() + '[' + a + ']=' + v); };
  document.querySelectorAll('*').forEach(e => { for (const a of e.getAttributeNames()) if (/^(title|alt|aria-.*|placeholder|href|src|content|value|label|download|target|name|rel|type)$/.test(a) || a.startsWith('data-')) take(e, a); });
  return { title: document.title, text, hidden, attrs, url: location.href };
})()`;
async function scan(label) {
  const c = await b.ev(COLLECT);
  const vis = hitsOf('text', c.text), hid = hitsOf('hidden', c.hidden), att = hitsOf('attrs', c.attrs.join('\n')), ttl = hitsOf('title', c.title + '\n' + c.url);
  states.push({ state: label, visible: vis, hiddenText: hid, attributes: att, titleAndUrl: ttl, textLength: c.text.length });
  console.log(`${label.padEnd(34)} visible=${vis.length} hidden=${hid.length} attrs=${att.length} title/url=${ttl.length}`);
}
const click = sel => b.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
try {
  await b.goto(s.origin + '/');
  await b.until('window.B3D && window.B3D.ready === true', 45000);
  await b.sleep(1500);
  const src = (await (await fetch(s.origin + '/')).text()).split('Made by Vivek Bhole').join('');   // the one allowed occurrence of the name: this exact line, nothing else
  states.push({ state: 'page source', source: hitsOf('src', src) });
  console.log('page source'.padEnd(34) + ' hits=' + states[0].source.length);
  await scan('initial');
  await click('#b3jFloors'); await b.sleep(500); await scan('floors panel');
  await b.ev(`(() => { const r = document.querySelector('#flBody [data-lvl], #flBody li, #flBody .fr, #flBody button, #flBody label'); r && r.click(); })()`); await b.sleep(900); await scan('floor selected');
  await click('#pToggle'); await b.sleep(500); await click('#pAll'); await b.sleep(300); await scan('options panel');
  await click('#pToggle'); await b.sleep(200);
  await click('#bFp'); await b.sleep(600); await scan('floor info');
  await click('button[data-areainfo]'); await b.sleep(600); await scan('area details'); await click('#aiClose');
  await click('#b3jSearch'); await b.sleep(900); await scan('search requirements');
  await b.ev(`(() => { const i = document.querySelector('#j3Directory input[type=search], #j3Directory input[type=text], .atlasRequirementDrawer input'); if (i) { i.focus(); i.value = 'washroom'; i.dispatchEvent(new Event('input', { bubbles: true })); } })()`); await b.sleep(900); await scan('search "washroom"');
  await b.ev(`(() => { const i = document.querySelector('#j3Directory input[type=search], #j3Directory input[type=text], .atlasRequirementDrawer input'); if (i) { i.value = 'zzzzqq'; i.dispatchEvent(new Event('input', { bubbles: true })); } })()`); await b.sleep(700); await scan('search no result');
  await click('#b3jReq'); await b.sleep(1500); await scan('total requirements');
  const tabs = await b.ev(`[...document.querySelectorAll('[id^=atlas-total-mode-], #j3Directory [role=tab], .atlasBrowse button, .atlasTotal button')].slice(0, 12).map(e => e.id || e.textContent.trim().slice(0, 20))`);
  for (let i = 0; i < Math.min(tabs.length, 8); i++) { await b.ev(`(() => { const e = [...document.querySelectorAll('[id^=atlas-total-mode-], #j3Directory [role=tab], .atlasBrowse button, .atlasTotal button')].slice(0, 12)[${i}]; e && e.click(); })()`); await b.sleep(600); await scan('total tab ' + i + ' ' + String(tabs[i]).slice(0, 14)); }
  await click('#atlasTourStart'); await b.sleep(700); await scan('tutorial step 1');
  for (let i = 2; i <= 6; i++) { const ok = await b.ev(`(() => { const e = [...document.querySelectorAll('#atlasTour button')].find(x => /next|continue/i.test(x.textContent)); if (!e) return false; e.click(); return true; })()`); if (!ok) break; await b.sleep(500); await scan('tutorial step ' + i); }
  await b.shot(path.join(ROOT, 'evidence', `${run}-scan-${width}.png`));
} catch (e) { console.log('SCAN ERROR: ' + String(e.message).slice(0, 300)); }
finally { await b.close(); await s.close(); }
const total = states.reduce((n, x) => n + ['visible', 'hiddenText', 'attributes', 'titleAndUrl', 'source'].reduce((m, k) => m + (x[k]?.length || 0), 0), 0);
fs.mkdirSync(path.join(ROOT, 'evidence'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'evidence', `${run}-scan-${width}.json`), JSON.stringify({ run, width, at: new Date().toISOString(), totalHits: total, states }, null, 1));
console.log('TOTAL HITS: ' + total);
