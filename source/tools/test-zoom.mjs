#!/usr/bin/env node
// The owner's rule on the LOCAL 3J work copy: "Show units" frames the WHOLE FLOOR from outside, the same as a floor click
// (3D: the floor's ISO view; 2D: the floor-fit scale). It never zooms into the object and never goes deeper than the floor view; the units are only
// highlighted. The Overview | Close-up switch no longer exists.
//   node tools/test-zoom.mjs [origin] [--width 1366]
import path from 'node:path';
import { launch } from './browser.mjs';
const origin = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://127.0.0.1:50900';
const appPath = ({ root: '/', '3J': '/3J', '3L': '/3L' })[process.env.APP_PATH || '3J'] || '/3J';   // APP_PATH=root | 3J | 3L (the local combined copy serves the 3J work copy at "/" and "/3J")
const wi = process.argv.indexOf('--width'), width = wi > 0 ? Number(process.argv[wi + 1]) : 1366, mobile = width < 500;
const b = await launch({ width, height: mobile ? 844 : 860, mobile });
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info) : '')); };
const shot = n => b.shot(path.join(import.meta.dirname, '..', 'evidence', `zoom-${n}-${width}.png`));
const cam = () => b.ev(`(() => { const c = B3D.controls.object, t = B3D.controls.target; const r = v => Math.round(v * 10) / 10; return { p: [r(c.position.x), r(c.position.y), r(c.position.z)], t: [r(t.x), r(t.y), r(t.z)], d: r(c.position.distanceTo(t)), ortho: !!c.isOrthographicCamera }; })()`);
const settled = async () => { let prev = ''; for (let i = 0; i < 40; i++) { const c = JSON.stringify(await cam()); if (c === prev) return JSON.parse(c); prev = c; await b.sleep(900); } return JSON.parse(prev); };
// the floor plate projected to the screen must lie inside the visible stage rectangle
const inside = (ptsExpr) => b.ev(`(async () => { const B = B3D, cam = B.controls.object; cam.updateMatrixWorld(); const v = B.visibleStage(); const pts = ${ptsExpr}; let out = 0; for (const p of pts) { const q = p.clone().project(cam); const x = (q.x * 0.5 + 0.5) * v.stage.w, y = (1 - (q.y * 0.5 + 0.5)) * v.stage.h; if (Math.max(v.x - x, x - (v.x + v.w), v.y - y, y - (v.y + v.h)) > 8) out++; } return { n: pts.length, out }; })()`);
const PLATE = lvl => `(() => { const f = B3D.floors.get(${lvl}); f.group.updateWorldMatrix(true, true); const m = f.meshes.plate, pos = m.geometry.attributes.position, a = []; for (let i = 0; i < pos.count; i++) a.push(new B3D.THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld)); return a; })()`;
const drawn = () => b.ev(`B3D.atlasBlockView ? B3D.atlasBlockView.state().drawn : -1`);
// "the same as a floor click": the same distance (within the chip's small change of the visible area) and never deeper
// The fit rule is the floor click's: the whole floor in the ISO view, fitted into the free part of the stage (stage minus drawer, buttons, units chip, and the floor info
// only while it is shown). So the requirement framing is never CLOSER than the floor click with nothing open (the largest free area); it is farther when a drawer takes room.
// On a phone the floor click also opens the 40 % floor-info sheet, so its free area differs from a requirement click's: there only the ISO angle and 'whole floor inside the visible stage' are compared.
const elev = c => Math.round(Math.asin((c.p[1] - c.t[1]) / c.d) * 1800 / Math.PI) / 10;   // degrees above the horizon (the floor ISO view is 35.3; a close-up looks straight down, 90)
const notDeeper = (req, ref) => Math.abs(elev(req) - 35.3) <= 3 && (mobile || req.d >= ref.d * 0.85);
async function openRow() {
  await b.ev(`if (!document.body.classList.contains('atlasDrawerOpen')) document.getElementById('b3jSearch').click()`); await b.sleep(900);
  await b.ev(`[...document.querySelectorAll('.atlasRequirementDrawer button')].find(x => x.textContent.trim() === 'Grades')?.click()`); await b.sleep(500);
  await b.ev(`document.querySelector('.atlasRequirementDrawer [data-grade-view="grade"]')?.click()`); await b.sleep(300);
  await b.ev(`(() => { const g = document.querySelector('.atlasRequirementDrawer select[data-grade-select]'); g.value = 'C'; g.dispatchEvent(new Event('change', { bubbles: true })); })()`); await b.sleep(500);
  await b.ev(`(() => { const s = [...document.querySelectorAll('.atlasRequirementDrawer select')].find(x => [...x.options].some(o => o.text === 'LVL 7' && o.value === '7')); s.value = '7'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await b.until(`!!document.querySelector('.atlasUnit[data-unit-kind="tender"][data-floor="7"]')`, 20000); await b.sleep(600);
}
const clickRow = () => b.ev(`document.querySelector('.atlasUnit[data-unit-kind="tender"][data-floor="7"]').click()`);
try {
  await b.goto(origin + appPath); await b.until('window.B3D && window.B3D.ready === true && !!B3D.visibleStage', 60000); await b.sleep(1500);
  await b.ev(`window.__evts = []; document.addEventListener('atlas:requirement-focus', e => window.__evts.push((e.detail.zoom || 'none') + ':' + e.detail.ids.length), true)`);
  await b.ev(`document.getElementById('b3jSearch').click()`); await b.sleep(1200);
  const sw = await b.ev(`({ close: document.querySelectorAll('[data-zoom="close"]').length, over: document.querySelectorAll('[data-zoom]').length, clear: !!document.querySelector('.atlasRequirementDrawer .atlasZoomClear'), text: [...document.querySelectorAll('button')].filter(x => /close-up|overview/i.test(x.textContent)).map(x => x.textContent.trim()), zoom: window.__atlasZoom })`);
  check('no Overview / Close-up buttons anywhere; "Clear highlight" stays in the Search drawer', sw.over === 0 && sw.close === 0 && sw.text.length === 0 && sw.clear && sw.zoom === 'overview', sw);
  // ---- 3D: LVL 7 (Grades > Grade C > LVL 7 > "9 Grade C places")
  await b.ev(`document.getElementById('b3jSearch').click()`); await b.sleep(600);   // close the drawer: the reference floor click has the whole stage
  await b.ev(`B3D.select(7)`); const floor7 = await settled();
  check('floor click LVL 7: the whole floor in ISO inside the visible stage (reference)', floor7.d > 40 && (await inside(PLATE(7))).out === 0, floor7);
  await b.ev(`document.getElementById('fpClose')?.click()`); await b.ev(`B3D.select(20)`); await settled();
  await openRow();
  await clickRow(); await b.until(`B3D.selected === 7 && B3D.atlasBlockView && B3D.atlasBlockView.state().drawn === 9`, 30000).catch(() => {}); await b.sleep(1500);
  const req7 = await settled(); const pl7 = await inside(PLATE(7));
  check('3D LVL 7 (from another floor): 9 units lit, the floor framed from outside, not deeper than a floor click, floor inside the visible stage', (await drawn()) === 9 && notDeeper(req7, floor7) && pl7.out === 0, { floor7, req7, pl7 });
  await shot('3d-lvl7');
  // the same floor again (the camera may be anywhere): back to the floor view, never deeper
  await b.ev(`document.querySelector('.atlasRequirementDrawer .atlasZoomClear')?.click()`); await b.sleep(800);
  await clickRow(); await b.sleep(2500); const again7 = await settled();
  check('3D LVL 7 (same floor): still the floor view, never deeper than a floor click', (await drawn()) === 9 && notDeeper(again7, floor7), { floor7, again7 });
  // ---- 3D: LVL 13 through Total Requirements > Spatial requirements > "Receptionist / PS area" (1 unit)
  await b.ev(`document.querySelector('.atlasRequirementDrawer .atlasZoomClear')?.click()`); await b.sleep(500);
  await b.ev(`document.querySelector('.atlasRequirementDrawer button.btn[aria-label="Close"], .atlasRequirementDrawer .atm-actions button:last-child')?.click()`); await b.sleep(500);
  await b.ev(`document.getElementById('fpClose')?.click()`); await b.ev(`B3D.select(13)`); const floor13 = await settled();
  await b.ev(`document.getElementById('fpClose')?.click()`); await b.ev(`B3D.select(28)`); await settled();
  await b.ev(`document.getElementById('b3jReq').click()`); await b.sleep(2500);
  await b.ev(`(() => { const s = document.getElementById('atlasTotalScheduleChoice'); s.value = 'spatial-requirements'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`); await b.sleep(1200);
  await b.ev(`document.querySelector('[data-total-row="spatial35-5"]')?.click()`); await b.sleep(2500);
  await b.ev(`document.querySelector('.atlasTotalLocations summary')?.click()`); await b.sleep(400);
  await b.ev(`document.querySelector('button[data-total-kind="footprint"][data-total-pick="13"]')?.click()`); await b.until(`B3D.atlasBlockView && B3D.atlasBlockView.state().drawn === 1 && B3D.selected === 13`, 30000).catch(() => {}); await b.sleep(1500);
  const req13 = await settled(); const pl13 = await inside(PLATE(13));
  check('3D LVL 13 (Total, "Show unit"): unit lit, the floor framed from outside, not deeper than a floor click, floor inside the visible stage', (await drawn()) === 1 && notDeeper(req13, floor13) && pl13.out === 0, { floor13, req13, pl13 });
  await shot('3d-lvl13');
  check('Total Requirements has Clear highlight and no zoom switch', await b.ev(`!!document.querySelector('.atlasTotalTools .atlasZoomClear') && !document.querySelector('.atlasTotalTools [data-zoom]')`), null);
  // ---- 2D plan: floor click = floor-fit scale; a requirement click gives the same scale (units lit)
  await b.ev(`document.querySelector('.atlasZoomClear')?.click()`);
  await b.ev(`document.getElementById('b3jReq').click()`); await b.sleep(800);   // close the Total drawer
  await b.ev(`document.querySelectorAll('.atlasViewMode')[0]?.querySelectorAll('button')[0]?.click()`); await b.sleep(3000);
  const zoom2d = () => b.ev(`B3D.atlasPane.plan.state().zoom`);
  for (const lvl of [7, 13]) {
    await b.ev(`document.getElementById('fpClose')?.click()`); await b.ev(`B3D.select(${lvl === 7 ? 28 : 7})`); await b.sleep(3500);
    await b.ev(`B3D.select(${lvl})`); await b.sleep(3500);
    const zFloor = await zoom2d();
    await b.ev(`B3D.atlasPane.plan.zoomBy(3)`); await b.sleep(1500); const zIn = await zoom2d();
    if (lvl === 7) { await openRow(); await clickRow(); }
    else { await b.ev(`document.querySelector('.atlasRequirementDrawer button.btn[aria-label="Close"], .atlasRequirementDrawer .atm-actions button:last-child')?.click()`); await b.sleep(400); await b.ev(`document.getElementById('b3jReq').click()`); await b.sleep(2000);
      await b.ev(`document.querySelector('[data-total-row="spatial35-5"]')?.click()`); await b.sleep(2500); await b.ev(`document.querySelector('.atlasTotalLocations summary')?.click()`); await b.sleep(400);
      await b.ev(`document.querySelector('button[data-total-kind="footprint"][data-total-pick="13"]')?.click()`); }
    await b.sleep(4500);
    const zReq = await zoom2d(), n = await b.ev(`B3D.atlasPane.plan.state().focus ? B3D.atlasPane.plan.state().focus.ids.length : 0`);
    check(`2D LVL ${lvl}: floor-click scale ${zFloor} vs requirement-click scale ${zReq} (equal, units lit: ${n})`, zIn > zFloor * 2 && zFloor > 0 && Math.abs(zReq - zFloor) <= Math.max(0.05, zFloor * 0.05) && n === (lvl === 7 ? 9 : 1), { zFloor, zIn, zReq, n });
    if (lvl === 7) await shot('2d-lvl7'); else await shot('2d-lvl13');
  }
  check('plan toolbar has Clear highlight and no zoom switch', await b.ev(`!!document.querySelector('.atlasPlanTools .atlasZoomClear') && !document.querySelector('.atlasPlanTools [data-zoom]')`), null);
  const ev = await b.ev(`window.__evts`);
  check('every atlas:requirement-focus event carries zoom "overview" (no "close")', ev.length > 0 && ev.every(x => x.startsWith('overview:')), ev);
  console.log('errors:', JSON.stringify(b.events.exceptions.slice(0, 3)), 'console:', JSON.stringify(b.events.console.filter(c => !/501/.test(c.text)).slice(0, 3)));
} catch (e) { console.log('TEST ERROR ' + String(e.message).slice(0, 300)); res.push(false); }
finally { await b.close(); }
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
