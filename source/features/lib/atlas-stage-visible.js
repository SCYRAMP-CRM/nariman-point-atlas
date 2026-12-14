// The part of the 3D stage that nothing covers. Cameras (the 3D block-view module's block view) frame the floor and the lit units inside it.
//   B3D.visibleStage() -> { x, y, w, h, stage: { w, h } }  px relative to the #stage element
//   document event 'atlas:stage-visible' (detail = the same object), debounced, whenever it changes
// Subtracted: the stage's own button rows (top), the phone bottom sheet of the floor info, a floor info overlay at the right, the units chip and
// the other chips at the bottom, plus a margin. If that leaves too little, the chips are ignored; the rectangle is at least 40 px high.
(function () {
  'use strict';
  const MARGIN = 12;
  const box = e => { if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 ? r : null; };
  function compute() {
    const stage = document.getElementById('stage'); if (!stage) return null;
    const s = stage.getBoundingClientRect(); if (s.width < 2 || s.height < 2) return null;
    let x0 = s.left, x1 = s.right, y0 = s.top, y1 = s.bottom;
    const views = box(stage.querySelector('.views')); if (views) y0 = Math.max(y0, views.bottom + 6);
    const fp = document.getElementById('fpanel'), fr = box(fp);
    if (fr && getComputedStyle(fp).position === 'fixed') {
      if (fr.width >= window.innerWidth * 0.9) y1 = Math.min(y1, fr.top);          // phone bottom sheet
      else if (fr.left > s.left + s.width * 0.3) x1 = Math.min(x1, fr.left);        // floor info over the right of the stage
      else if (fr.right < s.right - s.width * 0.3) x0 = Math.max(x0, fr.right);      // over the left
    }
    const pill = box(stage.querySelector('.atlasBlockChip')); if (pill && pill.top < s.top + s.height * 0.4) y0 = Math.max(y0, pill.bottom + 6);   // the phone pill at the top edge
    let bottom = y1;
    for (const c of stage.querySelectorAll('.hud > *')) { const r = box(c); if (r && r.top > s.top + s.height * 0.4) bottom = Math.min(bottom, r.top); }
    const out = { x: x0 - s.left + MARGIN, y: y0 - s.top + MARGIN, w: x1 - x0 - 2 * MARGIN, h: bottom - y0 - 2 * MARGIN };
    const fallback = { x: x0 - s.left + MARGIN, y: y0 - s.top + MARGIN, w: x1 - x0 - 2 * MARGIN, h: y1 - y0 - 2 * MARGIN };   // without the chips
    const r = out.h >= 90 && out.w >= 120 ? out : fallback;
    if (r.h < 40) r.h = 40;          // an expanded sheet leaves only a strip: still a rectangle (never the full stage)
    if (r.w < 100) { r.x = 0; r.w = s.width; }
    return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h), stage: { w: Math.round(s.width), h: Math.round(s.height) } };
  }
  let last = '', timer = 0;
  const same = (a, b) => a && b && ['x', 'y', 'w', 'h'].every(k => Math.abs(a[k] - b[k]) <= 2) && a.stage.w === b.stage.w && a.stage.h === b.stage.h;
  let lastObj = null;
  function notify() {
    const v = compute(); if (!v || same(v, lastObj)) return;
    lastObj = v;
    document.dispatchEvent(new CustomEvent('atlas:stage-visible', { detail: v }));
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(notify, 120); };
  const ready = fn => { const t = setInterval(() => { if (window.B3D && window.B3D.ready) { clearInterval(t); fn(window.B3D); } }, 100); };
  ready(B => {
    B.visibleStage = compute;
    const stage = document.getElementById('stage');
    const ro = new ResizeObserver(later);
    for (const e of [stage, document.getElementById('fpanel'), document.querySelector('.layout')]) if (e) ro.observe(e);
    new MutationObserver(later).observe(document.body, { attributes: true, attributeFilter: ['class'] });
    if (stage) new MutationObserver(later).observe(stage, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'class'] });
    window.addEventListener('resize', later);
    document.addEventListener('atlas:block-view', later); document.addEventListener('atlas:requirement-focus', later);
    later();
  });
})();
