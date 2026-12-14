#!/usr/bin/env node
// Checks on the LOCAL 3J work copy: Features button + list, floor click opens floor info + ISO, reset returns.
//   node tools/test-work.mjs <url origin, default http://127.0.0.1:50910> [--width 1366]
import path from 'node:path';
import { launch } from './browser.mjs';
const origin = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://127.0.0.1:50910';
const appPath = ({ root: '/', '3J': '/3J', '3L': '/3L' })[process.env.APP_PATH || '3J'] || '/3J';   // APP_PATH=root | 3J | 3L (the local combined copy serves the 3J work copy at "/" and "/3J")
const wi = process.argv.indexOf('--width'), width = wi > 0 ? Number(process.argv[wi + 1]) : 1366;
const mobile = width < 500, b = await launch({ width, height: mobile ? 844 : 860, mobile });
const res = []; const check = (n, ok, info) => { res.push({ n, ok: !!ok }); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info) : '')); };
const cam = () => b.ev(`(() => { const c = B3D.controls.object, t = B3D.controls.target; return { p: [c.position.x, c.position.y, c.position.z].map(v => Math.round(v)), t: [t.x, t.y, t.z].map(v => Math.round(v)), ortho: !!c.isOrthographicCamera }; })()`);
const fpOpen = () => b.ev(`document.body.classList.contains('fp-open')`);
const closeFp = () => b.ev(`document.getElementById('fpClose').click()`);
try {
  await b.goto(origin + appPath);
  await b.until('window.B3D && window.B3D.ready === true && !!document.getElementById("localFeaturesBtn")', 60000);
  await b.sleep(1500);
  // Features
  check('Features button next to Start Tutorial', await b.ev(`document.getElementById('localFeaturesBtn')?.previousElementSibling?.id === 'atlasTourStart'`));
  await b.ev(`document.getElementById('localFeaturesBtn').click()`); await b.sleep(700);
  const lst = await b.ev(`({ shown: !document.getElementById('localFeatures').hidden, n: document.querySelectorAll('#localFeatures .lfCard').length, names: new Set([...document.querySelectorAll('#localFeatures .lfName')].map(e => e.textContent)).size, first: document.querySelector('#localFeatures .lfCard')?.innerText.slice(0, 80) })`);
  check('Features panel lists all features (>= 60, none twice)', lst.shown && lst.n >= 60 && lst.n === lst.names, lst);
  await b.ev(`(() => { const i = document.querySelector('#localFeatures .lfSearch'); i.value = 'show units'; i.dispatchEvent(new Event('input', { bubbles: true })); })()`); await b.sleep(300);
  const found = await b.ev(`[...document.querySelectorAll('#localFeatures .lfName')].map(e => e.textContent)`);
  check('Features search finds Show units', found.includes('Show units'), found.slice(0, 5));
  await b.ev(`(() => { const i = document.querySelector('#localFeatures .lfSearch'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); [...document.querySelectorAll('#localFeatures .lfFilter')].find(x => /^Needs data/.test(x.textContent)).click(); })()`); await b.sleep(300);
  const nd = await b.ev(`[...document.querySelectorAll('#localFeatures .lfChip')].every(e => e.textContent === 'needs data') && document.querySelectorAll('#localFeatures .lfCard').length`);
  check('Features status filter (needs data)', nd && nd >= 1, nd);
  await b.ev(`[...document.querySelectorAll('#localFeatures .lfFilter')][0].click()`);
  await b.shot(path.join(import.meta.dirname, '..', 'evidence', `work-features-${width}.png`));
  await b.ev(`document.querySelector('#localFeatures .lfActs button:last-child').click()`);
  // floor click -> floor info + ISO
  const whole = await cam();
  for (const lvl of [3, 28, 45]) {
    await closeFp(); await b.sleep(200);
    const closed = !(await fpOpen());
    await b.ev(`B3D.select(${lvl})`); await b.sleep(1600);
    const c = await cam();
    check(`LVL ${lvl}: floor info opens (was closed by hand)`, closed && await fpOpen());
    check(`LVL ${lvl}: floor info title`, (await b.ev(`document.getElementById('fpTitle').textContent`)).includes('LVL ' + lvl));
    check(`LVL ${lvl}: camera moved to that floor`, JSON.stringify(c.t) !== JSON.stringify(whole.t) || JSON.stringify(c.p) !== JSON.stringify(whole.p), { whole, c });
  }
  // click a floor in the Floors list
  await closeFp(); await b.ev(`document.querySelector('#flist .fr[data-l="12"] b')?.click()`); await b.sleep(1500);
  check('Floors list click opens floor info', await fpOpen());
  await b.shot(path.join(import.meta.dirname, '..', 'evidence', `work-floorclick-${width}.png`));
  // stays closed until the next floor click
  await closeFp(); await b.sleep(1200);
  check('closed by hand stays closed', !(await fpOpen()));
  // reset
  await b.ev(`document.getElementById('bReset').click()`); await b.sleep(2200);
  const after = await cam();
  check('Reset 3D returns to the whole building', JSON.stringify(after.t) === JSON.stringify(whole.t) || Math.abs(after.p[1] - whole.p[1]) < 60, { whole, after });
  // a requirements drawer is open: a floor click still shows the floor info (over the stage)
  await b.ev(`document.getElementById('b3jSearch').click()`); await b.sleep(1200);
  await b.ev(`B3D.select(20)`); await b.sleep(1800);
  const over = await b.ev(`(() => { const r = document.getElementById('fpanel').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), title: document.getElementById('fpTitle').textContent }; })()`);
  check('Search drawer open: floor click shows the floor info', over.w > 200 && over.h > 100 && over.title.includes('LVL 20'), over);
  await b.shot(path.join(import.meta.dirname, '..', 'evidence', `work-floorclick-drawer-${width}.png`));
  console.log('errors:', JSON.stringify(b.events.exceptions.slice(0, 3)), 'console:', JSON.stringify(b.events.console.filter(c => !/501/.test(c.text)).slice(0, 3)));
} catch (e) { console.log('TEST ERROR ' + String(e.message).slice(0, 300)); res.push({ n: 'run', ok: false }); }
finally { await b.close(); }
console.log(`${res.filter(r => r.ok).length}/${res.length} passed`);
process.exit(res.every(r => r.ok) ? 0 : 1);
