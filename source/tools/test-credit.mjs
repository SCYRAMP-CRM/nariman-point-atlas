#!/usr/bin/env node
// The heading "Nariman Point Atlas" and, BELOW it, the small line "Made by Vivek Bhole" at the top left of the page header (the brand block of the top bar), on the 3J page ("/" and "/3J") and on the Option 3L page ("/3L").
// Exactly once, readable, no room taken: NOTHING of the layout, the stage, the top bar or the camera moved because of it, and it never collides with a button (also with the statements on).
//   node tools/test-credit.mjs <origin> [--width 1366] [--baseline <origin of the same build WITHOUT the byline>] [--paths root,3J,3L]
import { launch } from './browser.mjs';
const origin = process.argv[2] || 'http://127.0.0.1:50970';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const width = Number(arg('width', 1366)), mobile = width < 500, baseline = arg('baseline', ''), paths = String(arg('paths', 'root,3J,3L')).split(',');
const CREDIT = 'Made by Vivek Bhole', HEADING = 'Nariman Point Atlas', NAME_SRC = CREDIT.replace(/^Made by /, '').split(' ').join('|');   // the name words, taken from the credit line
const res = []; const check = (n, ok, info) => { res.push(!!ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (!ok && info !== undefined ? '  ' + JSON.stringify(info).slice(0, 700) : '')); };
const urlOf = (o, p) => o + (p === 'root' ? '/' : '/' + p);
const geo = b => b.ev(`(() => { const tb = document.getElementById('j3Toolbar'), st = document.getElementById('stage').getBoundingClientRect(), top = document.querySelector('.topbar').getBoundingClientRect(), D = window.__dbg; return { topbarH: Math.round(top.height * 10) / 10, stageTop: Math.round(st.top * 10) / 10, stageH: Math.round(st.height), stageW: Math.round(st.width), toolbarH: tb ? Math.round(tb.getBoundingClientRect().height * 10) / 10 : null, docH: document.documentElement.scrollHeight, docW: document.documentElement.scrollWidth, d: D ? Math.round(D.camera.position.distanceTo(D.controls.target) * 10) / 10 : null }; })()`);
async function open(o, p) {
  const b = await launch({ width, height: mobile ? 844 : 860, mobile });
  await b.goto(urlOf(o, p)); await b.until('window.B3D && window.B3D.ready === true', 90000); await b.sleep(3500);
  return b;
}
for (const p of paths) {
  const b = await open(origin, p);
  try {
    const info = await b.ev(`(() => { const all = [...document.querySelectorAll('.j3-byline')]; const e = all[0], R = x => { const r = x.getBoundingClientRect(); return [Math.round(r.left * 10) / 10, Math.round(r.top * 10) / 10, Math.round(r.right * 10) / 10, Math.round(r.bottom * 10) / 10]; }, q = e && getComputedStyle(e), h1 = document.querySelector('.topbar h1.title'), brand = e && e.parentElement;
      const html = document.documentElement.outerHTML.split(${JSON.stringify(CREDIT)}).join('[credit]'), others = [...html.matchAll(new RegExp(${JSON.stringify(NAME_SRC)}, 'gi'))].map(m => html.slice(Math.max(0, m.index - 60), m.index + 30).replace(/\\s+/g, ' ')).map(c => c.slice(-90));
      const boxes = [...document.querySelectorAll('.topbar button, .topbar a, #j3Toolbar button, #j3Toolbar .j3status, .topbar h1, .topbar .eyebrow')].filter(x => x.getBoundingClientRect().width > 0).map(x => ({ id: x.id || x.textContent.trim().slice(0, 16), r: R(x) }));
      const me = e && R(e), hit = me && boxes.filter(o => !(o.id === (h1 && h1.textContent.trim().slice(0, 16))) && me[0] < o.r[2] - 0.5 && o.r[0] < me[2] - 0.5 && me[1] < o.r[3] - 0.5 && o.r[1] < me[3] - 0.5).map(o => o.id);
      const h1r = h1 && R(h1); return { n: all.length, text: e && e.textContent, rect: me, h1text: h1 && h1.textContent.trim(), h1rect: h1r, title: document.title, pos: q && q.position, pe: q && q.pointerEvents, fs: q && parseFloat(q.fontSize), vis: q && q.visibility, parentClass: brand && brand.className, last: brand && brand.lastElementChild === e, inTopbar: !!(e && e.closest('.topbar')), w: innerWidth, h: innerHeight, bodyHas: document.body.innerText.includes(${JSON.stringify(CREDIT)}), hits: others.length, others, collide: hit, oldCorner: !!document.querySelector('.j3-credit') }; })()`);
    const KNOWN_LIVE_3J_NOTE = c => (process.env.ATLAS_KNOWN_NOTES ? new RegExp(process.env.ATLAS_KNOWN_NOTES).test(c) : false);   // older notes of the base viewer that name someone (a private list)
    check(`${p} @${width}: the heading "${HEADING}" is visible at the top left of the header and the tab title starts with it`, info.h1text === HEADING && info.h1rect && info.h1rect[0] >= 0 && info.h1rect[2] <= info.w && info.title.startsWith(HEADING), { h1: info.h1text, title: info.title });
    check(`${p} @${width}: exactly one credit line "${CREDIT}", the last line of the brand block of the header, below the heading and left-aligned with it, no old corner line` + (p === '3L' ? ', and no other mention of a name anywhere in the page' : ' (the live 3J viewer carries one older note of its own that names him, unchanged and reported)'), info.n === 1 && info.text === CREDIT && info.last && info.parentClass === 'j3-brand' && info.inTopbar && info.rect && info.rect[1] >= info.h1rect[3] - 4 && Math.abs(info.rect[0] - info.h1rect[0]) <= 1 && !info.oldCorner && (p === '3L' ? info.hits === 0 : info.others.every(KNOWN_LIVE_3J_NOTE)), info);
    check(`${p} @${width}: the line is smaller than the heading, readable (10 px or more, not hidden), inside the window, takes no room (absolute) and cannot catch a click`, info.rect && info.rect[0] >= 0 && info.rect[2] <= info.w && info.rect[3] <= info.h && info.pos === 'absolute' && info.pe === 'none' && info.fs >= 10 && info.vis === 'visible' && info.fs < 17 && info.bodyHas, info);
    check(`${p} @${width}: the line does not touch any button, status chip or other text of the header and the top bar (statements row included)`, Array.isArray(info.collide) && info.collide.length === 0, info.collide);
    const withC = await geo(b);
    await b.shot(`evidence/credit-${p}-${width}.png`);   // with the line shown
    await b.ev(`document.querySelectorAll('.j3-byline').forEach(e => e.remove())`); await b.sleep(400);
    const withoutC = await geo(b);
    check(`${p} @${width}: the header, the top bar, the stage, the page size and the camera are identical with the line and without it`, JSON.stringify(withC) === JSON.stringify(withoutC), { withC, withoutC });
    if (baseline) {
      const bb = await open(baseline, p);
      try { const g0 = await geo(bb); check(`${p} @${width}: header, top bar, stage position and size, page size and opening camera equal the build without the line (${baseline})`, JSON.stringify(withC) === JSON.stringify(g0), { withC, g0 }); } finally { await bb.close(); }
    }
  } finally { await b.close(); }
}
const pass = res.filter(Boolean).length; console.log(`${pass}/${res.length} passed`); process.exit(pass === res.length ? 0 : 1);
