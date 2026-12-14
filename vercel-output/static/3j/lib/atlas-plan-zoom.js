// Vector floor plan with real zoom: wheel, pinch, + / - / fit buttons, drag to pan, smooth animation, and "focus these outlines".
// The plan is drawn as live SVG (not a bitmap), so lines and labels stay sharp at every zoom level.
//
// Public API (no page globals; the host page gives it a floor loader and a pick callback):
//   mountPlanZoom({ host, loadFloor, pick, floorLabel })   build the layer inside `host` (hidden until setActive(true))
//   focusRequirement({ floor, ids, source })               zoom to + highlight these outline ids on that floor (also fires the event below)
//   fit()  zoomBy(factor)  showFloor(level)  setActive(on)  planState()  unmountPlanZoom()
// Every focus (click in the plan, Search, Total) fires a document event:
//   'atlas:requirement-focus'  detail { floor, ids, source }   source = 'plan' | 'search' | 'total'
// A cleared selection (empty click on the plan, the Clear button, a floor-only pick) fires:
//   'atlas:requirement-clear'  detail { floor, source }        the plan also listens for it, so any listener can clear the highlight
//
// loadFloor(level, signal) resolves { doc | svgText, registration:{dxMm,dyMm}, crop:{x,y,w,h}, plate:[rings], outlines:[{id,name,rings,rule}], label }
//   doc/svgText = the drawing as SVG; crop = the floor's window in the drawing's own millimetres;
//   plate = the floor's outer rings in registered mm (drawing mm minus registration); outlines = rings in registered mm.

const NS = 'http://www.w3.org/2000/svg';
export const FOCUS_EVENT = 'atlas:requirement-focus';
export const CLEAR_EVENT = 'atlas:requirement-clear';
const SOURCES = ['plan', 'search', 'total'];
const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const finite = (...n) => n.every(Number.isFinite);
const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let S = null;                    // the mounted instance (one per page)

