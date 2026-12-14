#!/usr/bin/env node
// Framing inside the VISIBLE stage rectangle (QA's last two defects): the floor in the ISO view (also behind the 40 % phone sheet) and the 9 lit units (Show units frames the whole floor; there is no Close-up)
// (also with the Search drawer open and the units chip) are projected to the screen and must lie inside B3D.visibleStage().
//   node tools/test-framing.mjs [origin] [--width 1366]
import path from 'node:path';
import { launch } from './browser.mjs';
const origin = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://127.0.0.1:50900';
const appPath = ({ root: '/', '3J': '/3J', '3L': '/3L' })[process.env.APP_PATH || '3J'] || '/3J';   // APP_PATH=root | 3J | 3L (the local combined copy serves the 3J work copy at "/" and "/3J")
const wi = process.argv.indexOf('--width'), width = wi > 0 ? Number(process.argv[wi + 1]) : 1366, mobile = width < 500;
const b = await launch({ width, height: mobile ? 844 : 860, mobile });
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info) : '')); };
const shot = n => b.shot(path.join(import.meta.dirname, '..', 'evidence', `framing-${n}-${width}.png`));
const moving = () => b.ev(`B3D.atlasBlockView ? B3D.atlasBlockView.state().moving : false`);
const settle = async () => { await b.sleep(900); for (let i = 0; i < 40; i++) { if (!(await moving())) { await b.sleep(500); if (!(await moving())) return; } await b.sleep(500); } };
// project points to stage pixels and report how many fall outside the visible rectangle
const outside = (pointsExpr) => b.ev(`(async () => {
  const B = B3D, T = B.THREE, cam = B.controls.object; cam.updateMatrixWorld(); const v = B.visibleStage(), sw = v.stage.w, sh = v.stage.h;
  const pts = ${pointsExpr}; let out = 0, n = 0, worst = 0;
  for (const p of pts) { const q = p.clone().project(cam); const x = (q.x * 0.5 + 0.5) * sw, y = (1 - (q.y * 0.5 + 0.5)) * sh; n++;
    const dx = Math.max(v.x - x, x - (v.x + v.w), 0), dy = Math.max(v.y - y, y - (v.y + v.h), 0), d = Math.max(dx, dy); if (d > 8) { out++; worst = Math.max(worst, Math.round(d)); } }
  return { n, out, worst, rect: v };
})()`);
const plate = lvl => `(() => { const f = B3D.floors.get(${lvl}); f.group.updateWorldMatrix(true, true); const m = f.meshes.plate, pos = m.geometry.attributes.position, a = []; for (let i = 0; i < pos.count; i += 1) a.push(new B3D.THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)); return a; })()`;
const units = (lvl, ids) => `await (async () => { const m = await import('/3j/lib/b3d-atlas-floor-info.js'); const v = await m.loadVerifiedFloor(B3D.client3j.release, B3D.client3j.model, ${lvl}); const f = B3D.floors.get(${lvl}); f.group.updateWorldMatrix(true, true); const want = new Set(${JSON.stringify(ids)}); const a = [];
  for (const r of v.rows) if (want.has(r.id) && r.geometry) for (const ring of r.geometry.rings) for (const [x, y] of ring) a.push(f.group.localToWorld(new B3D.THREE.Vector3(x, y, f.slabMm))); return a; })()`;
