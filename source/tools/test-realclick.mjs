#!/usr/bin/env node
// A floor is selected with REAL pointer input (CDP Input.dispatchMouseEvent at 1366, Input.dispatchTouchEvent at 390), never with a scripted .click():
//   (1) a row of the Floors list, (2) a click on the 3D model, (3) a requirement row (Search > Grades > first "Show units" row of the floor).
// For every case: camera distance / elevation / target and the selected floor before and after, and whether the floor info opened.
//   node tools/test-realclick.mjs <origin> <path: 3J | root | 3L> [--width 1366] [--floors 7,13] [--json]
import path from 'node:path';
import { launch } from './browser.mjs';
const origin = process.argv[2] || 'http://127.0.0.1:50900', rawPath = process.argv[3] || '3J';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const width = Number(arg('width', 1366)), mobile = width < 500, floors = String(arg('floors', '7,13')).split(',').map(Number);
const appPath = rawPath === 'root' ? '/' : '/' + rawPath.replace(/^[\\/]+/, '');
const b = await launch({ width, height: mobile ? 844 : 860, mobile });
const results = [];
const cam = () => b.ev(`(() => { const c = B3D.controls.object, t = B3D.controls.target, d = c.position.distanceTo(t); const r = v => Math.round(v * 10) / 10; const fp = document.getElementById('fpanel'); return { d: r(d), el: Math.round(Math.asin((c.position.y - t.y) / d) * 1800 / Math.PI) / 10, t: [r(t.x), r(t.y), r(t.z)], sel: B3D.selected, fpOpen: document.body.classList.contains('fp-open') && !!fp && getComputedStyle(fp).display !== 'none' && fp.getBoundingClientRect().width > 0 }; })()`);
const settled = async () => { let prev = ''; for (let i = 0; i < 50; i++) { const c = JSON.stringify((({ d, el, t }) => ({ d, el, t }))(await cam())); if (c === prev) return cam(); prev = c; await b.sleep(900); } return cam(); };
const rectOf = sel => b.ev(`(() => { const e = typeof ${JSON.stringify(sel)} === 'string' ? document.querySelector(${JSON.stringify(sel)}) : null; if (!e) return null; e.scrollIntoView({ block: 'center', inline: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; })()`);
// real pointer: mouse at 1366, touch at 390
async function realClick(x, y) {
  if (mobile) { await b.cmd('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await b.sleep(60); await b.cmd('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  else { await b.cmd('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); await b.sleep(40); await b.cmd('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await b.sleep(50); await b.cmd('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); }
}
const clickSel = async sel => { const r = await rectOf(sel); if (!r || !r.w) return false; await b.sleep(250); const r2 = await rectOf(sel); await realClick(r2.x, r2.y); return true; };
const load = async () => { await b.goto(origin + appPath); await b.until('window.B3D && window.B3D.ready === true', 90000); await b.sleep(2500); };
const record = (method, floor, before, after, extra) => { const moved = Math.abs(after.d - before.d) > 1 || Math.hypot(after.t[0] - before.t[0], after.t[1] - before.t[1], after.t[2] - before.t[2]) > 1; const row = { path: appPath, width, method, floor, selected: after.sel, before: { d: before.d, el: before.el }, after: { d: after.d, el: after.el }, moved, iso: Math.abs(after.el - 35.3) <= 3, fpOpen: after.fpOpen, ...extra }; results.push(row); console.log(`${row.moved && row.iso && row.selected === floor ? 'OK  ' : 'FAIL'} ${appPath} @${width} ${method} LVL ${floor}: camera d ${before.d} el ${before.el} -> d ${after.d} el ${after.el}; selected ${after.sel}; floor info ${after.fpOpen ? 'open' : 'closed'}${extra ? ' ' + JSON.stringify(extra) : ''}`); };
try {
  for (const lvl of floors) {
    // (1) the Floors list
    await load(); const b1 = await settled();
    // the Floors panel is open by default on a wide screen; if it is closed, the header button "Floors" opens it (a real click)
    if (!(await b.ev(`document.body.classList.contains('fl-open')`))) { await clickSel('#b3jFloors'); await b.sleep(1200); }
    const okRow = await clickSel('#flist .fr[data-l="' + lvl + '"] b');
    await b.sleep(1500); record('Floors list (real ' + (mobile ? 'touch' : 'mouse') + ')', lvl, b1, await settled(), okRow ? undefined : { note: 'row not found' });
    // (2) the 3D model: a point where the first thing hit is that floor
    await load(); const b2 = await settled();
    const pt = await b.ev(`(() => { const B = B3D, T = B.THREE, cam = B.controls.object, root = B.floors.get(0).group.parent, g = B.floors.get(${lvl}).group, st = document.getElementById('stage'), sr = st.getBoundingClientRect(), rc = new T.Raycaster(), v = B.visibleStage(); let best = null; for (let y = v.y + 20; y < v.y + v.h - 10; y += 8) for (let x = v.x + 10; x < v.x + v.w - 10; x += 8) { rc.setFromCamera(new T.Vector2((x / v.stage.w) * 2 - 1, -(y / v.stage.h) * 2 + 1), cam); const hit = rc.intersectObjects(root.children, true).find(h => h.object.visible); if (!hit) continue; let o = hit.object, inG = false; while (o) { if (o === g) { inG = true; break; } o = o.parent; } if (inG) { const d = Math.hypot(x - (v.x + v.w / 2), y - (v.y + v.h / 2)); if (!best || d < best.d) best = { x: sr.left + x, y: sr.top + y, d }; } } return best; })()`);
    if (pt) { await realClick(pt.x, pt.y); await b.sleep(1500); record('3D model click (real ' + (mobile ? 'touch' : 'mouse') + ')', lvl, b2, await settled()); }
    else console.log(`SKIP ${appPath} @${width} 3D click LVL ${lvl}: no visible point of the floor in the whole-building view`);
    // (3) a requirement row (Search > Grades > floor filter > first Show units row), clicked with the real pointer
    await load(); const b3 = await settled();
    await b.ev(`document.getElementById('b3jSearch').click()`); await b.sleep(1200);
    await b.ev(`[...document.querySelectorAll('.atlasRequirementDrawer button')].find(x => x.textContent.trim() === 'Grades')?.click()`); await b.sleep(600);
    await b.ev(`document.querySelector('.atlasRequirementDrawer [data-grade-view="grade"]')?.click()`); await b.sleep(400);
    await b.ev(`(() => { const s = [...document.querySelectorAll('.atlasRequirementDrawer select')].find(x => [...x.options].some(o => o.value === '${lvl}' && /^LVL/.test(o.text))); if (s) { s.value = '${lvl}'; s.dispatchEvent(new Event('change', { bubbles: true })); } })()`);
    await b.until(`!!document.querySelector('.atlasUnit[data-unit-kind="tender"][data-floor="${lvl}"]')`, 30000).catch(() => {}); await b.sleep(900);
    await b.ev(`(() => { const u = [...document.querySelectorAll('.atlasUnit[data-unit-kind="tender"][data-floor="${lvl}"]')].find(x => /Show units|Show floor/.test(x.textContent)); if (u) u.setAttribute('data-rc', 'req'); return !!u; })()`);
    const okReq = await clickSel('.atlasUnit[data-rc="req"]'); await b.sleep(2500);
    record('requirement row (real ' + (mobile ? 'touch' : 'mouse') + ')', lvl, b3, await settled(), okReq ? { lit: await b.ev(`B3D.atlasBlockView ? B3D.atlasBlockView.state().drawn : -1`) } : { note: 'row not found' });
  }
  console.log('errors:', JSON.stringify(b.events.exceptions.slice(0, 3)), 'console:', JSON.stringify(b.events.console.filter(c => !/501/.test(c.text)).slice(0, 3)));
} catch (e) { console.log('TEST ERROR ' + String(e.message).slice(0, 300)); }
finally { await b.close(); }
if (process.argv.includes('--json')) console.log(JSON.stringify(results));
process.exit(results.every(r => r.moved && r.iso && r.selected === r.floor) && results.length ? 0 : 1);