// ---------------------------------------------------------------- small DOM helpers
const h = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const s = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const k in attrs || {}) n.setAttribute(k, attrs[k]); return n; };
const ringsPath = (rings, dx, dy) => rings.map(r => 'M' + r.map(p => (p[0] + dx).toFixed(1) + ' ' + (p[1] + dy).toFixed(1)).join('L') + 'Z').join('');
const ringArea = r => Math.abs(r.reduce((t, a, i) => { const b = r[(i + 1) % r.length]; return t + a[0] * b[1] - b[0] * a[1]; }, 0) / 2);
function boundsOf(rings) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of rings) for (const p of r) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  return finite(x0, y0, x1, y1) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
const unionBounds = list => {
  const a = list.filter(Boolean); if (!a.length) return null;
  const x0 = Math.min(...a.map(b => b.x)), y0 = Math.min(...a.map(b => b.y)), x1 = Math.max(...a.map(b => b.x + b.w)), y1 = Math.max(...a.map(b => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

// ---------------------------------------------------------------- drawing -> safe, scoped SVG
const DROP_TAGS = new Set(['script', 'foreignobject', 'iframe', 'object', 'embed', 'audio', 'video', 'animate', 'animatemotion', 'animatetransform', 'set', 'image', 'title', 'desc', 'metadata']);
const PRES = new Set(['fill', 'stroke', 'stroke-width', 'stroke-linejoin', 'stroke-linecap', 'stroke-dasharray', 'stroke-opacity', 'fill-opacity', 'opacity', 'font-size', 'font-weight', 'font-family', 'font-style', 'paint-order', 'text-anchor', 'display', 'visibility', 'fill-rule', 'stroke-miterlimit', 'vector-effect', 'dominant-baseline']);
function applyStyle(el, text) {
  for (const d of String(text).split(';')) {
    const i = d.indexOf(':'); if (i < 1) continue;
    const p = d.slice(0, i).trim().toLowerCase(), v = d.slice(i + 1).trim().replace(/\s*!important$/i, ''); if (!p || !v) continue;
    if (PRES.has(p)) el.setAttribute(p, v); else { try { el.style.setProperty(p, v); } catch { /* property not supported */ } }
  }
}
const REMOTE_URL = /url\(\s*(?!['"]?#)/i;
// Returns { root, css, styles } : the cleaned root element, the drawing's own CSS text, and its inline styles by index.
function sanitize(root, hideText) {
  const styles = []; let css = '';
  const walk = el => {
    for (const c of [...el.children]) {
      const name = c.localName.toLowerCase();
      if (name === 'style') { css += c.textContent + '\n'; c.remove(); continue; }
      if (DROP_TAGS.has(name)) { c.remove(); continue; }
      if (name === 'a') { while (c.firstChild) c.before(c.firstChild); c.remove(); continue; }
      for (const a of [...c.attributes]) {
        const n = a.name.toLowerCase(), v = a.value;
        if (n.startsWith('on')) { c.removeAttribute(a.name); continue; }
        if ((n === 'href' || n === 'xlink:href') && !/^#[\w.:-]+$/.test(v)) { c.removeAttribute(a.name); continue; }
        if (n === 'style') {
          c.removeAttribute(a.name);
          if (!REMOTE_URL.test(v) && !/@import|expression\(/i.test(v)) { c.setAttribute('data-sty', String(styles.length)); styles.push(v); }
          continue;
        }
        if (REMOTE_URL.test(v)) c.removeAttribute(a.name);
      }
      if (name === 'text' && hideText && hideText.test(c.textContent)) c.setAttribute('display', 'none');
      walk(c);
    }
  };
  walk(root);
  for (const a of [...root.attributes]) if (/^on/i.test(a.name)) root.removeAttribute(a.name);
  return { root, css: REMOTE_URL.test(css) || /@import/i.test(css) ? '' : css, styles };
}
// The drawing's own CSS, limited to the plan element: ".atlasPlanSvg <selector>{...}"
function scopeCss(css) {
  if (!css.trim() || typeof CSSStyleSheet !== 'function') return '';
  try {
    const t = new CSSStyleSheet(); t.replaceSync(css); let out = '';
    for (const r of t.cssRules) if (r.type === 1) out += r.selectorText.split(',').map(x => '.atlasPlanSvg ' + x.trim()).join(',') + '{' + r.style.cssText + '}\n';
    return out;
  } catch { return ''; }
}

// ---------------------------------------------------------------- mount
export function mountPlanZoom({ host, loadFloor, pick, floorLabel, hideText, cssHref, reduceMotion } = {}) {
  if (S) unmountPlanZoom();
  if (!host || typeof loadFloor !== 'function') throw Error('Plan zoom needs a host element and a floor loader');
  if (cssHref && !document.querySelector('link[data-atlas-plan-css]')) {
    const l = h('link'); l.rel = 'stylesheet'; l.href = cssHref; l.setAttribute('data-atlas-plan-css', ''); document.head.append(l);
  }
  const layer = h('div', 'atlasPlan'); layer.id = 'atlasPlan'; layer.hidden = true;
  const view = h('div', 'atlasPlanView'); view.tabIndex = 0; view.setAttribute('role', 'application');
  view.setAttribute('aria-label', 'Floor plan. Drag to move, scroll or pinch to zoom. Plus and minus keys zoom, 0 fits the floor, arrow keys move.');
  const tools = h('div', 'atlasPlanTools'); tools.setAttribute('role', 'group'); tools.setAttribute('aria-label', 'Plan zoom');
  const mk = (txt, label, cls) => { const b = h('button', 'btn ' + (cls || ''), txt); b.type = 'button'; b.setAttribute('aria-label', label); b.title = label; tools.append(b); return b; };
  const bIn = mk('+', 'Zoom in', 'atlasPlanZ'), bOut = mk('−', 'Zoom out', 'atlasPlanZ'), bFit = mk('Fit floor', 'Fit the whole floor in view');
  const scale = h('div', 'atlasPlanScale'); scale.setAttribute('aria-hidden', 'true');
  const sSvg = s('svg', { class: 'atlasPlanScaleBar', width: '40', height: '9', viewBox: '0 0 40 9' }), sBar = s('path', { d: 'M1 1V8H39V1' }); sSvg.append(sBar);
  const sTxt = h('b'); scale.append(sSvg, sTxt);
  const tag = h('div', 'atlasPlanTag'); tag.setAttribute('role', 'status'); tag.setAttribute('aria-live', 'polite');
  const msg = h('div', 'atlasPlanMsg'); msg.setAttribute('role', 'status'); msg.hidden = true;
  layer.append(view, tools, scale, tag, msg);
  host.querySelector('#c') ? host.querySelector('#c').after(layer) : host.append(layer);

  const plan = { sheet: null };
  try { plan.sheet = new CSSStyleSheet(); plan.hint = new CSSStyleSheet(); document.adoptedStyleSheets = [...document.adoptedStyleSheets, plan.sheet, plan.hint]; } catch { plan.sheet = null; plan.hint = null; }

  S = {
    slow: false, slowN: 0, lastT: 0, moving: false, cv: null,
    host, layer, view, tools, bIn, bOut, bFit, scale, sSvg, sBar, sTxt, tag, msg, pick, floorLabel, hideText: hideText === undefined ? /\b3[A-L]\b|\boption\s*3\b/i : hideText,
    loadFloor, plan, active: false, level: null, data: null, svg: null, gOut: null, gLabels: null, outlines: new Map(), byId: new Map(),
    cur: { cx: 0, cy: 0, k: 1 }, tgt: { cx: 0, cy: 0, k: 1 }, tween: null, raf: 0, dirty: false, cw: 0, ch: 0, kFit: 1, kMin: .1, kMax: 1,
    focus: { floor: null, ids: [] }, want: null, ticket: 0, abort: null, ptrs: new Map(), drag: null, suppress: false, ro: null, reduce: reduceMotion, listeners: [],
  };
  const on = (t, e, f, o) => { t.addEventListener(e, f, o); S.listeners.push(() => t.removeEventListener(e, f, o)); };
  S.on = on;

  on(bIn, 'click', () => zoomBy(1.6)); on(bOut, 'click', () => zoomBy(1 / 1.6)); on(bFit, 'click', () => fit());
  on(view, 'wheel', onWheel, { passive: false });
  on(view, 'pointerdown', onDown); on(view, 'pointermove', onMove); on(view, 'pointerup', onUp); on(view, 'pointercancel', onUp);
  on(view, 'keydown', onKey);
  on(view, 'click', onClick);
  S.ro = new ResizeObserver(() => resized()); S.ro.observe(view);
  let freeT = 0; // checked twice: a sliding sheet or drawer reports its final place a moment after it starts to move
  const later = () => { clearTimeout(freeT); freeT = setTimeout(() => { refreshFree(); freeT = setTimeout(refreshFree, 420); }, 90); };
  S.ro2 = new ResizeObserver(later);
  for (const e of [host.querySelector('.views'), host.querySelector('.hud'), document.getElementById('fpanel')]) if (e) S.ro2.observe(e);
  on(document, 'atlas:stage-visible', later); on(window, 'resize', later);
  S.freeT = () => clearTimeout(freeT);
  on(document, CLEAR_EVENT, () => { if (!S.firing) clearHighlight(); });
  on(document, FOCUS_EVENT, e => {
    if (S.firing) return;
    const d = e.detail || {};
    if (Number.isInteger(d.floor)) void focusRequirement({ floor: d.floor, ids: d.ids, source: d.source, mode: d.mode, silent: true }).catch(() => { });
  });
  return api();
}

export function unmountPlanZoom() {
  if (!S) return;
  cancelAnimationFrame(S.raf); clearTimeout(S.settle); clearTimeout(S.pulseT); S.abort?.abort(); S.ro?.disconnect(); S.ro2?.disconnect(); S.freeT?.(); S.listeners.forEach(f => f());
  if (S.plan.sheet) document.adoptedStyleSheets = document.adoptedStyleSheets.filter(x => x !== S.plan.sheet && x !== S.plan.hint);
  S.host.classList.remove('atlasPlanOn'); S.layer.remove(); S = null;
}

const api = () => ({ focusRequirement, clearRequirement, setSlowMode, fit, zoomBy, showFloor, setActive, planState, unmountPlanZoom, FOCUS_EVENT, CLEAR_EVENT });

// ---------------------------------------------------------------- view math (view = centre in drawing mm + px per mm)
const reduced = () => S.reduce !== undefined ? !!S.reduce : (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
function resized() {
  if (!S) return;
  const r = S.view.getBoundingClientRect(), w = Math.round(r.width), hh = Math.round(r.height);
  if (!w || !hh || (w === S.cw && hh === S.ch)) return;
  const first = !S.cw, animating = !!S.tween, ratio = S.data && S.cw && S.kFit ? (animating ? S.tgt.k : S.cur.k) / S.kFit : null;   // an animation under way counts by its target
  S.cw = w; S.ch = hh; layoutHints();
  if (S.data) {
    limits();
    if (first || S.needFit) { S.needFit = false; set(fitView(), true); }
    else if (animating && S.focus.ids.length && Math.abs(ratio - 1) < .02) fitFocus(true);   // an animation to a highlight (the floor fit) was under way: aim again at the new size
    else if (ratio != null) { if (Math.abs(ratio - 1) < .02) set(fitView(), true); else set({ cx: S.cur.cx, cy: S.cur.cy, k: ratio * S.kFit }, true); }   // a resized stage keeps its fit, or its zoom relative to the fit
    else paint();
  }
}
// The part of the plan view that nothing covers: the page's own button rows at the top, a floor-info sheet or overlay, the status cards at
// the bottom, and a margin. Same rule as the page's B3D.visibleStage() (used when the page has it, so the 3D camera and the plan agree); a plan
// fit never puts the floor under them. If that leaves too little, the bottom cards are ignored (never less than a strip).
function freeArea() {
  const vr = S.view.getBoundingClientRect(), M = 12;
  let v = null; try { v = typeof globalThis.B3D?.visibleStage === 'function' ? globalThis.B3D.visibleStage() : null; } catch { v = null; }
  if (v && [v.x, v.y, v.w, v.h].every(Number.isFinite) && v.w > 20 && v.h > 20) {
    const st = (document.getElementById('stage') || S.host).getBoundingClientRect();
    return { x0: st.left + v.x, y0: st.top + v.y, x1: st.left + v.x + v.w, y1: st.top + v.y + v.h, vr };
  }
  const box = e => { if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 ? r : null; };
  let x0 = vr.left, x1 = vr.right, y0 = vr.top, y1 = vr.bottom;
  const views = box(S.host.querySelector('.views')); if (views) y0 = Math.max(y0, views.bottom + 6);
  const fp = document.getElementById('fpanel'), fr = box(fp);
  if (fr && getComputedStyle(fp).position === 'fixed') {
    if (fr.width >= innerWidth * .9) y1 = Math.min(y1, fr.top);                  // phone bottom sheet
    else if (fr.left > vr.left + vr.width * .3) x1 = Math.min(x1, fr.left);       // floor info over the right of the stage
    else if (fr.right < vr.right - vr.width * .3) x0 = Math.max(x0, fr.right);    // over the left
  }
  let bottom = y1;
  for (const c of S.host.querySelectorAll('.hud > *')) { const r = box(c); if (r && r.top > vr.top + vr.height * .4) bottom = Math.min(bottom, r.top); }
  const withCards = { x0: x0 + M, y0: y0 + M, x1: x1 - M, y1: bottom - M };
  const r = withCards.y1 - withCards.y0 >= 90 && withCards.x1 - withCards.x0 >= 120 ? withCards : { x0: x0 + M, y0: y0 + M, x1: x1 - M, y1: y1 - M };
  return { ...r, vr };
}
// room kept free around the fit: what covers the view (above), and my zoom buttons (a column on the right)
function insets() {
  const a = freeArea(), vr = a.vr, narrow = S.cw <= 700;
  const l = clamp(a.x0 - vr.left, 12, S.cw * .75), t = clamp(a.y0 - vr.top, 12, S.ch * .85), b = clamp(vr.bottom - a.y1, 12, S.ch * .85);
  const r = Math.max(narrow ? 58 : 74, clamp(vr.right - a.x1, 0, S.cw * .75));
  return { l, r, t, b };
}
// The covered part of the view can change without the view itself changing size (floor info opens, status cards grow, a drawer is docked):
// a view that was at the floor fit follows it, a view the user zoomed keeps its zoom relative to the fit.
function refreshFree() {
  if (!S || !S.data || !S.cw) return;
  const I = insets(), key = [I.l, I.t, I.r, I.b].map(Math.round).join();
  if (key === S.insetKey) return;
  const animating = !!S.tween, ratio = S.kFit ? (animating ? S.tgt.k : S.cur.k) / S.kFit : null;   // an animation under way counts by its target
  limits(); layoutHints();
  if (ratio != null && Math.abs(ratio - 1) < .02) { if (S.focus.floor === S.level && S.focus.ids.length) fitFocus(true); else set(fitView()); }
  else if (ratio != null && !animating) set({ cx: S.cur.cx, cy: S.cur.cy, k: ratio * S.kFit }, true);   // a zoom the user chose keeps its ratio to the fit; one on its way is left alone
}
// Lets the stylesheet place the tag and scale bar just above the page's status cards, and drop them on a short phone stage
function layoutHints() {
  const narrow = S.cw <= 700, short = narrow && S.ch < 420;
  S.layer.classList.toggle('atlasPlanShort', short);
  const hud = S.host.querySelector('.hud'); let up = 12;
  if (hud) { const q = hud.getBoundingClientRect(), vr = S.view.getBoundingClientRect(); if (q.height) up = clamp(vr.bottom - q.top + 8, 12, 220); }
  S.hudCss = '.atlasPlan{--plan-hud:' + Math.round(up) + 'px}';
  applyHint();
}
// The page-level rules this layer sets from script (card spacing, and the transform while a slow device moves the drawing) live in a
// constructed stylesheet: nothing is written into a style attribute.
function applyHint() {
  const css = (S.hudCss || '') + (S.moveCss || '');
  if (S.plan.hint && S.hintCss !== css) { S.hintCss = css; try { S.plan.hint.replaceSync(css); } catch { /* the stylesheet falls back to its defaults */ } }
}
function fitView(b = S.data.crop, pad = .05, minW = 0, maxK = Infinity) {
  const I = insets(), aw = Math.max(S.cw - I.l - I.r, 60), ah = Math.max(S.ch - I.t - I.b, 60);
  const w = Math.max(b.w, minW), hh = Math.max(b.h, minW * (b.h / Math.max(b.w, 1)));
  const k = Math.min(aw / (w * (1 + 2 * pad)), ah / (hh * (1 + 2 * pad)), maxK);
  return { cx: b.x + b.w / 2 - (I.l + aw / 2 - S.cw / 2) / k, cy: b.y + b.h / 2 - (I.t + ah / 2 - S.ch / 2) / k, k };
}
function limits() {
  if (!S.data || !S.cw) return;
  S.kFit = fitView().k; S.kMin = S.kFit * .55; S.kMax = Math.min(2, Math.max(S.kFit * 60, .4));
  const I = insets(); S.insetKey = [I.l, I.t, I.r, I.b].map(Math.round).join();
}
// The centre may leave the plate by 60% of its size, and at least by one view width / height: a fit into a small uncovered strip (phone with
// the drawer open) needs the centre far outside the plate, and must not be cut short.
const clampView = v => {
  const k = clamp(v.k, S.kMin, S.kMax), c = S.data.crop, ox = Math.max(c.w * .6, S.cw / k), oy = Math.max(c.h * .6, S.ch / k);
  return { cx: clamp(v.cx, c.x - ox, c.x + c.w + ox), cy: clamp(v.cy, c.y - oy, c.y + c.h + oy), k };
};
function set(v, instant, ms) {
  if (!S || !S.data || !S.cw) return;
  S.tgt = clampView(v);
  if (instant || reduced()) { S.cur = { ...S.tgt }; S.tween = null; paintNow(true); return; }
  const d = Math.hypot((S.tgt.cx - S.cur.cx) * S.cur.k, (S.tgt.cy - S.cur.cy) * S.cur.k), z = Math.abs(Math.log(S.tgt.k / S.cur.k));
  const dur = ms != null ? ms : clamp(220 + d * .12 + z * 190, 240, 720);
  S.tween = { t0: performance.now(), dur, from: { ...S.cur }, to: { ...S.tgt } };
  kick();
}
const kick = () => { if (!S.raf) S.raf = requestAnimationFrame(frame); };
function frame(t) {
  if (!S) return; S.raf = 0;
  const tw = S.tween;
  if (tw) {
    // a device that cannot draw the plan fast enough (long gaps between frames) switches to the transform mode for good
    if (S.lastT && !S.slow) { if (t - S.lastT > 75) { if (++S.slowN >= 2) setSlowMode(true); } else S.slowN = 0; }
    S.lastT = t;
    const p = clamp((t - tw.t0) / tw.dur, 0, 1), e = ease(p), a = tw.from, b = tw.to;
    // log-scale zoom with a centre path that keeps the point being zoomed on still: width-parameterised interpolation
    const k = Math.exp(Math.log(a.k) + (Math.log(b.k) - Math.log(a.k)) * e);
    const w0 = 1 / a.k, w1 = 1 / b.k, w = 1 / k, f = Math.abs(w1 - w0) < 1e-12 ? e : (w - w0) / (w1 - w0);
    S.cur = { cx: a.cx + (b.cx - a.cx) * f, cy: a.cy + (b.cy - a.cy) * f, k };
    const done = p >= 1;
    if (done) { S.cur = { ...b }; S.tween = null; S.lastT = 0; }
    paintNow(done);
    if (S.tween) kick();
  } else if (S.dirty) paintNow();
}
function paint() { S.dirty = true; kick(); }
export function setSlowMode(on) { if (S) { S.slow = !!on; S.layer.classList.toggle('atlasPlanSlow', S.slow); if (!S.slow && S.svg) paintNow(true); } }
function scaleBar(k) {
  const nice = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000]; let mm = nice[0];
  for (const n of nice) if (n * k <= 150) mm = n;
  const bw = Math.max(8, Math.round(mm * k)); S.sSvg.setAttribute('width', String(bw)); S.sSvg.setAttribute('viewBox', '0 0 ' + bw + ' 9'); S.sBar.setAttribute('d', 'M1 1V8H' + (bw - 1) + 'V1'); S.sTxt.textContent = mm >= 1000 ? (mm / 1000) + ' m' : mm + ' mm';
  S.layer.dataset.zoom = (k / S.kFit).toFixed(2);
}
// commit = write the view into the viewBox (the drawing is re-drawn sharp). Slow mode only moves the drawing by a transform while the
// view is changing and commits 140 ms after the last change (or when an animation ends).
function paintNow(commit) {
  S.dirty = false; if (!S.svg || !S.cw) return;
  const { cx, cy, k } = S.cur, w = S.cw / k, hh = S.ch / k;
  if (S.slow && !commit && S.cv) {
    const s = k / S.cv.k;
    S.moveCss = '.atlasPlanSvg{transform:translate(' + ((S.cv.cx - cx) * k).toFixed(1) + 'px,' + ((S.cv.cy - cy) * k).toFixed(1) + 'px) scale(' + s.toFixed(5) + ')}';
    applyHint(); S.moving = true; scaleBar(k);
    clearTimeout(S.settle); S.settle = setTimeout(() => { if (S && !S.tween) paintNow(true); }, 140);
    return;
  }
  clearTimeout(S.settle);
  if (S.moving) { S.moveCss = ''; applyHint(); S.moving = false; }
  S.cv = { ...S.cur };
  S.svg.setAttribute('viewBox', [(cx - w / 2).toFixed(2), (cy - hh / 2).toFixed(2), w.toFixed(2), hh.toFixed(2)].join(' '));
  // screen-constant labels and scale bar
  const fs = 13 / k;
  for (const t of S.gLabels.children) { t.setAttribute('font-size', fs.toFixed(2)); t.setAttribute('stroke-width', (fs * .32).toFixed(2)); }
  scaleBar(k);
}
const screenToDrawing = (px, py, v = S.cur) => ({ x: v.cx + (px - S.cw / 2) / v.k, y: v.cy + (py - S.ch / 2) / v.k });
function zoomAbout(px, py, f, instant, ms, from = S.tgt) {
  const p = screenToDrawing(px, py, from), k = clamp(from.k * f, S.kMin, S.kMax);
  set({ cx: p.x - (px - S.cw / 2) / k, cy: p.y - (py - S.ch / 2) / k, k }, instant, ms);
}

// ---------------------------------------------------------------- input
function local(e) { const r = S.view.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
function onWheel(e) {
  if (!S.data) return; e.preventDefault();
  const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY, [px, py] = local(e);
  zoomAbout(px, py, Math.exp(-dy * (e.ctrlKey ? .01 : .0016)), false, 170);
}
function onDown(e) {
  if (!S.data || (e.pointerType === 'mouse' && e.button !== 0)) return;
  S.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
  S.drag = { x0: e.clientX, y0: e.clientY, moved: S.ptrs.size > 1 };
  S.suppress = false; S.tween = null; S.cur = { ...S.cur }; S.tgt = { ...S.cur };
}
function onMove(e) {
  const p = S.ptrs.get(e.pointerId); if (!p || !S.data) return;
  if (S.ptrs.size >= 2) {
    const o = [...S.ptrs.entries()].find(([id]) => id !== e.pointerId)[1];
    const d0 = Math.hypot(p.x - o.x, p.y - o.y), n = { x: e.clientX, y: e.clientY }, d1 = Math.hypot(n.x - o.x, n.y - o.y);
    const r = S.view.getBoundingClientRect(), m0 = [(p.x + o.x) / 2 - r.left, (p.y + o.y) / 2 - r.top], m1 = [(n.x + o.x) / 2 - r.left, (n.y + o.y) / 2 - r.top];
    S.drag.moved = true; S.suppress = true;
    if (d0 > 8 && d1 > 8) {
      const g = screenToDrawing(m0[0], m0[1]), k = clamp(S.cur.k * d1 / d0, S.kMin, S.kMax);
      S.cur = clampView({ cx: g.x - (m1[0] - S.cw / 2) / k, cy: g.y - (m1[1] - S.ch / 2) / k, k }); S.tgt = { ...S.cur }; paint();
    }
    S.ptrs.set(e.pointerId, n); return;
  }
  if (!S.drag.moved && Math.hypot(e.clientX - S.drag.x0, e.clientY - S.drag.y0) < 5) return;
  if (!S.drag.moved) { S.drag.moved = true; S.suppress = true; try { S.view.setPointerCapture(e.pointerId); } catch { } S.view.classList.add('atlasPlanDrag'); }
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  S.cur = clampView({ cx: S.cur.cx - dx / S.cur.k, cy: S.cur.cy - dy / S.cur.k, k: S.cur.k }); S.tgt = { ...S.cur }; S.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); paint();
}
function onUp(e) {
  S.ptrs.delete(e.pointerId);
  if (!S.ptrs.size) { S.view.classList.remove('atlasPlanDrag'); S.drag = null; } else S.drag = { ...(S.drag || {}), moved: true };
}
function onKey(e) {
  if (!S.data || e.ctrlKey || e.metaKey || e.altKey) return;
  const step = .12 * S.cw / S.cur.k;
  if (e.key === '+' || e.key === '=') zoomBy(1.4);
  else if (e.key === '-' || e.key === '_') zoomBy(1 / 1.4);
  else if (e.key === '0') fit();
  else if (e.key.startsWith('Arrow')) set({ ...S.tgt, cx: S.tgt.cx + (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0), cy: S.tgt.cy + (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0) }, false, 160);
  else return;
  e.preventDefault(); e.stopPropagation();
}
function onClick(e) {
  if (S.suppress) { S.suppress = false; return; }
  const o = e.target.closest?.('.atlasOutline');
  if (o) { S.pick?.(S.level, o.dataset.id, 'plan'); return; }
  if (S.focus.ids.length) S.pick?.(S.level, null, 'plan');      // a click on empty plan clears the selection
}

// ---------------------------------------------------------------- floor build
function note(text) { S.msg.textContent = text || ''; S.msg.hidden = !text; }
function buildFloor(level, data) {
  const root = data.doc ? data.doc.documentElement : new DOMParser().parseFromString(data.svgText, 'image/svg+xml').documentElement;
  if (!root || root.localName !== 'svg' || root.namespaceURI !== NS) throw Error('Invalid plan');
  const { css, styles } = sanitize(root, S.hideText);
  const svg = document.importNode(root, true);
  for (const a of ['width', 'height', 'role', 'class', 'id']) svg.removeAttribute(a);
  svg.setAttribute('class', 'atlasPlanSvg'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('focusable', 'false'); svg.setAttribute('aria-hidden', 'true');
  for (const n of svg.querySelectorAll('[data-sty]')) { applyStyle(n, styles[+n.getAttribute('data-sty')] || ''); n.removeAttribute('data-sty'); }
  // the drawing's thin lines keep a constant screen width at every zoom
  if (S.plan.sheet) { try { S.plan.sheet.replaceSync(scopeCss(css)); } catch { } }
  for (const p of svg.querySelectorAll('path')) if (!p.hasAttribute('vector-effect')) p.setAttribute('vector-effect', 'non-scaling-stroke');
  const reg = data.registration || { dxMm: 0, dyMm: 0 }, dx = +reg.dxMm || 0, dy = +reg.dyMm || 0;
  // content group: everything in the drawing, clipped to the floor plate (same as the floor slab), on a paper-coloured plate
  const content = s('g', { class: 'atlasPlanContent' }); while (svg.firstChild) content.append(svg.firstChild);
  const plateD = ringsPath(data.plate || [], dx, dy), cid = 'atlasPlanClip';
  if (plateD) {
    const defs = s('defs'), cp = s('clipPath', { id: cid }); for (const r of data.plate) cp.append(s('path', { d: ringsPath([r], dx, dy) })); defs.append(cp); svg.append(defs);
    svg.append(s('path', { class: 'atlasPlanPaper', d: plateD, 'fill-rule': 'nonzero' }));
    content.setAttribute('clip-path', 'url(#' + cid + ')');
  }
  svg.append(content);
  // outlines (largest first so the small ones are on top and clickable)
  const gOut = s('g', { class: 'atlasPlanOutlines' }), outlines = new Map();
  const list = (data.outlines || []).filter(o => o && o.id && Array.isArray(o.rings) && o.rings.length).map(o => ({ ...o, area: Math.max(...o.rings.map(ringArea)) })).sort((a, b) => b.area - a.area);
  for (const o of list) {
    const p = s('path', { class: 'atlasOutline', d: ringsPath(o.rings, dx, dy), 'fill-rule': o.rule === 'evenodd' ? 'evenodd' : 'nonzero', 'vector-effect': 'non-scaling-stroke' });
    p.dataset.id = o.id; if (o.name) { const t = s('title'); t.textContent = o.name; p.append(t); }
    gOut.append(p);
    outlines.set(o.id, { el: p, name: o.name || '', bounds: boundsOf(o.rings.map(r => r.map(q => [q[0] + dx, q[1] + dy]))) });
  }
  const gLabels = s('g', { class: 'atlasPlanLabels', 'pointer-events': 'none' });
  svg.append(gOut, gLabels);
  S.view.replaceChildren(svg);
  S.svg = svg; S.gOut = gOut; S.gLabels = gLabels; S.outlines = outlines;
  const c = data.crop && finite(data.crop.x, data.crop.y, data.crop.w, data.crop.h) ? data.crop : boundsOf((data.plate || []).map(r => r.map(q => [q[0] + dx, q[1] + dy])));
  S.data = { ...data, crop: c, dx, dy }; S.level = level;
  S.layer.dataset.floor = String(level); S.layer.dataset.outlines = String(outlines.size);
  S.hitN = 0; tagText();
  limits(); if (S.cw) set(fitView(), true); else S.needFit = true;
}
// "Level 3 · 46 units highlighted": says how many outlines are lit (one outline is named on the drawing itself)
function tagText() {
  if (!S.tag) return;
  const base = S.floorLabel ? S.floorLabel(S.level) : 'Level ' + S.level;
  const want = S.focus.floor === S.level ? S.focus.want : 0, miss = S.focus.floor === S.level ? S.focus.miss : '';
  S.tag.textContent = !S.outlines.size ? base + ' · no drawing outlines on this floor'
    : S.hitN && want > S.hitN ? base + ' · ' + S.hitN + ' of ' + want + ' units outlined'      // fewer outlines than places: said in the status line, never as a box over the drawing
    : S.hitN > 1 ? base + ' · ' + S.hitN + ' units highlighted' : !S.hitN && miss ? base + ' · ' + miss : base;
}
function applyFocus() {
  const ids = S.focus.floor === S.level ? S.focus.ids : [];
  let hit = [];
  for (const [id, o] of S.outlines) { const on = ids.includes(id); o.el.classList.toggle('on', on); if (on) hit.push(o); }
  S.svg.classList.toggle('hasFocus', hit.length > 0);
  S.svg.classList.add('isOverview');
  S.gLabels.replaceChildren();
  S.hitN = hit.length; tagText();
  for (const o of hit.length > 6 ? [] : hit) {      // a name on the drawing only while few outlines are lit; many are read from the highlight
    if (!o.name || !o.bounds) continue;
    const t = s('text', { class: 'atlasPlanLabel', x: (o.bounds.x + o.bounds.w / 2).toFixed(1), y: (o.bounds.y + o.bounds.h / 2).toFixed(1), 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    t.textContent = o.name.length > 48 ? o.name.slice(0, 47) + '…' : o.name; S.gLabels.append(t);
  }
  paint();
  return hit;
}

// ---------------------------------------------------------------- public actions
export async function showFloor(level) {
  if (!S) return false;
  if (S.level === level && S.data) return true;
  if (S.loading && S.loading.level === level) return S.loading.promise;     // the same floor is already on its way
  const ticket = ++S.ticket; S.abort?.abort(); S.abort = new AbortController();
  note('Loading plan…');
  const promise = (async () => {
    try {
      const data = await S.loadFloor(level, S.abort.signal);
      if (!S || ticket !== S.ticket) return false;
      buildFloor(level, data); note(''); applyFocus(); return true;
    } catch (e) {
      if (!S || ticket !== S.ticket) return false;
      S.data = null; S.level = null; S.svg = null; S.view.replaceChildren();
      note('The plan for this floor is not available.'); return false;
    } finally { if (S && S.loading && S.loading.ticket === ticket) S.loading = null; }
  })();
  S.loading = { level, ticket, promise };
  return promise;
}
export function setActive(on) {
  if (!S) return; on = !!on;
  S.active = on; S.layer.hidden = !on; S.host.classList.toggle('atlasPlanOn', on);
  if (on) { resized(); if (S.cw) paint(); }
}
// the page's overlays (view buttons, status cards) can change height without the stage resizing: every fit reads them again
export function fit() { if (S && S.data) { limits(); set(fitView()); } }
export function zoomBy(f) { if (S && S.data && Number.isFinite(f) && f > 0) zoomAbout(S.cw / 2, S.ch / 2, f); }
// A requirement pick (Search, Total, the plan itself) frames the FLOOR, exactly like a floor click: the floor-fit scale, the whole floor in
// view, never tighter than the fit (a view deeper than that goes back to the fit). The picked outlines are only highlighted. The view
// pans only if a lit outline would be off screen. There is no close-up: the user can still zoom by hand (wheel, pinch, + / -).
function overviewView(b, animated) {
  const f = fitView(), k = f.k;
  const I = insets(), vw = (S.cw - I.l - I.r) / k, vh = (S.ch - I.t - I.b) / k;
  const ax = f.cx + (I.l - I.r) / 2 / k, ay = f.cy + (I.t - I.b) / 2 / k, pad = Math.min(vw, vh) * .03;   // centre of the free area, in drawing mm
  const pan = (lo, hi, c, span) => hi - lo + 2 * pad >= span ? (lo + hi) / 2 - c
    : lo - pad < c - span / 2 ? lo - pad - (c - span / 2) : hi + pad > c + span / 2 ? hi + pad - (c + span / 2) : 0;
  set({ cx: f.cx + pan(b.x, b.x + b.w, ax, vw), cy: f.cy + pan(b.y, b.y + b.h, ay, vh), k }, !animated);
}
function fitFocus(animated) {
  if (!S || !S.data) return;
  limits();
  const hit = S.focus.floor === S.level ? S.focus.ids.map(id => S.outlines.get(id)).filter(Boolean) : [];
  const b = unionBounds(hit.map(o => o.bounds));
  if (!b) { set(fitView(), !animated); return; }
  overviewView(b, animated);
}
// a short pulse on the lit outlines (Overview), skipped where motion is reduced or the device is slow
function pulse() {
  if (!S || !S.svg || reduced() || S.slow) return;
  clearTimeout(S.pulseT); S.svg.classList.remove('atlasPlanPulse');
  requestAnimationFrame(() => { if (!S || !S.svg) return; S.svg.classList.add('atlasPlanPulse'); S.pulseT = setTimeout(() => { if (S && S.svg) S.svg.classList.remove('atlasPlanPulse'); }, 1600); });
}
// the plan hears the clear event too; its own announcement must not clear it twice
function fire(type, detail) {
  if (S) S.firing = true;
  try { document.dispatchEvent(new CustomEvent(type, { detail })); } finally { if (S) S.firing = false; }
}
function clearHighlight() {
  if (!S) return; S.focus = { floor: S.level, ids: [] };
  if (S.svg) applyFocus();
}
// Clear the selection: no highlight, the view stays where it is. Tells every listener (3D block view, drawers) unless silent.
export function clearRequirement({ floor = S && S.level, source = 'plan', silent = false } = {}) {
  clearHighlight();
  if (!silent) fire(CLEAR_EVENT, { floor, source: SOURCES.includes(source) ? source : 'plan' });
}
export async function focusRequirement({ floor, ids = [], source = 'search', silent = false, instant = false, mode, expected } = {}) {
  const list = [...new Set((Array.isArray(ids) ? ids : [ids]).filter(x => typeof x === 'string' && x))];
  const src = SOURCES.includes(source) ? source : 'search';
  // an empty id list is a floor-only pick: it clears the selection (the floor itself is still shown)
  // mode: 'units' = the outlines of a row (one or many) on this floor
  const md = list.length ? (typeof mode === 'string' && mode ? mode : 'units') : undefined;
  // the event keeps its zoom field for listeners that read it: always 'overview' (a pick never zooms into the object)
  if (!silent) fire(list.length ? FOCUS_EVENT : CLEAR_EVENT, md ? { floor, ids: list, source: src, mode: md, zoom: 'overview' } : { floor, ids: list, source: src });
  if (!S) return { ok: false, reason: 'not-mounted', matched: [] };
  S.focus = { floor, ids: list, zoom: 'overview' };
  const want = Number.isInteger(expected) && expected > 0 ? expected : list.length;
  if (!S.active) return { ok: false, reason: 'plan-hidden', matched: [] };
  if (!(await showFloor(floor)) || S.focus.floor !== floor) return { ok: false, reason: S.focus.floor !== floor ? 'superseded' : 'plan-unavailable', matched: [] };
  const hit = applyFocus(), matched = list.filter(id => S.outlines.has(id));
  fitFocus(!instant);
  if (hit.length && !instant) pulse();
  S.focus.want = want;
  S.focus.miss = list.length && !hit.length ? 'no drawing outline for this item' : mode === 'units' && !list.length && want > 0 ? 'no drawing outline for these ' + want + ' units yet' : '';
  tagText();
  return { ok: true, matched, reason: hit.length || !list.length ? 'ok' : 'no-outline' };
}
export function planState() {
  if (!S) return { mounted: false };
  const fa = S.cw ? freeArea() : null;
  return { mounted: true, free: fa ? [fa.x0 - fa.vr.left, fa.y0 - fa.vr.top, fa.x1 - fa.vr.left, fa.y1 - fa.vr.top].map(Math.round) : null, slow: S.slow, active: S.active, floor: S.level, zoom: S.cw ? +(S.cur.k / S.kFit).toFixed(3) : null, view: { ...S.cur }, kFit: S.kFit, size: [S.cw, S.ch],
    focus: { floor: S.focus.floor, ids: [...S.focus.ids], zoom: 'overview' }, outlines: S.outlines.size, animating: !!S.tween, viewBox: S.svg ? S.svg.getAttribute('viewBox') : null };
}
