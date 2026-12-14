// Option 3L block view. Read only: draws the clicked requirement as a highlighted 3D block in the building.
// Listens   atlas:requirement-focus   detail { floor, ids: [outline ids], source: 'plan' | 'search' | 'total', mode?: 'units' }
//                                     floor: null = a building-wide record (whole building shown, no block)
//                                     mode 'units': every outline of the row on that floor is highlighted together. The camera frames the WHOLE
//                                     FLOOR from outside, exactly as a floor click does (same ISO angle, same distance); it never zooms into the
//                                     units and never goes deeper than that. A detail.zoom value is ignored (there is no Close-up).
//           atlas:requirement-clear
//           atlas:stage-visible       detail { x, y, w, h, stage: {w, h} } the part of the 3D stage that is not covered by other UI (also B3D.visibleStage()):
//                                     the camera is fitted into it, and refitted when it changes (unless the person moved the camera)
// Announces atlas:block-view          detail { state, floor, ids, missing, columns, source, mode }
// Reads     floor outlines through loadVerifiedFloor, and the column shapes of the same plan drawing (same-origin, checked
//           against the floor's recorded digest). No other network.
import {loadVerifiedFloor} from './b3d-atlas-floor-info.js';

const STAGE_VISIBLE = 'atlas:stage-visible';
const FOCUS = 'atlas:requirement-focus', CLEAR = 'atlas:requirement-clear', FLOOR = 'atlas:floor-focus', ANNOUNCE = 'atlas:block-view';
const SOURCES = new Set(['plan', 'search', 'total']);
const MAX_IDS = 600;
const BLOCK_COLOR = '#f08c00', COLUMN_COLOR = 0x3A3631, DIM_TINT = 0xDDD6C6, DIM_OPACITY = 0.18;
const FLY_MS = 800, PULSE_MS = 1100;
const LIGHT_MIX = 0.25, LIGHT_OPACITY = 0.6;   // overview of a requirement pick: the other floors are only lightly dimmed (a floor click uses the stronger dimming)
const BASE_UP_MM = 60;       // the block starts just above the plan drawn on the slab, so nothing on the plan is covered
const MIN_HEIGHT_MM = 2400;
const UNIT_HEIGHT_MM = 1500; // hundreds of units shown together are drawn low, so a whole floor of them stays readable from above
const FEW_UNITS = 60;        // up to this many units are drawn a little taller (MIN_HEIGHT_MM), so a few rooms stand out in the floor view
const TOP_DOWN = [0, 1, 0.0001];   // the viewer's own Top direction: straight down, plan north at the top of the screen
const ISO = [1, 1, 1];             // isometric three-quarter view of one floor, from the south-east like the viewer's Iso button
const COLUMN_MIN_MM2 = 20000, COLUMN_MAX_MM2 = 6000000;   // a drawn shape this size is a column (0.14 m x 0.14 m up to 2.4 m x 2.4 m)
const DEG = Math.PI / 180;

const isLevel = n => Number.isInteger(n) && n >= -3 && n <= 59;
const asLevel = v => { const n = typeof v === 'string' && /^-?\d{1,2}$/.test(v) ? Number(v) : v; return isLevel(n) ? n : undefined; };
const isId = s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/.test(s);
const calm = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

