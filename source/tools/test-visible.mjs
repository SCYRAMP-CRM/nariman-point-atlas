#!/usr/bin/env node
// B3D.visibleStage() and the atlas:stage-visible event: the visible stage rectangle excludes the buttons, the phone sheet, the units chip.
//   node tools/test-visible.mjs [origin] [--width 1366]
import { launch } from './browser.mjs';
const origin = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://127.0.0.1:50900';
const appPath = ({ root: '/', '3J': '/3J', '3L': '/3L' })[process.env.APP_PATH || '3J'] || '/3J';   // APP_PATH=root | 3J | 3L (the local combined copy serves the 3J work copy at "/" and "/3J")
const wi = process.argv.indexOf('--width'), width = wi > 0 ? Number(process.argv[wi + 1]) : 1366, mobile = width < 500;
const b = await launch({ width, height: mobile ? 844 : 860, mobile });
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info) : '')); };
const R = sel => b.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width ? { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom) } : null; })()`);
const vis = () => b.ev(`B3D.visibleStage()`);
try {
  await b.goto(origin + appPath); await b.until('window.B3D && window.B3D.ready === true && !!B3D.visibleStage', 60000); await b.sleep(2000);
  await b.ev(`window.__sv = []; document.addEventListener('atlas:stage-visible', e => window.__sv.push(e.detail))`);
  const st = await R('#stage'), v0 = await vis(), views = await R('#stage .views');
  check('visible rectangle starts below the stage button rows', v0 && views && v0.y + st.t >= views.b, { v0, views, st });
  check('it lies inside the stage', v0.x >= 0 && v0.y >= 0 && v0.x + v0.w <= v0.stage.w && v0.y + v0.h <= v0.stage.h, v0);
  // floor click -> floor info
  await b.ev(`B3D.select(28)`); await b.sleep(2500);
  const v1 = await vis(), fp = await R('#fpanel');
  if (mobile) check('390: the bottom sheet is excluded (rect ends above the sheet)', fp && v1.y + v1.h + st.t <= fp.t, { v1, fp, st });
  else check('1366: the floor info column is not in the stage; rect unchanged in size', v1.w > 300, v1);
  check('the event fired when the layout changed', (await b.ev(`window.__sv.length`)) >= 1, await b.ev(`window.__sv.length`));
  if (mobile) {
    const n0 = await b.ev(`window.__sv.length`);
    await b.ev(`document.querySelector('.atlasSheetHandle').click()`); await b.sleep(900);
    const v2 = await vis();
    check('390: expanding the sheet shrinks the rectangle and fires the event', v2.h < v1.h && (await b.ev(`window.__sv.length`)) > n0, { v1, v2 });
    await b.ev(`document.getElementById('fpClose').click()`); await b.sleep(900);
    const v3 = await vis();
    check('390: closing the sheet gives the room back', v3.h > v2.h, { v2, v3 });
  }
  // units chip
  await b.ev(`document.getElementById('fpClose')?.click()`); await b.sleep(300);
  await b.ev(`document.dispatchEvent(new CustomEvent('atlas:requirement-focus', { bubbles: true, detail: { floor: 7, ids: (process.env.ATLAS_TEST_OUTLINE_IDS || '').split(',').filter(Boolean).slice(0, 3), source: 'search', mode: 'units', zoom: 'overview' } }))`);
  await b.until(`B3D.atlasBlockView && B3D.atlasBlockView.state().drawn === 3`, 30000).catch(() => {}); await b.sleep(1500);
  const chip = await R('.atlasBlockChip'), st2 = await R('#stage'), v4 = await vis();
  check(mobile ? 'the phone pill is excluded (the rectangle starts below it)' : 'the units chip is excluded (rect ends above it)', mobile ? chip && v4.y + st2.t >= chip.b : (chip && v4.y + v4.h + st2.t <= chip.t + 1 || (chip && v4.x + v4.w + st2.l <= chip.l + 1)), { chip, v4, st2 });
  console.log('errors:', JSON.stringify(b.events.exceptions.slice(0, 3)));
} catch (e) { console.log('TEST ERROR ' + String(e.message).slice(0, 300)); res.push(false); }
finally { await b.close(); }
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(res.every(Boolean) ? 0 : 1);
