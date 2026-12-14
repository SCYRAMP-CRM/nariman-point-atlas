#!/usr/bin/env node
// The four fixes after the QA gate's L05 report + the two checks QA did not reach (Total "Show unit", 2D-plan floor click).
//   node tools/test-qa-fixes.mjs [origin] [--width 1366]
import path from 'node:path';
import { launch } from './browser.mjs';
const origin = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://127.0.0.1:50900';
const appPath = ({ root: '/', '3J': '/3J', '3L': '/3L' })[process.env.APP_PATH || '3J'] || '/3J';   // APP_PATH=root | 3J | 3L (the local combined copy serves the 3J work copy at "/" and "/3J")
const wi = process.argv.indexOf('--width'), width = wi > 0 ? Number(process.argv[wi + 1]) : 1366, mobile = width < 500;
const b = await launch({ width, height: mobile ? 844 : 860, mobile });
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info) : '')); };
const shot = n => b.shot(path.join(import.meta.dirname, '..', 'evidence', `qafix-${n}-${width}.png`));
const R = sel => b.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
const labels = () => b.ev(`(() => { const root = B3D.floors.get(0).group.parent; const out = []; root.traverse(o => { if (o.name && /^ctx-lbl-/.test(o.name)) out.push(o.visible && (!o.material || o.material.opacity > 0)); }); return { n: out.length, visible: out.filter(Boolean).length }; })()`);
async function openRow() {
  await b.ev(`if (!document.body.classList.contains('atlasDrawerOpen')) document.getElementById('b3jSearch').click()`); await b.sleep(900);
  await b.ev(`[...document.querySelectorAll('.atlasRequirementDrawer button')].find(x => x.textContent.trim() === 'Grades')?.click()`); await b.sleep(500);
  await b.ev(`document.querySelector('.atlasRequirementDrawer [data-grade-view="grade"]')?.click()`); await b.sleep(300);
  await b.ev(`(() => { const g = document.querySelector('.atlasRequirementDrawer select[data-grade-select]'); g.value = 'C'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`); await b.sleep(500);
  await b.ev(`(() => { const s = [...document.querySelectorAll('.atlasRequirementDrawer select')].find(x => [...x.options].some(o => o.text === 'LVL 7' && o.value === '7')); s.value = '7'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await b.until(`!!document.querySelector('.atlasUnit[data-unit-kind="tender"][data-floor="7"]')`, 20000); await b.sleep(600);
}
try {
  await b.goto(origin + appPath); await b.until('window.B3D && window.B3D.ready === true', 60000); await b.sleep(2000);
  // (0) the stage toolbar and the Options button never overlap (QA: "Floor info" and "Options" overlapped at 390)
  {
    const ov = () => b.ev(`(() => { const p = document.getElementById('pToggle'), v = document.querySelector('#stage .views'); const q = e => e.getBoundingClientRect(); const pr = q(p), vr = q(v); const kids = [...v.children].filter(e => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none'); const hidden = kids.filter(e => { const r = q(e), l = Math.max(r.left, vr.left), rr = Math.min(r.right, vr.right); return rr > l && rr > pr.left + 1 && l < pr.right - 1 && r.bottom > pr.top + 1 && r.top < pr.bottom - 1; }).map(e => (e.textContent || '').trim().slice(0, 12)); return { x: Math.max(0, Math.min(pr.right, vr.right) - Math.max(pr.left, vr.left)), under: hidden, scrolls: v.scrollWidth > v.clientWidth + 2, first: Math.round(q(kids[0]).left - vr.left) }; })()`);
    const o1 = await ov(); await b.ev(`B3D.select(3)`); await b.sleep(2500); const o2 = await ov(); await b.ev(`document.getElementById('b3jSearch').click()`); await b.sleep(1200); const o3 = await ov(); await b.ev(`document.getElementById('b3jSearch').click()`); await b.sleep(600);
    check('the stage toolbar does not run under the Options button (initial, after a floor click, with the Search drawer open)', [o1, o2, o3].every(o => o.x === 0 && o.under.length === 0 && o.first <= 6), { o1, o2, o3 });
    if (mobile) { await shot('toolbar'); await b.ev(`B3D.select(null)`); await b.sleep(800); }
  }
  // (1) floor info sheet: at least 40 % of the model stays visible; handle expands
  if (mobile) {
    for (const lvl of [28, 45]) {
      await b.ev(`document.getElementById('fpClose')?.click()`); await b.sleep(300);
      await b.ev(`B3D.select(${lvl})`); await b.sleep(2500);
      const st = await R('#stage'), fp = await R('#fpanel'), handle = await R('.atlasSheetHandle');
      const vis = fp && fp.w ? Math.max(0, Math.min(st.h, fp.y - st.y)) / st.h : 1;
      check(`390: LVL ${lvl} floor info leaves at least 40 % of the model visible`, vis >= 0.4 && handle && handle.h > 0 && (await R('#fpClose')), { vis: +vis.toFixed(2), st, fp });
    }
    await shot('floor45-sheet');
    await b.ev(`document.querySelector('.atlasSheetHandle').click()`); await b.sleep(400);
    const full = await R('#fpanel'); await b.ev(`document.querySelector('.atlasSheetHandle').click()`); await b.sleep(400); const half = await R('#fpanel');
    check('390: the handle expands the sheet (taller) and shrinks it back', full.h > half.h + 50, { half, full });
    await b.ev(`document.getElementById('fpClose').click()`); await b.sleep(300);
  }
  // Show units on "9 Grade C places"
  await openRow();
  if (mobile) {
    const st = await R('#stage'), views = await R('#stage .views'), dr = await R('.atlasRequirementDrawer');
    check('390: with the drawer open the model keeps at least 40 % of its room (stage minus buttons)', st && views && (st.h - views.h) / 608 >= 0.4, { st, views, dr });
  }
  await b.ev(`document.querySelector('.atlasUnit[data-unit-kind="tender"][data-floor="7"]').click()`); await b.until(`B3D.atlasBlockView && B3D.atlasBlockView.state().drawn === 9`, 30000).catch(() => {}); await b.sleep(2500);
  const status = await b.ev(`(document.querySelector('.atlasRequirementDrawer .atlasPickStatus')?.textContent || '') + ' | ' + (document.querySelector('#j3SelReq .atlasSelStatus')?.textContent || '') + ' | ' + (document.querySelector('.atlasPickPill, .atlasPlanLoadText')?.textContent || '')`);
  check('(2) no "No verified drawing footprint" while 9 units are lit', !/No verified drawing footprint/.test(status), status);
  const lb = await labels();
  check('(3) road and site labels hidden while units are lit', lb.n > 0 && lb.visible === 0, lb);
  const chipBtn = await R('.atlasBlockChip .atlasZoomClear');
  check('(4) the units chip over the stage has Clear highlight, in view', chipBtn && chipBtn.w > 0 && chipBtn.y > 0 && chipBtn.y + chipBtn.h <= (mobile ? 844 : 860), chipBtn);
  await b.sleep(2500);
  await shot('units-lit');
  // (4) Clear highlight
  const clr = await b.ev(`(() => { const c = document.querySelector('.atlasRequirementDrawer .atlasZoomClear'); return c ? { disabled: c.disabled, text: c.textContent } : null; })()`);
  check('(4) "Clear highlight" is visible and enabled', clr && !clr.disabled && clr.text === 'Clear highlight', clr);
  await b.ev(`document.querySelector('.atlasRequirementDrawer .atlasZoomClear').click()`); await b.sleep(1500);
  const after = await b.ev(`B3D.atlasBlockView.state().drawn`), lb2 = await labels();
  check('(4) Clear highlight removes the lit units and brings the labels back', after === 0 && lb2.visible === lb2.n, { after, lb2 });
  check('(4) the button is greyed out when nothing is lit', await b.ev(`document.querySelector('.atlasRequirementDrawer .atlasZoomClear').disabled`), null);
  // Total Requirements > Show unit on LVL 13
  await b.ev(`document.querySelector('.atlasRequirementDrawer button.btn[aria-label="Close"], .atlasRequirementDrawer .atm-actions button:last-child')?.click()`); await b.sleep(500);
  await b.ev(`document.getElementById('b3jReq').click()`); await b.sleep(2500);
  await b.ev(`(() => { const s = document.getElementById('atlasTotalScheduleChoice'); s.value = 'spatial-requirements'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await b.sleep(1200);
  await b.ev(`document.querySelector('[data-total-row="spatial35-5"]')?.click()`); await b.sleep(2500);
  await b.ev(`document.querySelector('.atlasTotalLocations summary')?.click()`); await b.sleep(400);
  await b.ev(`document.querySelector('button[data-total-kind="footprint"][data-total-pick="13"]')?.click()`); await b.until(`B3D.atlasBlockView && B3D.atlasBlockView.state().drawn === 1 && B3D.selected === 13`, 30000).catch(() => {}); await b.sleep(1500);
  check('Total Requirements > "Show unit" on LVL 13 lights the unit', await b.ev(`B3D.atlasBlockView.state().drawn === 1 && B3D.selected === 13`), await b.ev(`B3D.atlasBlockView.state().drawn`));
  await shot('total-unit-lvl13');
  // floor click inside the 2D plan: the plan follows the new floor and the floor info opens
  await b.ev(`document.querySelector('.atlasZoomClear')?.click()`);
  await b.ev(`document.getElementById('b3jReq').click()`); await b.sleep(800);   // close the Total drawer
  await b.ev(`document.querySelectorAll('.atlasViewMode')[0]?.querySelectorAll('button')[0]?.click()`); await b.sleep(3000);
  await b.ev(`document.getElementById('fpClose')?.click()`); await b.sleep(300);
  await b.ev(`B3D.select(28)`); await b.sleep(3500);
  const pl = await b.ev(`B3D.atlasPane.plan.state()`), fpOpen = await b.ev(`document.body.classList.contains('fp-open')`), mode = await b.ev(`B3D.atlasPane.state().mode`);
  check('2D plan: a floor click shows that floor in the plan and opens the floor info', mode === '2d' && pl.floor === 28 && fpOpen, { mode, floor: pl.floor, fpOpen });
  await shot('2d-floorclick');
  console.log('errors:', JSON.stringify(b.events.exceptions.slice(0, 3)), 'console:', JSON.stringify(b.events.console.filter(c => !/501/.test(c.text)).slice(0, 3)));
} catch (e) { console.log('TEST ERROR ' + String(e.message).slice(0, 300)); res.push(false); }
finally { await b.close(); }
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