// ---- outline rings -> solid shapes with holes (an opening in an outline stays an opening)
const area = r => r.reduce((s, a, i) => { const b = r[(i + 1) % r.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
function inRing([x, y], p) {
  let yes = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const a = p[i], b = p[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) yes = !yes;
  }
  return yes;
}
function shapesFor(T, {rings, rule}) {
  const nodes = rings.map(r => ({r, a: area(r), parent: null, shape: null}));
  const make = (Type, r) => new T[Type](r.map(([x, y]) => new T.Vector2(x, y)));
  const shapes = [];
  for (const n of nodes) {
    n.parent = nodes.filter(o => Math.abs(o.a) > Math.abs(n.a) && inRing(n.r[0], o.r)).sort((a, b) => Math.abs(a.a) - Math.abs(b.a))[0] || null;
    let outside = 0;
    for (let p = n.parent; p; p = p.parent) outside += rule === 'evenodd' ? 1 : Math.sign(p.a);
    const inside = outside + (rule === 'evenodd' ? 1 : Math.sign(n.a));
    n.enter = rule === 'evenodd' ? outside % 2 === 0 : !outside && !!inside;
    n.exit = rule === 'evenodd' ? !n.enter : !!outside && !inside;
    if (n.enter) { n.shape = make('Shape', n.r); shapes.push(n.shape); }
  }
  for (const n of nodes) if (n.exit) {
    let parent = n.parent;
    while (parent && !parent.shape) parent = parent.parent;
    if (parent) parent.shape.holes.push(make('Path', n.r));
  }
  return shapes;
}

// ---- structural columns: the closed shapes of the plan drawing's columns layer, in registered mm
const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
function pathRings(d) {
  const tok = String(d || '').match(/[MmLlHhVvZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi);
  if (!tok || String(d).replace(/[MmLlHhVvZz]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?|[\s,]+/gi, '')) return null;
  const out = [];
  let p = [0, 0], ring = null, cmd = null, i = 0;
  const shut = explicit => {
    if (!ring) return true;
    const near = Math.hypot(ring[0][0] - ring.at(-1)[0], ring[0][1] - ring.at(-1)[1]) < 3;
    if (ring.length >= 3 && (explicit || near)) { if (near && ring.length > 3) ring.pop(); out.push(ring); }
    p = ring[0]; ring = null; return true;
  };
  while (i < tok.length) {
    if (/^[a-z]$/i.test(tok[i])) cmd = tok[i++];
    if (!cmd) return null;
    const op = cmd.toUpperCase(), rel = cmd !== op;
    if (op === 'Z') { shut(true); cmd = null; continue; }
    const n = op === 'H' || op === 'V' ? 1 : 2;
    if (i + n > tok.length || tok.slice(i, i + n).some(v => /^[a-z]$/i.test(v))) return null;
    const [x, y] = tok.slice(i, i + n).map(Number); i += n;
    if (op === 'M') shut(false);
    p = op === 'H' ? [x + (rel ? p[0] : 0), p[1]] : op === 'V' ? [p[0], x + (rel ? p[1] : 0)] : [x + (rel ? p[0] : 0), y + (rel ? p[1] : 0)];
    if (op === 'M') { ring = [p]; cmd = rel ? 'l' : 'L'; } else if (!ring) return null; else ring.push(p);
  }
  shut(false);
  return out;
}
function elementRings(el) {
  const num = k => { const s = el.getAttribute(k); return s == null ? 0 : Number(s); };
  if (el.localName === 'path') return pathRings(el.getAttribute('d'));
  if (el.localName === 'polygon') {
    const a = (el.getAttribute('points') || '').match(NUM)?.map(Number);
    if (!a || a.length < 6 || a.length % 2) return null;
    const r = []; for (let i = 0; i < a.length; i += 2) r.push([a[i], a[i + 1]]);
    return [r];
  }
  if (el.localName === 'rect') { const x = num('x'), y = num('y'), w = num('width'), h = num('height'); return w > 0 && h > 0 ? [[[x, y], [x + w, y], [x + w, y + h], [x, y + h]]] : null; }
  if (el.localName === 'circle') {
    const cx = num('cx'), cy = num('cy'), r = num('r');
    return r > 0 ? [Array.from({length: 24}, (_, k) => [cx + r * Math.cos(k * Math.PI / 12), cy + r * Math.sin(k * Math.PI / 12)])] : null;
  }
  return null;
}
function matrixOf(el, root) {
  const chain = [];
  for (let n = el; n; n = n.parentNode) { chain.push(n); if (n === root) break; }
  let m = new DOMMatrix();
  for (const n of chain.reverse()) {
    const c = n.transform?.baseVal?.consolidate?.();
    if (c) m = m.multiply(new DOMMatrix([c.matrix.a, c.matrix.b, c.matrix.c, c.matrix.d, c.matrix.e, c.matrix.f]));
  }
  return m;
}
async function loadColumnRings(model, floor) {
  const f = model.floors?.[floor];
  if (!f || typeof f.file !== 'string' || !/^[\w./-]+\.svg$/.test(f.file) || f.file.includes('..')) return [];
  const res = await fetch(new URL('../' + f.file, import.meta.url), {mode: 'same-origin', redirect: 'error', cache: 'no-cache', signal: AbortSignal.timeout(15000)});
  if (!res.ok) return [];
  const bytes = await res.arrayBuffer();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x => x.toString(16).padStart(2, '0')).join('');
  if (digest !== f.sha256) return [];
  const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'image/svg+xml'), root = doc.documentElement;
  if (root.localName !== 'svg' || doc.querySelector('parsererror')) return [];
  const dx = Number(f.registration?.dxMm) || 0, dy = Number(f.registration?.dyMm) || 0;
  const out = [], seen = new Set();
  for (const g of root.querySelectorAll('g[id]')) {
    if (!/column/i.test(g.id)) continue;
    for (const el of g.querySelectorAll('path,polygon,rect,circle')) {
      let rings; try { rings = elementRings(el); } catch { rings = null; }
      if (!rings) continue;
      const m = matrixOf(el, root);
      for (const r of rings) {
        const ring = r.map(([x, y]) => { const q = m.transformPoint(new DOMPoint(x, y)); return [q.x - dx, q.y - dy]; });
        const a = Math.abs(area(ring));
        if (ring.length < 3 || !(a >= COLUMN_MIN_MM2 && a <= COLUMN_MAX_MM2) || ring.some(p => !Number.isFinite(p[0]) || !Number.isFinite(p[1]))) continue;
        const key = Math.round(ring.reduce((s, p) => s + p[0], 0) / ring.length / 50) + ':' + Math.round(ring.reduce((s, p) => s + p[1], 0) / ring.length / 50);
        if (seen.has(key)) continue;
        seen.add(key); out.push(ring);
      }
    }
  }
  return out;
}
const columnMemo = new WeakMap();
function columnsOf(model, floor) {
  let per = columnMemo.get(model);
  if (!per) columnMemo.set(model, per = new Map());
  if (!per.has(floor)) per.set(floor, loadColumnRings(model, floor).catch(() => []));
  if (per.size > 6) per.delete(per.keys().next().value);
  return per.get(floor);
}
// a column belongs to the block when any part of it lies inside the block outline (it is then drawn whole, never cut at the outline)
function touching(ring, rows) {
  const c = [ring.reduce((s, p) => s + p[0], 0) / ring.length, ring.reduce((s, p) => s + p[1], 0) / ring.length];
  return rows.some(row => row.geometry.rings.some(r => inRing(c, r) || ring.some(p => inRing(p, r))));
}

// ---- state
let B = null, T = null;
let serial = 0;               // the newest request wins
let selecting = null;         // floor this module is selecting right now (that select event is not a person's change)
let live = null;              // { floor, group, cols, items, ids, missing, source, floorOnly, columns, mode }
let floorMode = null;         // { floor } while one floor is the focus (a floor click): its ISO view is where Clear goes back to
let saved = null;             // camera before the first block of a series, so Clear can take the view back
let userMoved = false;        // the person moved the camera after we did
let flight = 0, pulse = 0;
let flying = 0;              // id of the camera flight that is under way (0: none); state().moving
let touched = false;         // the person moved the camera since our last flight: a change of the visible stage then leaves the camera alone
let framing = null;          // {floor, p, t, zoom}: the floor framing (the floor-click camera) we last flew to; a requirement click on that floor then needs no move
let refitTimer = 0, refitTries = 0;
let chip = null, capEl = null, nameEl = null;
let awaiting = 0;            // token of a floor selection that no event has announced yet (see the select handler)
const ANNOUNCE_WAIT_MS = 250;   // how long a pick may take to announce itself before it is framed like a floor click

function announce(state, from) {
  const s = from || live || {};
  const quiet = state === 'cleared';
  document.dispatchEvent(new CustomEvent(ANNOUNCE, {detail: {
    state, floor: s.floor ?? null, ids: quiet ? [] : (s.ids || []).slice(), missing: quiet ? [] : (s.missing || []).slice(), columns: quiet ? 0 : (s.columns || 0), source: s.source ?? null, mode: s.mode ?? 'block', zoom: s.zoom ?? null
  }}));
}

function parse(d) {
  if (!d || typeof d !== 'object') return null;
  const mode = d.mode === 'units' ? 'units' : 'block';
  const zoom = 'overview';   // a requirement click frames the whole floor, whatever detail.zoom says (the Close-up option is gone)
  if (d.floor === null) return {floor: null, ids: [], source: SOURCES.has(d.source) ? d.source : 'total', mode, zoom};
  const floor = asLevel(d.floor);
  if (floor === undefined) return null;
  const ids = [...new Set(Array.isArray(d.ids) ? d.ids.filter(isId) : [])].slice(0, MAX_IDS);
  return {floor, ids, source: SOURCES.has(d.source) ? d.source : 'plan', mode, zoom};
}

// ---- viewer
function whenReady() {
  return whenReady.p ||= new Promise((ok, bad) => {
    let tries = 0;
    (function look() {
      const b = globalThis.B3D;
      if (b) { b.on('ready', () => ok(b)); return; }
      if (++tries > 600) bad(Error('The 3D view did not start.'));
      else setTimeout(look, 100);
    })();
  });
}

function mount(b) {
  if (B) return;
  B = b; T = b.THREE;
  const cssHref = new URL('../assets/atlas-block-view.css', import.meta.url).href;
  if (![...document.querySelectorAll('link[rel="stylesheet"]')].some(l => l.href === cssHref)) {   // the page may already link it
    const link = document.createElement('link');
    link.rel = 'stylesheet'; link.href = cssHref;
    document.head.append(link);
  }
  const hud = document.querySelector('#stage .hud');
  if (hud) {
    chip = document.createElement('div');
    chip.className = 'chipbox atlasBlockChip'; chip.hidden = true;
    chip.setAttribute('role', 'status'); chip.setAttribute('aria-live', 'polite');
    capEl = document.createElement('small'); nameEl = document.createElement('strong');
    chip.append(capEl, nameEl); hud.prepend(chip);
  }
  B.on('visibility', frame);
  B.on('select', ({lvl}) => {
    if (selecting !== null && lvl === selecting) return;   // this module's own selection is not a person's change
    // A floor click or a requirement pick selects first and announces itself with an event a moment later (which takes over
    // the block or the floor focus): judge after that. What is still on another floor, or on All floors / Reset 3D (lvl null), goes.
    setTimeout(() => {
      if (live && B.selected !== live.floor) clear(false);
      if (floorMode && B.selected !== floorMode.floor) { floorMode = null; B.applyDisplay(); }
    }, 0);
    // A pick nobody announces: a "Show floor" row has no outlines to light, so no requirement event follows, and the page's floor-click handler
    // stays out of a requirement pick. The floor is then framed exactly as a floor click frames it.
    const token = lvl == null ? (awaiting = 0) : (awaiting = Math.random() + 1);
    if (lvl != null) setTimeout(() => {
      if (awaiting !== token || B.selected !== lvl || planShowing()) return;
      awaiting = 0;
      if (floorMode?.floor === lvl && atFraming(lvl)) return;
      void focusFloor({floor: lvl}).catch(() => {});
    }, ANNOUNCE_WAIT_MS);
  });
  B.on('reset', () => { clear(false); if (floorMode) { floorMode = null; B.applyDisplay(); } });
  B.controls.addEventListener('start', () => { flight++; flying = 0; userMoved = true; touched = true; });
  B.atlasBlockView = {
    focus: detail => show(detail),
    focusFloor: detail => focusFloor(detail),
    clear: () => clear(true),
    state: () => ({
      floor: live?.floor ?? null, drawn: live?.items.length ?? 0, ids: live?.ids.slice() ?? [], missing: live?.missing.slice() ?? [],
      columns: live?.columns ?? 0, floorOnly: !!live?.floorOnly, dimmed: !!(live || floorMode), mode: live?.mode ?? null, zoom: live?.zoom ?? null,
      floorFocus: floorMode?.floor ?? null, moving: flying !== 0, touched, heightMm: live ? Math.round(live.group.scale.z) : null, canRestoreCamera: !!saved && !userMoved
    })
  };
}

function say(cap, name) {
  if (!chip) return;
  capEl.textContent = cap; nameEl.textContent = name || ''; chip.hidden = !cap;
}
// units: a few rooms are drawn MIN_HEIGHT_MM tall so they stand out in the floor view, hundreds are drawn low (UNIT_HEIGHT_MM) so a floor of them stays readable
const blockHeightMm = (f, units, n = 0) => {
  const full = Math.max(MIN_HEIGHT_MM, (f.f2fShown || f.f2fM || 3.8) * 1000 * 0.94 - BASE_UP_MM);
  return units ? Math.min(full, n > FEW_UNITS ? UNIT_HEIGHT_MM : MIN_HEIGHT_MM) : full;
};
const columnHeightMm = f => Math.max(MIN_HEIGHT_MM, (f.f2fShown || f.f2fM || 3.8) * 1000 - f.slabMm);   // slab top to the next slab: never cut short

// position, height and dimming follow every display change (slab thickness, floor range, explode, selection)
function frame() {
  const focus = live ? live.floor : floorMode ? floorMode.floor : null;
  if (!B || focus === null) return;
  const f = B.floors.get(focus);
  if (!f) return;
  if (live) {
    live.group.position.z = f.slabMm + BASE_UP_MM;
    live.group.scale.z = blockHeightMm(f, live.mode === 'units', live.items.length);
    live.group.visible = !!f.group.visible;
    if (live.cols) { live.cols.position.z = f.slabMm; live.cols.scale.z = columnHeightMm(f); live.cols.visible = !!f.group.visible; }
  }
  const tint = new T.Color(DIM_TINT);
  const light = !!live && live.zoom === 'overview';   // a requirement pick in the overview: the rest of the building only lightly dimmed
  const mix = light ? LIGHT_MIX : 0.65, cap = light ? LIGHT_OPACITY : DIM_OPACITY;
  for (const other of B.floors.values()) {
    if (other.lvl === focus || !other.group.visible) continue;
    for (const k of ['plate', 'podium']) {
      const m = other.meshes[k]?.material;
      if (!m) continue;
      m.color.lerp(tint, mix);
      m.transparent = true; m.opacity = Math.min(m.opacity, cap); m.depthWrite = false;
    }
    for (const k of ['edges', 'podiumEdges']) if (other.meshes[k]) other.meshes[k].visible = false;   // their line material is shared by every floor: hide, never fade; the viewer shows them again on its next refresh
  }
  B.requestRender();
}

function dispose(entry) {
  if (!entry) return;
  for (const g of [entry.group, entry.cols]) {
    if (!g) continue;
    g.removeFromParent();
    g.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  }
}

function build(f, rows, columnRings) {
  const group = new T.Group();
  group.name = 'atlas-block-view'; group.userData = {pick: false};
  const cc = B.HLS.colors(T, BLOCK_COLOR), items = [], shapes = [];
  for (const row of rows) {
    const mine = shapesFor(T, row.geometry);
    if (!mine.length) continue;
    for (const s of mine) shapes.push(s);
    items.push({id: row.id, name: row.name});
  }
  if (items.length) {   // one merged volume and one set of edges for all outlines of the row: a few draw calls whether it is 1 unit or 300
    const geo = new T.ExtrudeGeometry(shapes, {depth: 1, bevelEnabled: false, steps: 1, curveSegments: 1});
    const mats = B.HLS.materials(T, cc, 'selected');
    mats.vmat.opacity = 0.62;   // bright enough to read from the floor's ISO view
    const vol = new T.Mesh(geo, mats.vmat);
    vol.userData = {pick: false, lvl: f.lvl}; vol.renderOrder = 8;
    const edges = new T.LineSegments(new T.EdgesGeometry(geo, B.HLS.EDGE_ANGLE), mats.emat);
    edges.userData = {pick: false, lvl: f.lvl}; edges.renderOrder = 9;
    group.add(vol, edges);
    for (const it of items) { it.vol = vol; it.base = mats.vmat.opacity; }
  }
  let cols = null;
  const mine = items.length ? columnRings.filter(r => touching(r, rows)) : [];
  if (mine.length) {
    cols = new T.Group();
    cols.name = 'atlas-block-columns'; cols.userData = {pick: false};
    const mat = new T.MeshBasicMaterial({color: COLUMN_COLOR});
    for (const ring of mine) {
      const shape = new T.Shape(ring.map(([x, y]) => new T.Vector2(x, y)));
      const m = new T.Mesh(new T.ExtrudeGeometry([shape], {depth: 1, bevelEnabled: false, steps: 1, curveSegments: 1}), mat);
      m.userData = {pick: false, lvl: f.lvl}; m.renderOrder = 7;
      cols.add(m);
    }
  }
  return {group, cols, items, columns: mine.length};
}

// ---- camera
function boxOf(object) {
  const box = new T.Box3();
  B.root.updateMatrixWorld(true);
  box.expandByObject(object);
  return box;
}
function floorBox(f) {
  const box = new T.Box3();
  B.root.updateMatrixWorld(true);
  for (const k of ['plate', 'podium']) { const m = f.meshes[k]; if (m && m.visible && m.geometry?.attributes.position) box.expandByObject(m); }
  if (box.isEmpty()) box.expandByObject(f.group);
  return box;
}
// where the camera should go so `box` fills the view: same side the person is looking from, a comfortable oblique angle
// view: 'keep' = the side the person is looking from, 'top' = straight down (units), 'iso' = isometric three-quarter (one floor)
// the width of the stage that a panel lying over it (a requirements drawer, the floor info shown over the stage) hides, left and right
function covered() {
  const out = {l: 0, r: 0}, st = document.getElementById('stage'), s = st?.getBoundingClientRect();
  if (!s || !s.width) return out;
  for (const el of document.body.querySelectorAll('body > *, body > * > *, body > * > * > *')) {
    if (el === st || st.contains(el) || el.contains(st)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || !/^(fixed|absolute)$/.test(cs.position)) continue;
    const r = el.getBoundingClientRect();
    if (Math.min(r.right, s.right) - Math.max(r.left, s.left) < 40 || Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) < s.height * 0.4) continue;
    if (r.left <= s.left + 24) out.l = Math.max(out.l, Math.min(s.width * 0.6, r.right - s.left));
    else if (r.right >= s.right - 24) out.r = Math.max(out.r, Math.min(s.width * 0.6, s.right - r.left));
  }
  return out;
}
// the vertices of a floor's visible slab, in world space (a straight fit to the real outline is tighter than a fit to its bounding box)
function platePoints(f) {
  const out = [], v = new T.Vector3();
  B.root.updateMatrixWorld(true);
  for (const k of ['plate', 'podium']) {
    const m = f.meshes[k], pos = m && m.visible && m.geometry?.attributes.position;
    if (!pos) continue;
    m.updateWorldMatrix(true, false);
    const step = Math.max(1, Math.ceil(pos.count / 12000));
    for (let i = 0; i < pos.count; i += step) { v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld); out.push(v.x, v.y, v.z); }
  }
  return out.length ? Float32Array.from(out) : null;
}
const cornersOf = box => { const o = []; for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) o.push(x, y, z); return Float32Array.from(o); };
// smallest distance at which every point P (xyz triples) fits the free area `band` (NDC limits), then the target moved so the shape
// sits in the middle of that area (a few passes: moving the target changes the perspective a little)
function fitPoints(P, c, dir, up, camera, w, h, band) {
  const tanY = Math.tan((camera.fov || 38) * DEG / 2), tanX = tanY * (w / h);
  const fwd = dir.clone().negate(), right = new T.Vector3().crossVectors(fwd, up).normalize(), cup = new T.Vector3().crossVectors(right, fwd).normalize();
  const ext = (t, d) => {
    const px = t.x + dir.x * d, py = t.y + dir.y * d, pz = t.z + dir.z * d;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) {
      const rx = P[i] - px, ry = P[i + 1] - py, rz = P[i + 2] - pz, z = rx * fwd.x + ry * fwd.y + rz * fwd.z;
      if (z < 0.5) return null;
      const x = (rx * right.x + ry * right.y + rz * right.z) / (z * tanX), y = (rx * cup.x + ry * cup.y + rz * cup.z) / (z * tanY);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return {x0, x1, y0, y1};
  };
  const fits = (t, d) => { const e = ext(t, d); return !!e && e.x1 - e.x0 <= band.x1 - band.x0 && e.y1 - e.y0 <= band.y1 - band.y0; };
  const nearest = t => { let lo = 1, hi = 4000; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (fits(t, m)) hi = m; else lo = m; } return hi; };
  const t = c.clone();
  for (let pass = 0; pass < 4; pass++) {
    const d = nearest(t), e = ext(t, d);
    if (!e) break;
    t.addScaledVector(right, ((e.x0 + e.x1) / 2 - (band.x0 + band.x1) / 2) * tanX * d).addScaledVector(cup, ((e.y0 + e.y1) / 2 - (band.y0 + band.y1) / 2) * tanY * d);
  }
  const d = Math.min(nearest(t), (B.controls.maxDistance || 3000) * 0.95);
  return {p: t.clone().addScaledVector(dir, d), t};
}
// The free area of the stage as NDC limits. The page passes the rectangle (px, relative to the stage) through B3D.visibleStage():
// the stage minus the button rows, the floor-info sheet or panel, the units chip, a drawer lying over it. Without it the module uses its own margins.
function bandOf(r, w, h) {
  if (!r || ![r.x, r.y, r.w, r.h].every(Number.isFinite)) return null;
  const sw = Number(r.stage?.w) > 0 ? Number(r.stage.w) : w, sh = Number(r.stage?.h) > 0 ? Number(r.stage.h) : h;
  const x = Math.max(0, r.x), y = Math.max(0, r.y), x2 = Math.min(sw, r.x + r.w), y2 = Math.min(sh, r.y + r.h);
  if (x2 - x < 80 || y2 - y < 48) return null;   // next to nothing left: use the module's own margins
  return {x0: -1 + 2 * x / sw, x1: -1 + 2 * x2 / sw, y1: 1 - 2 * y / sh, y0: -1 + 2 * (sh - y2) / sh};
}
// The units chip is part of the picture, so the rectangle always leaves its room: the page is asked with sample chip text in place (put back
// in the same moment, nothing is painted in between). A floor click (no chip yet) and a requirement click (chip up) therefore fit the camera
// to the very same rectangle: same distance, same angle, and the chip never covers the floor.
const CHIP_SAMPLE = ['LVL 59 · 600 of 600 units drawn · schematic height', 'GRADE C CABIN · DEPARTMENT WORKSTATIONS +18 more'];   // about as wide as the widest real chip: a real one then does not take more room than was kept for it
// withChip false: the chip is taken out for the question, so only panels, sheets and drawers count: that is what decides whether a camera that is
// framed needs to move (a layout change that only re-wraps the bottom cards must not make it creep).
function visibleBand(w, h, withChip = true) {
  let r = null;
  const was = chip ? {hidden: chip.hidden, cap: capEl.textContent, name: nameEl.textContent} : null;
  try {
    if (was) { if (withChip) { capEl.textContent = CHIP_SAMPLE[0]; nameEl.textContent = CHIP_SAMPLE[1]; chip.hidden = false; } else chip.hidden = true; }
    r = typeof B.visibleStage === 'function' ? B.visibleStage() : null;
    r = capAboveCards(r);   // while the chip is still in the state that was asked about
  } catch { r = null; } finally {
    if (was) { chip.hidden = was.hidden; capEl.textContent = was.cap; nameEl.textContent = was.name; }
  }
  return bandOf(r, w, h);
}
// The page's rectangle gives up on the bottom cards (the plan-on-slab chip, the totals card) when less than 90 px would be left above them, which
// is the case on a phone with a drawer open: the floor then ends up under them. Here the area above the cards is used whenever at least 56 px of it is left.
function capAboveCards(r) {
  try {
    const stage = document.getElementById('stage'); if (!r || !stage) return r;
    const s = stage.getBoundingClientRect(); let top = Infinity;
    for (const c of stage.querySelectorAll('.hud > *, :scope > .chipbox')) {
      if (c === chip || c.hidden) continue;
      const q = c.getBoundingClientRect();
      if (q.width > 1 && q.height > 1 && q.top - s.top > s.height * 0.5) top = Math.min(top, q.top - s.top);
    }
    if (!Number.isFinite(top)) return r;
    const room = top - 8 - r.y;
    return r.y + r.h > top - 8 && room >= 56 ? {...r, h: room} : r;
  } catch { return r; }
}
function ownBand(stage, w, h) {
  let topPad = 52; const vb = stage?.querySelector('.views');
  if (vb && vb.offsetHeight) topPad = Math.max(52, vb.offsetTop + vb.offsetHeight + 10);
  const hide = covered(), side = 16, bottom = Math.min(70, h * 0.12);
  return {x0: -1 + 2 * (hide.l + side) / w, x1: 1 - 2 * (hide.r + side) / w, y0: -1 + 2 * bottom / h, y1: 1 - 2 * topPad / h};
}
function goalFor(box, view = 'keep', points = null) {
  const ctl = B.controls, camera = ctl.object, stage = document.getElementById('stage');
  const w = stage?.clientWidth || innerWidth, h = stage?.clientHeight || innerHeight;
  if (!box) box = new T.Box3().setFromArray(points);
  if (!points) {
    const size = box.getSize(new T.Vector3());
    box.expandByScalar(Math.max(view === 'keep' ? 3 : 1.5, (view === 'top' ? 0.12 : 0.3) * Math.max(size.x, size.z)));
  }
  const c = box.getCenter(new T.Vector3());
  const off = camera.position.clone().sub(ctl.target), flat = Math.hypot(off.x, off.z);
  const fixed = view !== 'keep' && !camera.isOrthographicCamera;   // the 2D drawing mode keeps its own (locked) direction
  let dir = fixed ? new T.Vector3(...(view === 'top' ? TOP_DOWN : ISO)).normalize()
    : off.lengthSq() > 1e-6 ? off.clone().normalize() : new T.Vector3(0.75, 0.62, 0.9).normalize();
  if (!fixed && !B.isTopView2D?.()) {
    const elev = Math.asin(Math.max(-1, Math.min(1, dir.y)));
    if (elev < 24 * DEG || elev > 62 * DEG) {
      const e = 36 * DEG, hx = flat > 1e-6 ? off.x / flat : 0.64, hz = flat > 1e-6 ? off.z / flat : 0.77;
      dir = new T.Vector3(Math.cos(e) * hx, Math.sin(e), Math.cos(e) * hz).normalize();
    }
  }
  const up = Math.abs(dir.y) > 0.99 ? new T.Vector3(0, 0, -1) : new T.Vector3(0, 1, 0);
  if (camera.isOrthographicCamera) {
    const d = Math.max(camera.position.distanceTo(ctl.target), 50), p = c.clone().addScaledVector(dir, d);
    const sc = new T.PerspectiveCamera(); sc.up.copy(up); sc.position.copy(p); sc.lookAt(c); sc.updateMatrixWorld();
    const P = cornersOf(box), q = new T.Vector3();
    let ex = 1e-6, ey = 1e-6;
    for (let i = 0; i < P.length; i += 3) { q.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(sc.matrixWorldInverse); ex = Math.max(ex, Math.abs(q.x)); ey = Math.max(ey, Math.abs(q.y)); }
    return {p, t: c, zoom: Math.max(0.05, Math.min(camera.right / (ex * 1.2), camera.top / (ey * 1.3)))};
  }
  const band = visibleBand(w, h) || ownBand(stage, w, h);
  const fit = fitPoints(points || cornersOf(box), c, dir, up, camera, w, h, band);
  return {p: fit.p, t: fit.t, zoom: null};
}
// while the 2D plan layer (the plan-zoom module) or the viewer's 2D Top is showing, the plan zooms itself: the 3D camera stays where it is
function planShowing() {
  try { return B.atlasPane?.state?.().mode === '2d' || !!B.isTopView2D?.(); } catch { return false; }
}
// flyTo(goal, floor): with `floor` the goal is that floor's framing (the floor-click camera), remembered so a requirement click can tell it is there already
function flyTo(goal, floor = null) {
  if (planShowing()) return;
  const ctl = B.controls, camera = ctl.object, mine = ++flight;
  touched = false;
  framing = floor === null ? null : {floor, p: goal.p.clone(), t: goal.t.clone(), zoom: goal.zoom};
  const p0 = camera.position.clone(), q0 = ctl.target.clone(), z0 = camera.zoom;
  const dur = calm() ? 0 : FLY_MS, t0 = performance.now();
  let done = false;
  flying = mine;
  const apply = e => {
    camera.position.lerpVectors(p0, goal.p, e); ctl.target.lerpVectors(q0, goal.t, e);
    if (goal.zoom != null && camera.isOrthographicCamera) { camera.zoom = z0 + (goal.zoom - z0) * e; camera.updateProjectionMatrix(); }
    ctl.update(); B.requestRender();
  };
  const finish = () => { if (done) return; done = true; apply(1); if (flying === mine) flying = 0; ctl.dispatchEvent({type: 'end'}); };
  const step = now => {
    if (done || mine !== flight || ctl.object !== camera) { if (flying === mine) flying = 0; return; }
    const k = dur ? Math.min(1, (now - t0) / dur) : 1;
    apply(k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    if (k < 1) requestAnimationFrame(step); else finish();
  };
  requestAnimationFrame(step);
  // animation frames can be throttled (hidden tab, covered window): the camera still gets there
  setTimeout(() => { if (mine === flight && ctl.object === camera) finish(); else if (flying === mine) flying = 0; }, dur + 300);
}
// is the camera in (or on its way to) the framing of this floor?
function atFraming(floor) {
  if (!framing || framing.floor !== floor) return false;
  if (flying) return true;
  const ctl = B.controls, camera = ctl.object, tol = Math.max(0.2, 0.01 * framing.p.distanceTo(framing.t));
  if (camera.position.distanceTo(framing.p) > tol || ctl.target.distanceTo(framing.t) > tol) return false;
  return framing.zoom == null || !camera.isOrthographicCamera || Math.abs(camera.zoom - framing.zoom) <= 0.02 * framing.zoom;
}
function remember() {
  if (saved) return;
  const ctl = B.controls, camera = ctl.object;
  saved = {p: camera.position.clone(), t: ctl.target.clone(), zoom: camera.zoom, ortho: !!camera.isOrthographicCamera};
  userMoved = false;
}
function giveBack() {
  const s = saved; saved = null;
  if (s && !userMoved && !!B.controls.object.isOrthographicCamera === s.ortho) flyTo({p: s.p, t: s.t, zoom: s.ortho ? s.zoom : null});
}

function pulseOn(items) {
  const mine = ++pulse;
  if (calm() || !items.length) return;
  const t0 = performance.now();
  const step = now => {
    if (mine !== pulse) return;
    const k = Math.min(1, (now - t0) / PULSE_MS);
    for (const it of items) it.vol.material.opacity = k >= 1 ? it.base : it.base + 0.35 * Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k);
    B.requestRender();
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- show / clear
async function show(raw) {
  const mine = ++serial;
  const d = parse(raw);
  if (!d) { announce('invalid', {}); return false; }
  try { mount(await whenReady()); } catch { return false; }
  if (mine !== serial) return false;
  if (d.floor === null) {   // building-wide record: the whole building, no block
    clear(false);
    if (floorMode) { floorMode = null; B.applyDisplay(); }
    if (B.selected != null) B.select(null); else B.goView?.('iso');
    announce('building', {floor: null, source: d.source});
    return true;
  }
  const f = B.floors.get(d.floor);
  if (!f) { announce('unavailable', {floor: d.floor, source: d.source}); return false; }
  // a requirement click frames the whole floor from outside, exactly like a floor click (flyTo(isoGoal(floor)), the same goal).
  // When the camera is in (or on its way to) that floor framing already, the highlight appears in that view and the camera does not move at all.
  const prev = live;
  const stay = atFraming(d.floor);
  if (!floorMode) remember();   // after a floor click, Clear goes back to that floor's ISO view instead of the camera from before
  if (live && live.floor !== d.floor) { dispose(live); live = null; pulse++; say('', ''); }
  if (floorMode) floorMode = {floor: d.floor};
  selecting = d.floor;
  try { if (typeof B.selectAtlasFloor === 'function') B.selectAtlasFloor(d.floor); else B.select(d.floor); } finally { selecting = null; }
  let rows = [], columnRings = [], failed = false;
  const ctx = B.client3j;
  if (d.ids.length && ctx) {
    try {
      const [data, found] = await Promise.all([loadVerifiedFloor(ctx.release, ctx.model, d.floor), columnsOf(ctx.model, d.floor)]);
      const want = new Set(d.ids);
      rows = data.rows.filter(r => want.has(r.id) && r.geometry?.rings?.length);
      columnRings = found;
    } catch { failed = true; }
  }
  if (mine !== serial || B.selected !== d.floor) return false;
  dispose(live); pulse++;
  const made = build(f, rows, columnRings);
  f.group.add(made.group);
  if (made.cols) f.group.add(made.cols);
  const drawn = made.items.map(i => i.id);
  const have = new Set(drawn);
  live = {floor: d.floor, group: made.group, cols: made.cols, items: made.items, ids: drawn, missing: d.ids.filter(x => !have.has(x)), source: d.source, floorOnly: !made.items.length, columns: made.columns, mode: d.mode, zoom: d.zoom, moved: !!prev?.moved || !stay};
  B.applyDisplay();
  // the camera below is the floor-click camera: the floor in its ISO view, never deeper (or no move at all, see above). The chip is shown first;
  // the camera fit already leaves room for it (visibleBand), with or without it up
  if (live.floorOnly) {
    say('LVL ' + d.floor, failed ? 'The block could not be shown. Showing the floor.' : 'No outline of its own. Showing the floor.');
  } else {
    const n = made.items.length, names = [...new Set(made.items.map(i => i.name).filter(Boolean))];
    const cap = d.mode === 'units'
      ? 'LVL ' + d.floor + ' · ' + (n === d.ids.length ? n + (n === 1 ? ' unit' : ' units') : n + ' of ' + d.ids.length + ' units drawn') + ' · schematic height'
      : 'LVL ' + d.floor + ' · Selected block · schematic height';
    say(cap, names.slice(0, 2).join(' · ') + (names.length > 2 ? ' +' + (names.length - 2) + ' more' : ''));
  }
  if (!stay) flyTo(isoGoal(d.floor), d.floor);
  if (live.floorOnly) announce(failed ? 'unavailable' : 'floor-only');
  else { pulseOn(made.items); announce('shown'); }
  return true;
}

// ---- the visible part of the stage changed (a sheet, drawer or chip opened or closed): put the floor / the units back inside it, only if something is now covered
// A small change of the free area (the floor-info panel closes, a drawer opens, the chip comes up) must not make the camera creep: the floor may run
// over the edge of the free area by REFIT_SLACK of its size (that is the page's own margin plus a little) before the camera is moved at all.
// Anything beyond that (a panel or sheet now lies over the floor) is a real cover and refits.
const REFIT_SLACK = 0.06;
function insideBand(P, camera, band) {
  camera.updateMatrixWorld(true);
  const v = new T.Vector3(), tx = Math.max(0.012, REFIT_SLACK * (band.x1 - band.x0)), ty = Math.max(0.012, REFIT_SLACK * (band.y1 - band.y0));
  for (let i = 0; i < P.length; i += 3) {
    v.set(P[i], P[i + 1], P[i + 2]).project(camera);
    if (v.z < -1 || v.z > 1 || v.x < band.x0 - tx || v.x > band.x1 + tx || v.y < band.y0 - ty || v.y > band.y1 + ty) return false;
  }
  return true;
}
function refit() {
  refitTimer = 0;
  if (!B || touched || planShowing()) return;   // the person moved the camera, or the 2D plan zooms itself
  const camera = B.controls.object;
  if (camera.isOrthographicCamera) return;
  if (flying) { if (++refitTries < 8) refitTimer = setTimeout(refit, 400); return; }   // after the flight that is under way
  const stage = document.getElementById('stage');
  const band = visibleBand(stage?.clientWidth || innerWidth, stage?.clientHeight || innerHeight, false);   // without the chip: only a panel, sheet or drawer over the floor moves the camera
  if (!band) return;   // the page gives no visible rectangle: nothing to refit with
  const floor = live ? live.floor : floorMode ? floorMode.floor : null, f = floor === null ? null : B.floors.get(floor);
  if (!f) return;
  const P = platePoints(f);
  if (!P || insideBand(P, camera, band)) return;   // still in the free area: the camera does not move
  if (live) live.moved = true;
  flyTo(isoGoal(floor), floor);
}

// ---- a floor click: that floor in an isometric three-quarter view, filling the view; the rest of the building dimmed
function isoGoal(floor) {
  const f = B.floors.get(floor), pts = platePoints(f);
  return pts ? goalFor(null, 'iso', pts) : goalFor(floorBox(f), 'iso');
}
async function focusFloor(raw) {
  const mine = ++serial;
  const floor = raw && typeof raw === 'object' ? (raw.floor === null ? null : asLevel(raw.floor)) : undefined;
  if (floor === undefined) { announce('invalid', {}); return false; }
  try { mount(await whenReady()); } catch { return false; }
  if (mine !== serial) return false;
  const was = live;
  if (live) { dispose(live); live = null; pulse++; say('', ''); }
  saved = null;
  if (floor === null) {   // All floors / Reset 3D: the whole building
    floorMode = null;
    if (B.selected != null) B.select(null);
    B.applyDisplay(); B.goView?.('iso');
    if (was) announce('cleared', was);
    announce('building', {floor: null, source: 'floor'});
    return true;
  }
  const f = B.floors.get(floor);
  if (!f) { announce('unavailable', {floor, source: 'floor'}); return false; }
  floorMode = {floor};
  if (B.selected !== floor) {   // a floor click has already selected it (and opened the floor info): selecting again would undo that
    selecting = floor;
    try { if (typeof B.selectAtlasFloor === 'function') B.selectAtlasFloor(floor); else B.select(floor); } finally { selecting = null; }
  }
  B.applyDisplay();
  flyTo(isoGoal(floor), floor);
  if (was) announce('cleared', was);
  announce('floor', {floor, source: 'floor', mode: 'floor'});
  return true;
}

function clear(restoreView) {
  serial++; pulse++;
  const was = live;
  if (was) { dispose(was); live = null; say('', ''); B.applyDisplay(); }
  if (restoreView && was && was.moved === false) saved = null;   // the picks never moved the camera: nothing to give back
  else if (restoreView && was && floorMode && B.floors.get(floorMode.floor) && B.selected === floorMode.floor) { saved = null; flyTo(isoGoal(floorMode.floor), floorMode.floor); }
  else if (restoreView) giveBack(); else saved = null;
  if (was) announce('cleared', was);
}

document.addEventListener(FLOOR, e => {
  awaiting = 0;
  const d = e.detail;
  if (d && typeof d === 'object' && (d.floor === null || asLevel(d.floor) !== undefined)) d.handled = true;   // tells the page's fallback camera to stay out
  void focusFloor(d).catch(() => { announce('unavailable', {}); });
});
document.addEventListener(FOCUS, e => { awaiting = 0; void show(e.detail).catch(() => { announce('unavailable', {}); }); });
document.addEventListener(CLEAR, () => { if (B) clear(true); else serial++; });
document.addEventListener(STAGE_VISIBLE, () => { refitTries = 0; clearTimeout(refitTimer); refitTimer = setTimeout(refit, 0); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && live) clear(true); });

// Mount as soon as the viewer is ready, not at the first event: B3D.atlasBlockView must exist from the start, because the page's
// fallback camera (atlas-units-focus.js, atlas-floor-click.js) checks for it to stay out of the way.
whenReady().then(mount, () => {});