// how many projected points fall under the units chip (or the phone pill)
const underChip = (pointsExpr) => b.ev(`(async () => { const B = B3D, cam = B.controls.object; cam.updateMatrixWorld(); const chip = document.querySelector('.atlasBlockChip'); if (!chip || chip.hidden) return { n: 0, under: 0, chip: null }; const cr = chip.getBoundingClientRect(), sr = document.getElementById('stage').getBoundingClientRect(), v = B.visibleStage(); const pts = ${pointsExpr}; let under = 0; for (const p of pts) { const q = p.clone().project(cam); const x = sr.left + (q.x * 0.5 + 0.5) * v.stage.w, y = sr.top + (1 - (q.y * 0.5 + 0.5)) * v.stage.h; if (x > cr.left - 2 && x < cr.right + 2 && y > cr.top - 2 && y < cr.bottom + 2) under++; } return { n: pts.length, under, chip: { l: Math.round(cr.left), t: Math.round(cr.top), r: Math.round(cr.right), b: Math.round(cr.bottom) } }; })()`);
const IDS = (process.env.ATLAS_TEST_OUTLINE_IDS || '').split(',').filter(Boolean);   // outline ids of a floor with units: a private list (comma separated)
async function openRow() {
  await b.ev(`if (!document.body.classList.contains('atlasDrawerOpen')) document.getElementById('b3jSearch').click()`); await b.sleep(900);
  await b.ev(`[...document.querySelectorAll('.atlasRequirementDrawer button')].find(x => x.textContent.trim() === 'Grades')?.click()`); await b.sleep(500);
  await b.ev(`document.querySelector('.atlasRequirementDrawer [data-grade-view="grade"]')?.click()`); await b.sleep(300);
  await b.ev(`(() => { const g = document.querySelector('.atlasRequirementDrawer select[data-grade-select]'); g.value = 'C'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`); await b.sleep(500);
  await b.ev(`(() => { const s = [...document.querySelectorAll('.atlasRequirementDrawer select')].find(x => [...x.options].some(o => o.text === 'LVL 7' && o.value === '7')); s.value = '7'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await b.until(`!!document.querySelector('.atlasUnit[data-unit-kind="tender"][data-floor="7"]')`, 20000); await b.sleep(600);
}
try {
  await b.goto(origin + appPath); await b.until('window.B3D && window.B3D.ready === true && !!B3D.visibleStage', 60000); await b.sleep(2000);
  // 1. ISO floor view: the whole floor plate inside the visible rectangle (on a phone: above the 40 % sheet)
  for (const lvl of [3, 28, 45]) {
    await b.ev(`document.getElementById('fpClose')?.click()`); await b.sleep(300);
    await b.ev(`B3D.select(${lvl})`); await b.sleep(1500); await settle();
    const o = await outside(plate(lvl));
    check(`LVL ${lvl} ISO view: the whole floor lies inside the visible stage`, o.out === 0, o);
    if (lvl === 28) await shot('iso-28');
  }
  await b.ev(`document.getElementById('fpClose')?.click()`); await b.sleep(300);
  // 2. Show units with the drawer open (the whole floor from outside, units only lit)
  await openRow();
  await b.ev(`document.querySelector('.atlasUnit[data-unit-kind="tender"][data-floor="7"]').click()`); await b.until(`B3D.atlasBlockView && B3D.atlasBlockView.state().drawn === 9`, 30000).catch(() => {}); await settle();
  let o = await outside(units(7, IDS));
  check('Show units: all 9 lit units inside the visible stage (drawer open, chip shown)', o.n > 0 && o.out === 0, o);
  const uo = await underChip(units(7, IDS));
  check('Show units: no lit unit runs under the units chip / pill', uo.n > 0 && uo.under === 0, uo);
  await shot('units-overview');
  if (mobile) {
    const pv = await b.ev(`(() => { const sr = document.getElementById('stage').getBoundingClientRect(); const rect = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round(r.left - sr.left), r: Math.round(r.right - sr.left), vis: r.width > 0 }; };
      const P = '.atlasChipPill ', cl = document.querySelector(P + '.atlasZoomClear'), cap = document.querySelector(P + '> small');
      return { sw: sr.width, hasSwitch: !!document.querySelector(P + '[data-zoom]'), clear: rect(cl), clearFont: getComputedStyle(cl).fontSize, clearW: Math.round(cl.getBoundingClientRect().width), capW: Math.round(cap.getBoundingClientRect().width), capText: cap.textContent.slice(0, 24) }; })()`);
    check('390: the pill shows the caption and Clear (once) inside the stage, no Overview / Close-up buttons', !pv.hasSwitch && pv.clear && pv.clear.vis && pv.clear.l >= 0 && pv.clear.r <= pv.sw + 1 && pv.clearFont === '0px' && pv.clearW < 80 && pv.capW >= 90, pv); }
  await shot('units-pill');
  // 3. closing the drawer gives room: the camera refits only if something is covered; the units stay inside
  await b.ev(`document.querySelector('.atlasRequirementDrawer .atm-actions button:last-child, .atlasRequirementDrawer button[aria-label="Close"]')?.click()`); await b.sleep(1500); await settle();
  o = await outside(units(7, IDS));
  check('after the drawer closes the lit units are still inside the visible stage', o.out === 0, o);
  console.log('errors:', JSON.stringify(b.events.exceptions.slice(0, 3)));
} catch (e) { console.log('TEST ERROR ' + String(e.message).slice(0, 300)); res.push(false); }
finally { await b.close(); }
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
