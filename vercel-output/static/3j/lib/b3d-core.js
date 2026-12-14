// building-3d.html core: one 3D model of the whole building (LVL -3 .. 59), right-hand options panel, window.B3D contract.
// Viewer only: reads data/compare/outlines.json (rings per revision, registered mm), data/floors.json (Before checklist + departments)
// and the plan SVGs (plans/, after/, after2/, after3/). Writes nothing. Contract: lib/b3d-contract.md.
import * as THREE from './three.module.min.js';
import { OrbitControls } from './OrbitControls.js';
import * as HLS from './hl-style.js';   // ONE box style + click rule, shared with the floor checklist's 3D pane (lib/building-viewer.js)

const $ = id => document.getElementById(id);
const SQFT = 10.7639, TENDER_SQFT = 1200000, TENDER_SQM = TENDER_SQFT / SQFT;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC[c]);
const nf = (n, d = 0) => n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fl = l => (l < 0 ? 'LVL ' + l : 'LVL ' + l);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const isPhone = () => window.matchMedia('(max-width:960px)').matches;
const MOBILE = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
const PLAN_FOLDER = { before: 'plans/', after1: 'after/', after2: 'after2/', after3: 'after3/' };
const SIDES = ['N', 'E', 'S', 'W'];
const RED_ADD = '#e00000', BLUE_REM = '#1F5FA8';

// ---------------------------------------------------------------- state (all of it goes into the URL hash)
const DEF = {
  f: '', r: 'before', ov: '', ms: '', lo: -3, hi: 59, fo: 'none', ex: 0, st: 1, th: 78, hm: 'data', lbl: 1, pod: 1, ghost: 1,
  cb: 'zone', pl: 'sel', po: 100, lay: 'wpcftrx', ortho: 0, ar: 0, bg: 'light', grid: 1, gs: 10, sh: 0, ed: 1, wf: 0, q: MOBILE ? 'low' : 'med',
  nesw: 1, comp: 1, scale: 1, plot: 0, cut: 0, cutz: 150, clip: 0, cxe: 60, czn: 60, cam: '', op: 100, lcm: 1, los: 1, lcx: 1, dcl: 1, mm: '3d', mpl: 'ground', msd: 'S', mlk: '', mon: 0, tcut: '', tfol: 1, ttop: 0, fls: 'auto', tlist: 1
};
const S = Object.assign({}, DEF);
// Client view (link key client=1, set before this module runs by building-3d.html as <html class="client">): ONLY Option 3J, a trimmed page, no writes of any kind (storage is
// neutralised by the page), no internal wording. The hash keeps client=1; any r= / ov= in a link is ignored; only the finals module is loaded.
const CLIENT = document.documentElement.classList.contains('client'), CLIENT_REV = 'opt3jfinal', CLIENT_SECS = new Set(['info', 'view', 'totals']);
const NUMERIC = new Set(['lo', 'hi', 'ex', 'st', 'th', 'lbl', 'pod', 'ghost', 'po', 'ortho', 'ar', 'grid', 'gs', 'sh', 'ed', 'wf', 'nesw', 'comp', 'scale', 'plot', 'cut', 'cutz', 'clip', 'cxe', 'czn', 'op', 'lcm', 'los', 'lcx', 'dcl', 'mon', 'tfol', 'ttop', 'tlist']);
const EXTRA = {};   // module state (B3D.urlState)
function parseHash() {
  const h = location.hash.replace(/^#/, ''); const out = {};
  if (!h || h.startsWith('/')) return out;
  for (const kv of h.split('&')) { const i = kv.indexOf('='); if (i < 1) continue; try { const k=decodeURIComponent(kv.slice(0,i)); if (k!=='__proto__') out[k]=decodeURIComponent(kv.slice(i+1)); } catch {} }
  return out;
}
function applyHash(obj) {
  Object.assign(S, DEF); for (const k in EXTRA) delete EXTRA[k];
  for (const k in obj) {
    if (k in DEF) S[k] = NUMERIC.has(k) ? (isFinite(+obj[k]) ? +obj[k] : DEF[k]) : obj[k];
    else if (k.startsWith('x.')) EXTRA[k.slice(2)] = obj[k];
  }
  if (CLIENT) {
    // Only client-safe navigation state is hydrated; reject hidden tools and per-floor overrides.
    for (const k of ['ov','ghost','cb','plot','mon','mm','clip','cut','lcm','los','lcx']) S[k] = DEF[k];
    S.r = CLIENT_REV; S.ghost = 0;
    for (const k of Object.keys(EXTRA)) if (!['plan','req','issue','jdir','roads','fp','fl'].includes(k)) delete EXTRA[k];
  }
  if (S.r === CLIENT_REV && EXTRA.req && EXTRA.plan === '1' && /^-?\d+$/.test(S.f) && +S.f >= -3 && +S.f <= 59) {
    S.fo = 'isolate'; S.ms = ''; S.tcut = ''; S.lo = -3; S.hi = 59;
    S.ov = String(S.ov || '').split(',').filter(v => v.split(':')[0] !== S.f).join(',');
  }
}
let hashTimer = 0, lastHash = '';
function hashString() {
  const p = CLIENT ? ['client=1'] : [];
  for (const k in DEF) if (String(S[k]) !== String(DEF[k])) p.push(k + '=' + encodeURIComponent(S[k]));
  for (const k in EXTRA) if (EXTRA[k] != null && EXTRA[k] !== '') p.push('x.' + encodeURIComponent(k) + '=' + encodeURIComponent(EXTRA[k]));
  return p.join('&');
}
function writeHash() {
  clearTimeout(hashTimer);
  const queuedAt=location.hash;
  hashTimer = setTimeout(() => {
    if(CLIENT && B3D.client3j?.release.floorOverlay && queuedAt!==location.hash)return;
    const h=hashString();lastHash=h;try{history.replaceState(null,'',location.pathname+location.search+(h?'#'+h:''));}catch{}
  },250);
}

// ---------------------------------------------------------------- display names (data/revision-names.json, Lead): DISPLAY ONLY, ids/links never change
const NM = { revisions: { before: 'Before', after1: 'After 1', after2: 'After 2', after3: 'After 3' }, aliases: {}, option3: null, loaded: false };
const NAMES = {
  get loaded() { return NM.loaded; },
  revisionLabel(id) {
    if (id == null) return ''; id = String(id);
    if (id === 'after2plan') return NM.aliases['After 2 plan v2.14'] || (NAMES.revisionLabel('after2') + ' plan v2.14');
    if (NM.revisions[id]) return NM.revisions[id];
    return NAMES.option3Label(id) || id;
  },
  // id: '3A'..'3F', 'after4'..'after9' or the x.xopt number 4..9; long adds set + type words
  option3Label(id, o = {}) {
    const o3 = NM.option3; if (!o3 || !o3.suboptions || id == null) return '';
    let k = String(id).toUpperCase(); if (!o3.suboptions[k]) { const a = /^\d+$/.test(String(id)) ? 'after' + id : String(id).toLowerCase(); k = Object.keys(o3.suboptions).find(x => o3.suboptions[x].areasOption === a) || ''; }
    const so = o3.suboptions[k]; if (!so) return '';
    return 'Option ' + k + ' (Set ' + so.set + ' Type ' + so.type + ')' + (o.long ? ': ' + ((o3.sets || {})[so.set] || '') + ', ' + ((o3.types || {})[so.type] || '') : '');
  },
  option3: () => NM.option3,
  // free text from older data files: 'After 2 plan v2.14' -> 'Option 2 plan v2.14' etc. (longest alias first)
  text(t) {
    if (typeof t !== 'string' || !NM.loaded) return t;
    const al = Object.assign({ 'After 2 planned v2.14': NAMES.revisionLabel('after2plan') }, NM.aliases);
    for (const k of Object.keys(al).sort((a, b) => b.length - a.length)) t = t.replace(new RegExp('\\b' + k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g'), al[k]);
    return t;
  }
};
async function loadNames() {
  try { const r = await fetch('data/revision-names.json', { cache: 'no-cache' }); if (!r.ok) return; const j = await r.json(); Object.assign(NM.revisions, j.revisions || {}); NM.aliases = j.aliases || {}; NM.option3 = j.option3 || null; NM.loaded = true; } catch (e) { }
}

// ---------------------------------------------------------------- events + B3D object
const handlers = {};
function emit(e, a) { for (const f of (handlers[e] || []).slice()) try { f(a); } catch (x) { console.error('B3D ' + e + ' handler', x); } }
const B3D = window.B3D = {
  client: CLIENT,
  version: 1, contractVersion: '1.12', THREE, HLS, OrbitControls, ready: false, floors: new Map(), rev: 'before', selected: null, multi: new Set(),
  on(e, f) { (handlers[e] = handlers[e] || []).push(f); if (e === 'ready' && B3D.ready) try { f(B3D); } catch (x) { console.error(x); } return () => { handlers[e] = (handlers[e] || []).filter(g => g !== f); }; },
  urlState: { get: k => EXTRA[k], set: (k, v) => { if (v == null || v === '') delete EXTRA[k]; else EXTRA[k] = String(v); writeHash(); } }
};

// ---------------------------------------------------------------- panel
const panelBody = $('pbody');
const sections = [];
function addSection(id, title, element, o = {}) {
  let d = document.getElementById('sec-' + id);
  if (!d) {
    d = document.createElement('details'); d.className = 'sec'; d.id = 'sec-' + id; d.dataset.order = o.order != null ? o.order : 55;
    d.innerHTML = '<summary><span></span></summary><div class="sb"></div>';
    const host = o.host || panelBody;
    const after = sections.filter(s => s.parentElement === host && +s.dataset.order <= +d.dataset.order).pop();
    if (after) after.after(d); else host.prepend(d);
    sections.push(d); sections.sort((a, b) => a.dataset.order - b.dataset.order);
    d.open = false;   // every section starts collapsed (8 Dec: like Collapse all); a section the user opens stays open until Reset (b3d.open3)
    d.addEventListener('toggle', () => { try { const k = 'b3d.open3'; const m = JSON.parse(localStorage.getItem(k) || '{}'); m[id] = d.open; localStorage.setItem(k, JSON.stringify(m)); } catch (e) { } });
    try { const m = JSON.parse(localStorage.getItem('b3d.open3') || '{}'); if (id in m) d.open = !!m[id]; } catch (e) { }
    if (CLIENT) { d.classList.toggle('cl-hide', !CLIENT_SECS.has(id)); d.open = id === 'info' || id === 'totals'; }   // client view: only Selected floor, View and Area totals
  }
  d.querySelector('summary span').textContent = title;
  const sb = d.querySelector('.sb'); sb.innerHTML = ''; if (element) sb.appendChild(element);
  return d;
}
const infoSlots = new Map();
B3D.panel = {
  addSection,
  infoSlot(id, el) { infoSlots.set(id, el); const box = $('infoSlots'); if (box) { const old = box.querySelector('[data-slot="' + id + '"]'); if (old) old.remove(); if (el) { el.dataset.slot = id; box.appendChild(el); } } },
  status(t) { const s = $('pstatus'); if (s) s.textContent = t || ''; }
};
const status = B3D.panel.status;
function el(html) { const t = document.createElement('div'); t.innerHTML = html.trim(); return t.childElementCount === 1 ? t.firstElementChild : t; }

// ---------------------------------------------------------------- boot
export async function boot() {
  const linkHadGrowOn = /(^|[#&])x\.cmp=1/.test(location.hash), linkGrow = /(^|[#&])x\.grow=([01])/.exec(location.hash);   // read before any module rewrites the link
  applyHash(parseHash());
  status('Loading floor outlines…');
  let O;
  if (CLIENT) {
    try {
      const {readRelease, readModel} = await import('./option3j-release.js');
      const release = await readRelease(), model = await readModel(release);
      B3D.client3j = {release, model};
      if (!EXTRA.issue) EXTRA.issue=release.id; // Canonicalize legacy landing links to this exact issue.
      O = { levels: model.levels, versions: [{key:CLIENT_REV,label:release.label,short:'3J',kind:'final',state:'built'}], floors: {} };
      for (const l of model.levels) {
        const m=model.floors[l], entry={kind:m.rings.length?'final':'none',rings:m.rings,areaSqm:m.areaSqm};
        O.floors[l]={title:fl(l),zone:m.zone,elevM:m.elevM, podiumBefore:m.podiumRing ? {ring:m.podiumRing}:null,
          v:{before:{rings:m.rings,registration:m.registration},[CLIENT_REV]:entry}};
      }
    } catch (e) { showErr('The Option 3J model is unavailable. Please reload to try again.'); return; }
  } else try { const r = await fetch('data/compare/outlines.json', { cache: 'no-cache' }); if (!r.ok) throw new Error('HTTP ' + r.status); O = await r.json(); }
  catch (e) { showErr('Could not load data/compare/outlines.json (' + e.message + '). The 3D model needs it.'); return; }
  if (!CLIENT) await loadNames(); B3D.names = NAMES;
  if (NM.loaded) {   // relabel the in-memory copy only (outlines.json is Compare Builder's file and keeps its words)
    for (const v of O.versions) { v.label = v.short = NAMES.revisionLabel(v.key); v.note = NAMES.text(v.note); }
    for (const fo of Object.values(O.floors || {})) for (const e of Object.values((fo && fo.v) || {})) if (e) for (const k of ['reason', 'note', 'label']) if (typeof e[k] === 'string') e[k] = NAMES.text(e[k]);
  }
  B3D.outlines = O;
  B3D.revisions = O.versions.map(v => ({ key: v.key, label: v.label, short: v.short, kind: v.kind, state: v.state, note: v.note, floors: v.floors }));
  const VER = Object.fromEntries(O.versions.map(v => [v.key, v]));
  const slab3j=()=>CLIENT && B3D.client3j?.release.floorOverlay==='registered-slab/1';
  const slabCeiling=()=>slab3j() && (!EXTRA.issue || EXTRA.issue===B3D.client3j.release.id) ? S.selected : null;
  if (!VER[S.r]) { B3D._pendingRev = S.r || null; S.r = 'before'; }   // a revision a module adds later (B3D.addRevision) is applied when it arrives
  let FJ = null;
  let NORTH = null;   // data/site/north.json: grid north, degrees clockwise from sheet-up (49.45 = sheet-up is north-west)
  const northVec = deg => new THREE.Vector3(Math.sin((NORTH + deg) * Math.PI / 180), 0, -Math.cos((NORTH + deg) * Math.PI / 180));   // world direction of azimuth deg (x = sheet right, -z = sheet up)
  let NOTES = [];   // data/3d/floor-notes.json
  const notesFor = (lvl, rev) => NOTES.filter(n => +n.lvl === lvl && (n.revs === 'all' || n.revs == null || (Array.isArray(n.revs) && n.revs.includes(rev))));   // data/floors.json, loaded in the background (Before checklist + departments)

  // ---------- renderer / scene
  const stage = $('stage'), canvas = $('c');
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: !MOBILE, alpha: false, preserveDrawingBuffer: false }); }
  catch (e) { showErr('This browser could not start 3D (WebGL).'); return; }
  renderer.localClippingEnabled = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const persp = new THREE.PerspectiveCamera(38, 1, 0.5, 6000);
  const ortho = new THREE.OrthographicCamera(-100, 100, 100, -100, -5000, 10000);
  let camera = persp;
  const hemi = new THREE.HemisphereLight(0xFFF8EA, 0x8C8375, 1.05); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(-160, 380, 220); scene.add(sun); scene.add(sun.target);
  sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -220, right: 220, top: 220, bottom: -220, near: 10, far: 1200 }); sun.shadow.bias = -0.0005;
  const sun2 = new THREE.DirectionalLight(0xffeedd, 0.35); sun2.position.set(260, 140, -200); scene.add(sun2);

  // ---------- frame: registered plan mm -> world metres (Y up, north = -Z)
  let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
  for (const l of O.levels) { const e = O.floors[l].v.before; if (e && e.rings) for (const r of e.rings) for (const p of r) { bx0 = Math.min(bx0, p[0]); by0 = Math.min(by0, p[1]); bx1 = Math.max(bx1, p[0]); by1 = Math.max(by1, p[1]); } }
  const CX = Math.round((bx0 + bx1) / 2), CY = Math.round((by0 + by1) / 2);
  const root = new THREE.Group(); root.matrixAutoUpdate = false; scene.add(root);
  function setRootMatrix() { root.matrix.set(0.001, 0, 0, -CX / 1000, 0, 0, 0.001 * S.st, 0, 0, 0.001, 0, -CY / 1000, 0, 0, 0, 1); root.matrixWorldNeedsUpdate = true; }
  setRootMatrix();
  const toWorld = (x, y, z) => new THREE.Vector3((x - CX) / 1000, z * S.st / 1000, (y - CY) / 1000);
  const fromWorld = v => ({ x: v.x * 1000 + CX, y: v.z * 1000 + CY, z: v.y * 1000 / S.st });
  Object.assign(B3D, { scene, renderer, root, toWorld, fromWorld });
  Object.defineProperty(B3D, 'camera', { get: () => camera, configurable: true, enumerable: true });   // live: switches with perspective / orthographic
  B3D.addToRoot = o => { root.add(o); requestRender(); };

  // ground + grid
  const gndMat = new THREE.MeshStandardMaterial({ color: 0xD9CDB0, transparent: true, opacity: .45, depthWrite: false, side: THREE.DoubleSide, roughness: 1 });
  const gnd = new THREE.Mesh(new THREE.PlaneGeometry(1200, 1000), gndMat); gnd.rotation.x = -Math.PI / 2; gnd.renderOrder = -1; gnd.receiveShadow = true; scene.add(gnd);
  let grid = null;
  function buildGrid() {
    if (grid) { scene.remove(grid); grid.geometry.dispose(); grid.material.dispose(); }
    const size = 1000, div = Math.round(size / S.gs);
    grid = new THREE.GridHelper(size, div, S.bg === 'dark' ? 0x4a453d : 0xB9AD90, S.bg === 'dark' ? 0x38342e : 0xCFC4A8);
    grid.position.y = 0.03; grid.material.transparent = true; grid.material.opacity = .5; grid.visible = !!S.grid; scene.add(grid);
  }

  // ---------- floors
  const levels = O.levels.slice().sort((a, b) => a - b);
  const RING_CLEAN = r => { const out = r.slice(); if (out.length > 2) { const a = out[0], b = out[out.length - 1]; if (Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5) out.pop(); } return out; };
  const ringArea = r => Math.abs(r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2e6;
  const shapeOf = r => { const sh = new THREE.Shape(); r.forEach((p, i) => i ? sh.lineTo(p[0], p[1]) : sh.moveTo(p[0], p[1])); sh.closePath(); return sh; };
  // Removed sides (9 Dec, data/fit/basement3-order.md): LVL -3 has NO building side in any revision (Before, Options, 3G / 3H / 3I).
  // Basement 3 is on the podium side only; the building side has two basements (LVL -2, -1). A plate ring whose centre lies in the building-side
  // polygon (data/fit/basement3-split.json buildingSide.polygon, CAD Fixer 6, 2,781.5 sq m) is never drawn and never counted; the podium side stays.
  const REMOVED = { '-3': { side: 'building', sqm: 2781.5, src: 'data/fit/basement3-split.json',
    poly: [[29019.5, 28165.3], [50319.9, 28165.3], [50319.9, 39572.2], [85365.1, 39572.1], [51579, 103915.3], [29019.7, 103915.3]],
    short: 'building side removed',
    words: 'LVL -3 building side removed (9 Dec): basement 3 is on the podium side only; the building side has two basement levels (LVL -2, -1). Not counted in the construction area.' } };
  B3D.removedSides = REMOVED;
  const inPoly = (pt, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const ringMid = r => { let A = 0, x = 0, y = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length], c = p[0] * q[1] - q[0] * p[1]; A += c; x += (p[0] + q[0]) * c; y += (p[1] + q[1]) * c; } return Math.abs(A) < 1e-9 ? r[0] : [x / (3 * A), y / (3 * A)]; };
  function dropRemoved(lvl, e, rs) {   // -> [rings kept (or null), entry]; the building-side ring of a removed level goes, the rest stays
    const R = REMOVED[lvl]; if (!R) return [rs, e];
    if (!rs) return [null, e ? Object.assign({}, e, { kind: 'none', removed: true, removedSide: R.side, reason: R.words }) : e];
    const keep = rs.filter(r => !inPoly(ringMid(r), R.poly)); if (keep.length === rs.length) return [rs, e];
    const cut = rs.filter(r => !keep.includes(r)).reduce((t, r) => t + ringArea(r), 0);
    if (!keep.length) return [null, { kind: 'none', source: 'removed', removed: true, removedSide: R.side, removedSqm: +cut.toFixed(2), reason: R.words, was: e }];
    return [keep, Object.assign({}, e, { areaSqm: +((e.areaSqm || 0) - cut).toFixed(2), removedSqm: +cut.toFixed(2), removedSide: R.side })];
  }
  const REVKEYS = O.versions.map(v => v.key);
  const F = new Map();
  for (const lvl of levels) {
    const src = O.floors[lvl], rings = {};
    const removedHad = {};
    for (const k of REVKEYS) { const e = src.v[k]; rings[k] = e && e.kind !== 'none' && Array.isArray(e.rings) && e.rings.length ? e.rings.map(RING_CLEAN).filter(r => r.length >= 3) : null; if (rings[k] && !rings[k].length) rings[k] = null;
      if (REMOVED[lvl]) { removedHad[k] = !!rings[k] || !!(CLIENT && B3D.client3j?.model.floors[lvl]?.file); [rings[k], src.v[k]] = dropRemoved(lvl, e, rings[k]); } }   // in-memory only: outlines.json is Compare Builder's file
    const group = new THREE.Group(); group.name = 'LVL ' + lvl; group.userData.lvl = lvl; root.add(group);
    const f = { lvl, title: src.title, zone: src.zone, elevM: src.elevM, group, plateRings: rings, removed: REMOVED[lvl] || null, removedHad, podiumRing: src.podiumBefore ? RING_CLEAN(src.podiumBefore.ring) : null, meshes: {}, geo: {}, f2fM: null, f2fAssumed: false, zBottom: 0, zTop: 0 };
    F.set(lvl, f);
  }
  levels.forEach((l, i) => { const f = F.get(l), n = F.get(levels[i + 1]); if (n) f.f2fM = +(n.elevM - f.elevM).toFixed(3); else { f.f2fM = 3.8; f.f2fAssumed = true; } });
  B3D.floors = F;
  const revOf = lvl => { const ov = overrides()[lvl]; return ov && VER[ov] ? ov : S.r; };
  function overrides() { const m = {}; if (CLIENT) return m; String(S.ov || '').split(',').forEach(t => { const [l, k] = t.split(':'); if (l !== '' && k && VER[k]) m[+l] = k; }); return m; }
  function setOverride(lvl, k) { const m = overrides(); if (!k || k === S.r) delete m[lvl]; else m[lvl] = k; S.ov = Object.entries(m).map(([l, v]) => l + ':' + v).join(','); }
  B3D.getRing = (lvl, rev) => {
    const f = F.get(+lvl); if (!f) return null; rev = rev || revOf(+lvl);
    const rs = f.plateRings[rev]; if (!rs) return null;
    const e = O.floors[lvl].v[rev];
    let big = rs[0], ba = 0; for (const r of rs) { const a = ringArea(r); if (a > ba) { ba = a; big = r; } }
    return { ring: big, rings: rs, source: e.kind === 'planned' ? 'planned' : 'exported', areaSqm: e.areaSqm, note: e.kind === 'planned' ? (VER[rev].note || 'planned outline') : (e.source || 'exported from the drawing') + (e.approx ? ' (approximate)' : '') + (e.registered === false ? ' (not column-registered)' : ''), entry: e };
  };
  B3D.revisionOf = revOf;

  // materials / geometry (unit-height extrusions, scaled per slab thickness)
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x2E2A24, transparent: true, opacity: .45 });
  const selEdgeMat = new THREE.LineBasicMaterial({ color: 0x2E2A24, transparent: false, opacity: 1 });
  const ghostMat = new THREE.LineBasicMaterial({ color: 0x8C8375, transparent: true, opacity: .55 });
  function plateGeo(f, rev) {
    const key = rev; if (f.geo[key]) return f.geo[key];
    const rs = f.plateRings[rev]; if (!rs) return f.geo[key] = null;
    const g = new THREE.ExtrudeGeometry(rs.map(shapeOf), { depth: 1000, bevelEnabled: false, curveSegments: 1 });
    const pos = []; for (const r of rs) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; pos.push(a[0], a[1], 0, b[0], b[1], 0, a[0], a[1], 1000, b[0], b[1], 1000); if (i % 1 === 0) pos.push(a[0], a[1], 0, a[0], a[1], 1000); }
    const eg = new THREE.BufferGeometry(); eg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return f.geo[key] = { g, eg };
  }
  function ringLines(rs, z) { const pos = []; for (const r of rs) for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; pos.push(a[0], a[1], z, b[0], b[1], z); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); return g; }
  for (const f of F.values()) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x9E2B22, roughness: .8, metalness: .02, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const plate = new THREE.Mesh(new THREE.BufferGeometry(), mat); plate.userData = { lvl: f.lvl, kind: 'plate' }; plate.castShadow = plate.receiveShadow = true;
    const edges = new THREE.LineSegments(new THREE.BufferGeometry(), edgeMat);
    f.group.add(plate, edges); f.meshes.plate = plate; f.meshes.edges = edges;
    if (f.podiumRing) {
      const pm = new THREE.Mesh(new THREE.ExtrudeGeometry([shapeOf(f.podiumRing)], { depth: 1000, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: 0xC6982F, roughness: .8, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
      pm.userData = { lvl: f.lvl, kind: 'podium' }; pm.castShadow = pm.receiveShadow = true; f.group.add(pm); f.meshes.podium = pm;
      const pe = new THREE.LineSegments(ringLines([f.podiumRing], 0).clone(), edgeMat); pe.geometry = (() => { const g1 = ringLines([f.podiumRing], 0), g2 = ringLines([f.podiumRing], 1000); const a = [...g1.attributes.position.array, ...g2.attributes.position.array]; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g; })();
      pm.add(pe); f.meshes.podiumEdges = pe;
      f.podiumSqm = ringArea(f.podiumRing);
    }
    if (f.plateRings.before) { const gh = new THREE.LineSegments(new THREE.BufferGeometry(), ghostMat); gh.geometry = (() => { const g1 = ringLines(f.plateRings.before, 0), g2 = ringLines(f.plateRings.before, 1000); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([...g1.attributes.position.array, ...g2.attributes.position.array], 3)); return g; })(); f.group.add(gh); f.meshes.ghost = gh; }
  }

  // ---------- heights
  function applyHeights() {
    const uni = S.hm === 'uniform';
    for (const f of F.values()) {
      const f2f = uni ? 4.5 : f.f2fM;
      const elev = uni ? (f.lvl < 0 ? f.lvl * 3.3 : f.lvl * 4.5) : f.elevM;
      f.zBottom = elev * 1000; f.slabMm = f2f * 1000 * S.th / 100; f.zTop = f.zBottom + f.slabMm; f.f2fShown = f2f;
      for (const k of ['plate', 'edges', 'podium', 'ghost']) if (f.meshes[k]) f.meshes[k].scale.z = f.slabMm / 1000;
      if (f.meshes.plan) f.meshes.plan.position.z = f.slabMm + 60;
    }
    boxRelayout();
  }

  // ---------- colours
  const PAL = [0x9E2B22, 0x1F5FA8, 0x2F7D4A, 0xC6982F, 0x7048E8, 0xE8590C, 0x0B7285, 0xA61E4D, 0x5C940D, 0x862E9C, 0x495057, 0xD9480F];
  const colOverride = new Map();
  B3D.setFloorColor = (lvl, c) => { if (c == null) colOverride.delete(+lvl); else colOverride.set(+lvl, new THREE.Color(c).getHex()); applyDisplay(); };
  const deptOf = lvl => { if (!FJ || !FJ.depts) return null; return FJ.depts.filter(d => (d.lvls || []).includes(lvl)); };
  let deptColor = new Map();
  function legendFor() {
    switch (S.cb) {
      case 'zone': return [[0x9E2B22, 'Tower floors (7-59)'], [0xB8613F, 'Podium floors (0-6)'], [0x8E857A, 'Basements'], [0xC6982F, CLIENT ? 'Podium block' : 'Podium block (Before outline)']];
      case 'source': return [[0x9E2B22, 'Exported from the drawing'], [0xE08A2E, 'Exported, approximate or not column-registered'], [0xD9B44A, 'Planned (Space Planner ring, not a drawing)']];
      case 'overhang': return [[0xCFC6B4, 'No overhang vs the floor below (≤ 1 sq m)'], [0xF0B27A, 'Some overhang'], [0xC0392B, '≥ 250 sq m'], [0x6B0A02, '≥ 500 sq m']];
      case 'check': return [[0x2F7D4A, 'Within the floor below and the drawn plot line'], [0xC6982F, 'Overhangs the floor below'], [0xC0392B, 'Outside the drawn plot line'], [0x8C8375, 'Unverified (approximate / not registered)']];
      case 'list': return FJ ? [[0x2F7D4A, 'All Before checklist rows pass'], [0xC6982F, 'Some unclear, none failing'], [0xC0392B, 'At least one failing row'], [0x8C8375, 'No checklist rows']] : [[0x8C8375, 'data/floors.json not loaded']];
      case 'dept': return FJ ? [...deptColor.entries()].slice(0, 40).map(([n, c]) => [c, n]).concat([[0xCFC6B4, 'No department in floors.json']]) : [[0x8C8375, 'data/floors.json not loaded']];
    }
    return [];
  }
  function colourFor(f, rev) {
    if (colOverride.has(f.lvl)) return colOverride.get(f.lvl);
    const e = O.floors[f.lvl].v[rev];
    switch (S.cb) {
      case 'zone': return f.lvl < 0 ? 0x8E857A : f.zone === 'podium' ? 0xB8613F : 0x9E2B22;
      case 'source': return e.kind === 'planned' ? 0xD9B44A : (e.approx || e.registered === false) ? 0xE08A2E : 0x9E2B22;
      case 'overhang': { const o = e.vsBelow ? e.vsBelow.overhangSqm || 0 : 0; if (o <= 1) return 0xCFC6B4; const c = new THREE.Color(0xF0B27A); if (o < 250) c.lerp(new THREE.Color(0xC0392B), o / 250); else c.set(0xC0392B).lerp(new THREE.Color(0x6B0A02), Math.min(1, (o - 250) / 250)); return c.getHex(); }
      case 'check': { if (e.approx || e.registered === false || (e.vsBelow && e.vsBelow.verified === false)) return 0x8C8375; if (e.vsPlot && e.vsPlot.outsideSqm > 1) return 0xC0392B; if (e.vsBelow && e.vsBelow.overhangSqm > 1) return 0xC6982F; return 0x2F7D4A; }
      case 'list': { const r = FJ && FJ.floors.find(x => x.lvl === f.lvl); if (!r || !r.counts) return 0x8C8375; const c = r.counts; return c.fail > 0 ? 0xC0392B : c.unclear > 0 ? 0xC6982F : c.pass > 0 ? 0x2F7D4A : 0x8C8375; }
      case 'dept': { const d = deptOf(f.lvl); return d && d.length ? deptColor.get(d[0].name) : 0xCFC6B4; }
    }
    return 0x9E2B22;
  }

  // ---------- visibility / display
  const HL_COL = { verified: 0x2F7D4A, unverified: 0xC6982F, fail: 0xC0392B, info: 0x1F5FA8 }, HOVER_EM = 0x4a3212;
  let hoverLvl = null;   // floor under the pointer (tinted, label shown)
  const hl = { items: [], opts: {}, objs: [], hov: [], hovObjs: [], skipped: [], dim: new Set(), pulse: 0 };   // highlight layer state (transient, never in the link)
  const boxLayers = new Map();   // named room-box layers (B3D.boxes), e.g. the Option 3 plan; B3D.highlight is the built-in layer 'hl'
  function shownSet() { const s = new Set(); if (S.selected != null) s.add(S.selected); for (const l of B3D.multi) s.add(l); return s; }
  function inRange(l) { return l >= Math.min(S.lo, S.hi) && l <= Math.max(S.lo, S.hi); }
  function applyDisplay() {
    const focus = shownSet(); for (const l of hl.dim) focus.add(l); const anyFocus = focus.size > 0, hlDim = hl.dim.size > 0;
    let idx = 0;
    for (const lvl of levels) {
      const f = F.get(lvl), rev = revOf(lvl), g = plateGeo(f, rev);
      let vis = inRange(lvl) && !aboveCut(lvl);   // the top-part cut is separate from the range slider
      if (S.fo === 'isolate' && anyFocus) vis = focus.has(lvl);
      const ceiling=slabCeiling();
      if(ceiling!=null && lvl>ceiling)vis=false; // temporary display cut, not serialized tcut
      if(B3D.atlasPane?.state().mode==='2d')vis=vis&&lvl===S.selected;
      f.group.visible = vis;
      f.group.position.z = f.zBottom + (vis ? idx * S.ex * 1000 : 0); if (vis) idx++;
      const m = f.meshes.plate, e = f.meshes.edges;
      if (g) { if (m.geometry !== g.g) { m.geometry = g.g; e.geometry = g.eg; } m.visible = true; const isSel = lvl === S.selected || B3D.multi.has(lvl); e.material = isSel ? selEdgeMat : edgeMat; e.visible = !!S.ed || isSel; }   // the selected floor is a box with a clear dark outline
      else { m.visible = false; e.visible = false; }
      if (f.meshes.ghost) f.meshes.ghost.visible = !g && !!S.ghost && rev !== 'before';
      const sel = focus.has(lvl), dim = ((S.fo === 'dim' || hlDim) && anyFocus && !sel);
      const c = new THREE.Color(colourFor(f, rev));
      if (dim) c.lerp(new THREE.Color(0xDDD6C6), .65);
      m.material.color.copy(c);
      m.material.emissive.set(sel ? (lvl === S.selected ? 0x5a2a08 : 0x3a1a05) : lvl === hoverLvl ? HOVER_EM : 0x000000);
      const op = dim ? 0.18 : sel ? 1 : S.op / 100;
      m.material.opacity = op; m.material.transparent = op < 1; m.material.depthWrite = op >= 1; m.material.wireframe = !!S.wf;
      if (f.meshes.podium) { const pm = f.meshes.podium; pm.visible = !!S.pod; pm.material.opacity = op; pm.material.transparent = op < 1; pm.material.depthWrite = op >= 1; pm.material.wireframe = !!S.wf; pm.material.emissive.set(sel ? 0x3a2a05 : 0); f.meshes.podiumEdges.visible = !!S.ed; }
      if (f.meshes.plan) { f.meshes.plan.material.opacity = planForced(lvl) ? 1 : (dim ? .25 : 1) * S.po / 100; f.meshes.plan.visible = planWanted(lvl); }
    }
    renderer.shadowMap.enabled = !!S.sh; sun.castShadow = !!S.sh;
    scene.background = new THREE.Color(S.bg === 'dark' ? 0x1E1C19 : 0xF1EADB);
    gndMat.color.set(S.bg === 'dark' ? 0x3a362f : 0xD9CDB0);
    document.body.classList.toggle('dark3d', S.bg === 'dark');
    if (grid) grid.visible = !!S.grid;
    setRootMatrix();
    applyClip();
    plotLine.visible = !!S.plot;
    drawLegend();
    requestRender();
    queuePlans();
    sync3jRanges();
    emit('visibility', { lo: S.lo, hi: S.hi, isolate: S.fo === 'isolate', focus: S.fo, explode: S.ex, opacity: S.op });
    writeHash();
  }
  B3D.applyDisplay = applyDisplay;

  // ---------- clipping (horizontal section + vertical planes)
  const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0), clipE = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0), clipN = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  function applyClip() {
    const planes = [];
    if (S.cut) { cutPlane.constant = S.cutz * S.st; planes.push(cutPlane); }
    if (S.clip) { clipN.constant = -((by1 - (S.czn / 100) * (by1 - by0)) - CY) / 1000; clipE.constant = ((bx0 + (S.cxe / 100) * (bx1 - bx0)) - CX) / 1000; planes.push(clipE, clipN); }
    renderer.clippingPlanes = planes;
  }

  // ---------- plot outline reference (drawn tower plot ring, LVL 0 sheet)
  const plotLine = new THREE.Group(); root.add(plotLine);
  const plotRing = O.plot && O.plot.tower && O.plot.tower.ring ? RING_CLEAN(O.plot.tower.ring) : null;
  if (plotRing) { const l = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(plotRing.map(p => new THREE.Vector3(p[0], p[1], 80))), new THREE.LineBasicMaterial({ color: 0x1F5FA8 })); plotLine.add(l); }
  if (O.plot && O.plot.podium) for (const pl of O.plot.podium.polylines || []) { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pl.pts.map(p => new THREE.Vector3(p[0], p[1], 80))), new THREE.LineDashedMaterial({ color: 0x1F5FA8, dashSize: 1500, gapSize: 900 })); l.computeLineDistances(); plotLine.add(l); }

  // ---------- plans on slabs (lazy, LRU texture cache)
  const planCache = new Map();   // key -> {tex, w, last}
  const rawCache = new Map();    // url -> Promise<string>
  const maxTex = renderer.capabilities.maxTextureSize || 4096, ANISO = renderer.capabilities.getMaxAnisotropy();
  const TEX = { low: [512, 1536], med: [1024, 3072], high: [1536, 4096] };
  const LAYERS = [
    ['w', 'Walls and facade'], ['p', 'Partitions, glazing, doors'], ['c', 'Columns and structure'], ['f', 'Furniture (seats are on these layers)'],
    ['t', 'Text and annotation'], ['r', 'Room names'], ['x', 'Revision mark-up (added / removed / red growth hatch)'], ['o', 'Grid axes, sheet and other layers'], ['m', 'Measuring lines (outer outline, 300 mm inner line)']
  ];
  function layerClass(name) {
    const n = name.replace(/&amp;/g, '&');
    if (/^(AFTER\d*-|FIX-)/i.test(n)) return 'x';
    if (/text|annotation|heading|dim/i.test(n)) return 't';
    if (/partition/i.test(n)) return 'p';
    if (/column|stru|beam/i.test(n)) return 'c';
    if (/wall|facade|building outline|perimeter|plaster|lift/i.test(n)) return 'w';
    if (/glass|door|mullion|fin|alu|window/i.test(n)) return 'p';
    if (/fur|vehicle|accessor|dwgshare|workplace|seat|chair|desk/i.test(n)) return 'f';
    return 'o';
  }
  const planUrl = (lvl, rev) => PLAN_FOLDER[rev] ? PLAN_FOLDER[rev] + 'LVL-' + lvl + '.svg' : typeof B3D.planFile === 'function' ? (B3D.planFile(lvl, rev) || null) : null;
  const planRev = lvl => { const r = revOf(lvl), f = F.get(lvl); return (f.plateRings[r] || (f.removed && f.podiumRing && S.pod && f.removedHad[r])) && planUrl(lvl, r) ? r : null; };   // removed building side: the plan shows on the podium side only   // planned rings and not-drawn floors have no plan drawing
  function planWanted(lvl) {
    if (CLIENT) return false;   // the release plan is loaded on demand from Plan + requirements
    if (planForced(lvl)) return !!planRev(lvl) && F.get(lvl).group.visible;
    if (S.pl === 'off' || !planRev(lvl)) return false;
    const f = F.get(lvl); if (!f.group.visible) return false;
    if (S.pl === 'all') return true;
    return shownSet().has(lvl);
  }
  function cropOf(f, rev) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; const rs = (f.plateRings[rev] || []).concat(f.podiumRing && S.pod ? [f.podiumRing] : []); for (const r of rs) for (const p of r) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); } const m = 1500; return [x0 - m, y0 - m, x1 + m, y1 + m]; }
  async function rasterPlan(url, crop, W, lvl, rev) {
    if (!rawCache.has(url)) {
      const p=fetch(url,rev===CLIENT_REV?{cache:'no-cache',redirect:'error',mode:'same-origin'}:{cache:'no-cache'}).then(async r=>{
        if(!r.ok)throw new Error('HTTP '+r.status);
        if(rev!==CLIENT_REV)return r.text();
        const {fileSha}=await import('./option3j-release.js'), bytes=await r.arrayBuffer();
        if(!is3jFile(lvl,url)||await fileSha(bytes)!==B3D.view3j?.model.floors[lvl]?.sha256)throw new Error('Unmatched drawing issue');
        return new TextDecoder().decode(bytes);
      });
      rawCache.set(url,p);p.catch(()=>rawCache.delete(url));if(rawCache.size>8)rawCache.delete(rawCache.keys().next().value);
    }
    let raw = await rawCache.get(url);
    raw = raw.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+="[^"]*"/gi, '');
    const names = new Set(); for (const m of raw.matchAll(/data-layer="([^"]*)"/g)) names.add(m[1]);
    let css = 'path,line,polyline,polygon,circle,ellipse{stroke-width:' + Math.max(1, W / 1500).toFixed(2) + 'px!important}#sheet-frame{display:none!important}';
    for (const n of names) if (!S.lay.includes(layerClass(n))) css += '[data-layer="' + n.replace(/["\\]/g, '\\$&').replace(/</g, '&lt;') + '"]{display:none!important}';   // n keeps its XML entities (&amp;): this CSS sits inside the SVG's XML
    if (!S.lay.includes('t')) css += 'text:not(#labels text){display:none!important}';
    if (!S.lay.includes('r')) css += '#labels{display:none!important}';
    if (!S.lay.includes('m')) css += '#outer-outline,#mid-outline,#inner-line{display:none!important}';
    if (!S.lay.includes('x')) css += '#fix-was,#fix-removed,#fix-changed,#fix-added,#fix-moved,#fix-dim,#fix-plate,#fix-plate-hatch,#retained-requirement-outlines{display:none!important}';
    const H = Math.max(2, Math.round(W * (crop[3] - crop[1]) / (crop[2] - crop[0])));
    const svg = raw.replace(/<svg\b[^>]*>/, tag => tag.replace(/\s(viewBox|width|height|preserveAspectRatio)="[^"]*"/g, '').replace('<svg', '<svg viewBox="' + [crop[0], crop[1], crop[2] - crop[0], crop[3] - crop[1]].join(' ') + '" width="' + W + '" height="' + H + '" preserveAspectRatio="none"') + '<style>' + css + '</style>');
    const u = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = new Image(); img.decoding = 'async'; img.src = u;
      await new Promise((ok, bad) => { img.onload = ok; img.onerror = () => bad(new Error('plan SVG could not be drawn')); });
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const cx = cv.getContext('2d');
      cx.fillStyle = '#FBF7EE'; cx.fillRect(0, 0, W, H); cx.drawImage(img, 0, 0, W, H); return cv;
    } finally { URL.revokeObjectURL(u); }
  }
  let planJob = 0, planBusy = false;
  function planKey(lvl, rev, W) { return lvl + '|' + rev + '|' + (PLAN_FOLDER[rev] ? '' : planUrl(lvl, rev) || '') + '|' + W + '|' + S.lay + '|' + (S.pod ? 1 : 0); }
  function queuePlans() { planJob++; if (!planBusy) runPlans(); }
  async function runPlans() {
    planBusy = true;
    try {
      while (true) {
        const job = planJob;
        const want = levels.filter(planWanted);
        // nearest to the selected floor first
        const c = S.selected != null ? S.selected : Math.max(S.lo, S.hi);
        want.sort((a, b) => Math.abs(a - c) - Math.abs(b - c));
        for (const f of F.values()) if (f.meshes.plan && !want.includes(f.lvl)) f.meshes.plan.visible = false;
        let did = false;
        for (const lvl of want) {
          if (job !== planJob) break;
          const f = F.get(lvl), rev = planRev(lvl), big = shownSet().has(lvl) && (S.pl !== 'all' || shownSet().size < 4);
          const W = Math.min(maxTex, TEX[S.q][big ? 1 : 0]), key = planKey(lvl, rev, W);
          if (f.planKey === key && f.meshes.plan) { f.meshes.plan.visible = true; continue; }
          let ent = planCache.get(key);
          if (!ent) {
            status('Drawing the ' + (VER[rev] ? VER[rev].label : rev) + ' plan of ' + fl(lvl) + ' on its slab…');
            try {
              const crop = cropOf(f, rev), cv = await rasterPlan(planUrl(lvl, rev), crop, W, lvl, rev);
              const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = ANISO; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
              ent = { tex, crop, last: 0 }; planCache.set(key, ent);
            } catch (e) { status('Plan of ' + fl(lvl) + ' could not be drawn: ' + e.message); f.planErr = e.message; continue; }
          }
          ent.last = performance.now();
          setPlanMesh(f, rev, ent, key); did = true;
          requestRender();
          await new Promise(r => setTimeout(r, 0));
        }
        // evict
        const keep = MOBILE ? 10 : 40;
        if (planCache.size > keep) { const inUse = new Set([...F.values()].map(f => f.planKey)); [...planCache.entries()].filter(([k]) => !inUse.has(k)).sort((a, b) => a[1].last - b[1].last).slice(0, planCache.size - keep).forEach(([k, e]) => { e.tex.dispose(); planCache.delete(k); }); }
        if (job === planJob) break;
      }
    } finally { planBusy = false; status(''); }
  }
  function setPlanMesh(f, rev, ent, key) {
    if (f.meshes.plan) { f.group.remove(f.meshes.plan); f.meshes.plan.geometry.dispose(); f.meshes.plan.material.dispose(); }
    const rs = (f.plateRings[rev] || []).concat(f.podiumRing && S.pod ? [f.podiumRing] : []);
    const g = new THREE.ShapeGeometry(rs.map(shapeOf)); const pos = g.attributes.position, uv = new Float32Array(pos.count * 2), cr = ent.crop;
    for (let i = 0; i < pos.count; i++) { uv[2 * i] = (pos.getX(i) - cr[0]) / (cr[2] - cr[0]); uv[2 * i + 1] = 1 - (pos.getY(i) - cr[1]) / (cr[3] - cr[1]); }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: ent.tex, transparent: true, toneMapped: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.position.z = f.slabMm + 60; m.renderOrder = 3; m.userData = { lvl: f.lvl, kind: 'plan', rev };
    m.material.opacity = planForced(f.lvl) ? 1 : S.po / 100; f.group.add(m); f.meshes.plan = m; f.planKey = key; f.planErr = null;
  }

  // ---------- camera + controls
  for (const mm of ['setPointerCapture', 'releasePointerCapture']) { const o = canvas[mm].bind(canvas); canvas[mm] = id => { try { o(id); } catch (_) { } }; }
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = .08; controls.minDistance = 3; controls.maxDistance = 3000; controls.maxPolarAngle = Math.PI * 0.95;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  B3D.controls = controls;
  let tween = null;
  function fitAspect() { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, S.q === 'low' ? 1 : S.q === 'med' ? 1.5 : 2)); renderer.setSize(w, h, false); persp.aspect = w / h; persp.updateProjectionMatrix(); syncOrtho(camera !== ortho); requestRender(); }
  function syncOrtho(fromPersp = true) { const w = stage.clientWidth || 1, h = stage.clientHeight || 1, d = persp.position.distanceTo(controls.target), hh = (!fromPersp && ortho.top > 0) ? ortho.top : d * Math.tan(persp.fov * Math.PI / 360); /* a resize while orthographic keeps the frustum height */ ortho.left = -hh * w / h; ortho.right = hh * w / h; ortho.top = hh; ortho.bottom = -hh; ortho.updateProjectionMatrix(); }
  function setOrtho(on) {
    const want = on ? ortho : persp; if (want === camera) return;
    if (on) { persp.position.copy(camera.position); ortho.position.copy(persp.position); ortho.zoom = 1; syncOrtho(); ortho.quaternion.copy(persp.quaternion); }
    else { const d = ortho.position.distanceTo(controls.target) / (ortho.zoom || 1); persp.position.copy(controls.target).add(ortho.position.clone().sub(controls.target).setLength(d)); }
    camera = want; controls.object = camera; controls.update(); requestRender();
  }
  function visibleBox(onlyFocus) {
    const b = new THREE.Box3(), focus = shownSet();
    root.updateMatrixWorld(true);
    for (const f of F.values()) { if (!f.group.visible) continue; if (onlyFocus && !focus.has(f.lvl)) continue; for (const k of ['plate', 'podium', 'ghost']) { const m = f.meshes[k]; if (m && m.visible && m.geometry.attributes.position) b.expandByObject(m); } }
    if (!onlyFocus && B3D.roads3j?.group.visible) b.union(B3D.roads3j.worldBounds());
    if (b.isEmpty()) b.setFromCenterAndSize(new THREE.Vector3(0, 140, 0), new THREE.Vector3(80, 280, 80));
    return b;
  }
  // camera distance that makes the 8 corners of `box`, seen from `dir`, fill the viewport (binary search on a scratch camera)
  const fitCam = new THREE.PerspectiveCamera();
  function fitDistance(dir, box, c) {
    const w = stage.clientWidth || 1, h = stage.clientHeight || 1;
    fitCam.fov = persp.fov; fitCam.aspect = w / h; fitCam.near = 0.5; fitCam.far = 1e5; fitCam.updateProjectionMatrix();
    const pts = []; for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) pts.push(new THREE.Vector3(x, y, z));
    // margins: top buttons ~52 px, bottom HUD ~70 px, sides 16 px (as NDC limits)
    let topPad = 52; const vb = stage.querySelector('.views'); if (vb && vb.offsetHeight) topPad = Math.max(52, vb.offsetTop + vb.offsetHeight + 10);   // below the top-bar buttons (two rows on phones)
    const xl = 1 - 2 * 16 / w, yt = 1 - 2 * topPad / h, yb = -(1 - 2 * Math.min(70, h * .12) / h);
    const nd = dir.clone().normalize(); const up = Math.abs(nd.y) > 0.99 ? new THREE.Vector3(0, 0, -1) : new THREE.Vector3(0, 1, 0);
    const fits = d => { fitCam.position.copy(c).addScaledVector(nd, d); fitCam.up.copy(up); fitCam.lookAt(c); fitCam.updateMatrixWorld(); for (const p of pts) { const q = p.clone().project(fitCam); if (q.z > 1 || q.z < -1 || Math.abs(q.x) > xl || q.y > yt || q.y < yb) return false; } return true; };
    let lo = 1, hi = 4000; for (let i = 0; i < 28; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    return hi;
  }
  function viewTo(dir, box, up) {
    const c = box.getCenter(new THREE.Vector3());
    const d = fitDistance(dir, box, c);
    const p = c.clone().add(dir.clone().normalize().multiplyScalar(d));
    tween = { t0: performance.now(), d: 650, p0: camera.position.clone(), q0: controls.target.clone(), p1: p, q1: c };
    if (camera === ortho) { ortho.zoom = 1; const hh = d * Math.tan(persp.fov * Math.PI / 360); const w = stage.clientWidth || 1, h = stage.clientHeight || 1; ortho.left = -hh * w / h; ortho.right = hh * w / h; ortho.top = hh; ortho.bottom = -hh; ortho.updateProjectionMatrix(); }
    requestRender();
  }
  const DIRS = { iso: new THREE.Vector3(0.75, 0.62, 0.9), top: new THREE.Vector3(0, 1, 0.0001), N: new THREE.Vector3(0, 0.25, -1), S: new THREE.Vector3(0, 0.25, 1), E: new THREE.Vector3(1, 0.25, 0), W: new THREE.Vector3(-1, 0.25, 0) };
  function goView(n, onlyFocus) { viewTo(DIRS[n] || DIRS.iso, visibleBox(onlyFocus)); }
  B3D.goView = goView;
  controls.addEventListener('start', () => { tween = null; });
  controls.addEventListener('change', () => { needs = true; });
  controls.addEventListener('end', () => { saveCam(); });
  function saveCam() { const p = camera.position, t = controls.target; S.cam = [p.x, p.y, p.z, t.x, t.y, t.z].map(v => v.toFixed(1)).join(',') + (camera === ortho ? ',' + ortho.zoom.toFixed(3) : ''); writeHash(); }
  function restoreCam() { const a = String(S.cam || '').split(',').map(Number); if (a.length >= 6 && a.slice(0, 6).every(isFinite)) { camera.position.set(a[0], a[1], a[2]); controls.target.set(a[3], a[4], a[5]); if (camera === ortho) { persp.position.copy(camera.position); syncOrtho(); ortho.zoom = isFinite(a[6]) ? a[6] : 1; ortho.updateProjectionMatrix(); } controls.update(); return true; } return false; }

  // ---------- render loop (on demand)
  let needs = true;
  function requestRender() { needs = true; }
  B3D.requestRender = requestRender;
  const overlay = $('ovl'), tip = $('tip');
  renderer.setAnimationLoop(() => {
    if (tween) { const k = Math.min(1, (performance.now() - tween.t0) / tween.d), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; camera.position.lerpVectors(tween.p0, tween.p1, e); controls.target.lerpVectors(tween.q0, tween.q1, e); if (k >= 1) { tween = null; saveCam(); } needs = true; }
    controls.autoRotate = !!S.ar; if (S.ar) needs = true;
    if (hl.pulse) { const k = (performance.now() - hl.pulse) / 1500; for (const e of hl.objs) { const m = e.g.children[0]; m.material.opacity = k >= 1 ? m.userData.base : m.userData.base + 0.4 * Math.abs(Math.sin(k * Math.PI * 3)) * (1 - k); } if (k >= 1) hl.pulse = 0; needs = true; }   // pulse on set
    const moved = controls.update();
    if (!(needs || moved)) return;
    needs = false;
    labelPass();
    renderer.render(scene, camera);
    for (const o of hiddenNow) o.visible = true;   // label hiding lasts for this frame only: modules keep their own visibility
    hiddenNow.length = 0;
    drawOverlays();
  });

  // ---------- labels: one toggle per group + declutter (nearest to the camera wins; the selected / hovered floor always shows)
  const hiddenNow = []; let floorLabels = []; let labelStats = { shown: 0, hidden: 0 };
  // label registry: modules register their sprites (or a parent object) so the declutter knows their priority; 0 = always shown, 1 = normal, 2 = low
  const regMap = new WeakMap();
  function regOf(o) { for (let p = o; p; p = p.parent) { const r = regMap.get(p); if (r) return r; } return null; }
  B3D.labels = {
    register(obj, o = {}) { if (!obj) return () => { }; regMap.set(obj, { priority: o.priority == null ? 1 : Math.max(0, +o.priority || 0), group: o.group || null }); requestRender(); return () => B3D.labels.unregister(obj); },
    unregister(obj) { if (obj) regMap.delete(obj); requestRender(); },
    stats: () => Object.assign({}, labelStats)
  };
  // ---------- highlight layer (B3D.highlight): translucent rooms on a floor's slab top, drawn for other modules (e.g. the floor panel)
  const okRing = r => Array.isArray(r) && r.length >= 3 && r.every(p => Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]));
  function hlDispose(list) { for (const e of list) { e.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); if (e.g.parent) e.g.parent.remove(e.g); } list.length = 0; }
  // accepted shapes: set([item, ...]) or set({ rooms: [item, ...] }); item = { lvl, rings: [[[x,y],...],...] } or { lvl, ring: [[x,y],...] }
  const hlItems = x => { const a = Array.isArray(x) ? x : x && Array.isArray(x.rooms) ? x.rooms : []; return a.map(it => it && !Array.isArray(it.rings) && Array.isArray(it.ring) ? Object.assign({}, it, { rings: [it.ring] }) : it); };
  // a box is as high as BOX_TOP (90 %) of the floor-to-floor height, like the checklist pane's boxes. base 'slab' (default): it stands on the slab top (150 mm above it);
  // base 'floor': it starts at the floor level (rooms of an extension prism outside the tower, where there is no slab block)
  const boxZ = (f, base) => base === 'floor' ? 30 : f.slabMm + 150;
  const boxH = (f, base) => Math.max(1200, (f.f2fShown || f.f2fM || 3.8) * 1000 * HLS.BOX_TOP - boxZ(f, base));
  const toHex = c => { try { return '#' + new THREE.Color(c).getHexString(); } catch (e) { return null; } };
  function hlBuild(items, defState, out, skipped, layer) {
    const lvls = new Set(items.map(it => it && +it.lvl)), many = lvls.size > 1;   // rooms on several floors: every label starts with its floor
    layer = layer || 'hl';
    for (const it of items) {
      const f = it && F.get(+it.lvl); const rings = it && Array.isArray(it.rings) ? it.rings.filter(okRing).map(RING_CLEAN).filter(r => r.length >= 3) : [];
      if (!f) { skipped.push({ item: it, reason: 'unknown level' }); continue; }
      if (!rings.length) { skipped.push({ item: it, reason: 'no ring with 3 or more [x, y] points' }); continue; }
      const state = HLS.STATE[it.state] ? it.state : defState;
      const src = it.color != null ? (HLS.parseColor(it.color) || toHex(it.color)) : toHex(HL_COL[it.status] != null ? HL_COL[it.status] : HL_COL.info);
      const cc = HLS.colors(THREE, state === 'unselected' ? (HLS.parseColor(it.neutral) || HLS.NEUTRAL) : src), mats = HLS.materials(THREE, cc, state);
      const geo = new THREE.ExtrudeGeometry(rings.map(shapeOf), { depth: 1, bevelEnabled: false });   // unit-high prism; the group's scale.z gives the height
      const g = new THREE.Group(); g.name = 'b3d-highlight'; g.userData = { lvl: f.lvl, hl: true, pick: false, kind: 'highlight', layer };
      const vol = new THREE.Mesh(geo, mats.vmat); vol.userData = { lvl: f.lvl, pick: false, base: mats.vmat.opacity, vol: true }; vol.renderOrder = state === 'unselected' ? 5 : 6; g.add(vol);
      const ed = new THREE.LineSegments(new THREE.EdgesGeometry(geo, HLS.EDGE_ANGLE), mats.emat); ed.userData = { lvl: f.lvl, pick: false }; ed.renderOrder = state === 'unselected' ? 5 : 7; g.add(ed);
      const base = it.base === 'floor' ? 'floor' : 'slab'; g.position.z = boxZ(f, base); g.scale.z = boxH(f, base); f.group.add(g);
      let big = rings[0], ba = 0; for (const r of rings) { const a = ringArea(r); if (a > ba) { ba = a; big = r; } }
      let cx = 0, cy = 0, a2 = 0; for (let i = 0; i < big.length; i++) { const p = big[i], q = big[(i + 1) % big.length], k = p[0] * q[1] - q[0] * p[1]; a2 += k; cx += (p[0] + q[0]) * k; cy += (p[1] + q[1]) * k; }
      const c = Math.abs(a2) > 1e-6 ? [cx / (3 * a2), cy / (3 * a2)] : big[0];
      const label = it.label ? String(it.label) : '';
      const text = defState === 'preview' ? '' : layer === 'hl' ? (many ? fl(f.lvl) + (label ? ' · ' + label : '') : label) : (it.showLabel && label ? label : '');
      const e = { g, f, c, item: it, layer, base, vol, mats, state, text, color: cc.hex, fg: cc.text, bd: '#' + cc.border.getHexString() }; vol.userData.entry = e;
      out.push(e);
    }
  }
  function hlLabels() { const r = []; for (const e of allBox()) { if (!e.text || !e.f.group.visible) continue; r.push({ p: new THREE.Vector3(e.c[0], e.c[1], boxZ(e.f, e.base) + boxH(e.f, e.base)).applyMatrix4(e.f.group.matrixWorld), text: e.text, color: e.color, fg: e.fg, bd: e.bd }); } return r; }
  function hlFit() {
    const b = new THREE.Box3(); root.updateMatrixWorld(true);
    for (const e of hl.objs) if (e.f.group.visible) b.expandByObject(e.g);
    if (b.isEmpty()) return false; b.expandByScalar(4); const dir = (tween ? tween.p1 : camera.position).clone().sub(tween ? tween.q1 : controls.target); viewTo(dir.lengthSq() > 1e-6 ? dir : DIRS.iso, b); return true;   // same viewing angle and projection: only target and distance / zoom move
  }
  B3D.highlight = {
    set(items, opts = {}) {
      hlDispose(hl.objs); hl.skipped = []; hl.items = hlItems(items); hl.opts = Object.assign({}, opts && !Array.isArray(items) && items && items.fit != null && opts.fit == null ? { fit: items.fit } : {}, opts);
      hlBuild(hl.items, 'selected', hl.objs, hl.skipped, 'hl');
      const wasDim = hl.dim.size; hl.dim = new Set(opts.fit ? hl.objs.map(e => e.f.lvl) : []);
      hl.pulse = hl.objs.length ? performance.now() : 0;
      if (wasDim || hl.dim.size) applyDisplay(); else requestRender();
      if (opts.fit) hlFit();
      emit('highlight', { count: hl.objs.length });
      return { drawn: hl.objs.length, skipped: hl.skipped.slice() };
    },
    clear() { const wasDim = hl.dim.size; hlDispose(hl.objs); hlDispose(hl.hovObjs); hl.items = []; hl.hov = []; hl.opts = {}; hl.skipped = []; hl.dim = new Set(); hl.pulse = 0; if (wasDim) applyDisplay(); else requestRender(); emit('highlight', { count: 0 }); },
    fit: () => hlFit(),
    hover(items) { hlDispose(hl.hovObjs); hl.hov = hlItems(items); hlBuild(hl.hov, 'preview', hl.hovObjs, [], 'hl'); requestRender(); },
    clearHover() { hlDispose(hl.hovObjs); hl.hov = []; requestRender(); },
    getState: () => ({ items: hl.items.slice(), opts: Object.assign({}, hl.opts), drawn: hl.objs.length, skipped: hl.skipped.slice(), hover: hl.hovObjs.length, hiddenLvls: [...new Set(hl.objs.filter(e => !e.f.group.visible).map(e => e.f.lvl))], dimmed: hl.dim.size > 0 })
  };
  // ---------- B3D.boxes: named layers of room boxes in the same style / click rule as B3D.highlight (contract v1.11)
  const allBox = () => { const a = hl.objs.slice(); for (const L of boxLayers.values()) for (const e of L.objs) a.push(e); return a; };
  function boxRelayout() { for (const e of allBox().concat(hl.hovObjs)) { e.g.position.z = boxZ(e.f, e.base); e.g.scale.z = boxH(e.f, e.base); } }   // heights / slab thickness changed
  function pickBox(ev) {
    const list = []; for (const e of allBox()) if (e.f.group.visible && e.g.visible) list.push(e.vol); if (!list.length) return null;
    const r = canvas.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(list, false).filter(h => !renderer.clippingPlanes.some(p => p.distanceToPoint(h.point) < 0))[0];
    return hit && hit.object.userData.entry ? { e: hit.object.userData.entry, distance: hit.distance, point: hit.point } : null;
  }
  const layerOf = e => e.layer === 'hl' ? null : boxLayers.get(e.layer);
  const boxFloorSelect = e => { const L = layerOf(e); return !L || L.opts.selectFloor !== false; };   // a box of the built-in highlight layer still selects its floor on click
  let boxHov = null;
  function setBoxHover(en) { if (en === boxHov) return; if (boxHov) HLS.setState(boxHov.mats, boxHov.state); boxHov = en; if (en && en.state === 'selected') HLS.setState(en.mats, 'hover'); requestRender(); }
  function boxTip(en) { const L = layerOf(en); return L && L.opts.tip ? L.opts.tip(en.item, en.f.lvl) : HLS.tipText(en.f.lvl, en.item.label); }
  function fitEntries(list) {
    const b = new THREE.Box3(); root.updateMatrixWorld(true); for (const e of list) if (e.f.group.visible) b.expandByObject(e.g);
    if (b.isEmpty()) return false; b.expandByScalar(4); const dir = (tween ? tween.p1 : camera.position).clone().sub(tween ? tween.q1 : controls.target); viewTo(dir.lengthSq() > 1e-6 ? dir : DIRS.iso, b); return true;   // keeps the viewing angle and projection
  }
  B3D.boxes = {
    // layer(id, { selectFloor: false, tip: (item, lvl) => text }) -> { set(items, { state }), update(fn), clear(), fit(filter), entries() }
    // item = { lvl, ring | rings, label, color?, status?, state?: 'selected' | 'unselected', showLabel?, id?, ... }; rings in registered plan mm, like B3D.highlight
    layer(id, opts = {}) {
      if (!id || id === 'hl') throw new Error("B3D.boxes.layer: pick an id other than 'hl'");
      let L = boxLayers.get(id); if (!L) { L = { id, objs: [], items: [], skipped: [], opts: { selectFloor: false } }; boxLayers.set(id, L); } Object.assign(L.opts, opts);
      return {
        id,
        set(items, o = {}) { hlDispose(L.objs); L.skipped = []; L.items = hlItems(items); hlBuild(L.items, o.state || 'selected', L.objs, L.skipped, id); requestRender(); return { drawn: L.objs.length, skipped: L.skipped.slice() }; },
        // restyle every box in place (no rebuild): fn(item) -> { state, color?, showLabel? }
        update(fn) { for (const e of L.objs) { const r = fn(e.item) || {}, st = HLS.STATE[r.state] ? r.state : 'selected', cc = HLS.colors(THREE, st === 'unselected' ? (HLS.parseColor(r.neutral != null ? r.neutral : e.item.neutral) || HLS.NEUTRAL) : (r.color != null ? (HLS.parseColor(r.color) || toHex(r.color)) : (e.item.color != null ? (HLS.parseColor(e.item.color) || toHex(e.item.color)) : HLS.GOLD)));
          e.mats.vmat.color.copy(cc.vol); e.mats.emat.color.copy(cc.edge); e.state = st; HLS.setState(e.mats, e === boxHov && st === 'selected' ? 'hover' : st); e.vol.userData.base = HLS.STATE[st].vol; e.vol.renderOrder = st === 'unselected' ? 5 : 6; e.g.children[1].renderOrder = st === 'unselected' ? 5 : 7;
          e.text = r.showLabel && e.item.label ? String(e.item.label) : ''; e.color = cc.hex; e.fg = cc.text; e.bd = '#' + cc.border.getHexString(); } requestRender(); },
        clear() { if (boxHov && boxHov.layer === id) boxHov = null; hlDispose(L.objs); L.items = []; L.skipped = []; requestRender(); },
        fit(filter) { return fitEntries(L.objs.filter(e => !filter || filter(e.item))); },
        entries: () => L.objs.slice(), count: () => L.objs.length, skipped: () => L.skipped.slice()
      };
    },
    layers: () => [...boxLayers.keys()],
    // the same click as the checklist pane's onPick: B3D.on('boxpick', ({ layer, lvl, floor, label, item, rectIndex, event }) => ...)
    hovered: () => boxHov ? { layer: boxHov.layer, lvl: boxHov.f.lvl, item: boxHov.item } : null
  };
  const LGROUP_OF_NAME = n => n.startsWith('b3d-compare') ? 'lcm' : (n === 'openspace' || n.startsWith('os-') || n.startsWith('rhino-') || n.startsWith('b3d-openspace')) ? 'los' : (n.startsWith('b3d-context') || n.startsWith('ctx-')) ? 'lcx' : null;
  const LGROUP_KEY = { compare: 'lcm', openspace: 'los', context: 'lcx', floor: 'lbl' };
  function spriteGroup(o) { for (let p = o; p; p = p.parent) { const ug = p.userData && p.userData.labelGroup; if (ug && LGROUP_KEY[ug]) return LGROUP_KEY[ug]; const g = LGROUP_OF_NAME(p.name || ''); if (g) return g; } return null; }
  function spriteLvl(o) { for (let p = o; p; p = p.parent) { const u = p.userData || {}; if (u.lvl != null && u.lvl !== 'ground') return +u.lvl; if (Array.isArray(u.anchor) && typeof u.anchor[2] === 'number') return u.anchor[2]; } return null; }
  const tv = new THREE.Vector3(), ts = new THREE.Vector3(), tvv = new THREE.Vector3();
  function labelPass() {
    scene.updateMatrixWorld(); camera.updateMatrixWorld();
    const W = stage.clientWidth || 1, H = stage.clientHeight || 1, P = camera.projectionMatrix.elements, isP = camera === persp;
    const focus = shownSet(); if (hoverLvl != null) focus.add(hoverLvl);
    const cands = [];
    if (cutLvl() != null) { const cl = cutLvl(); const walk = o => { for (const c of o.children) { if (!c.visible) continue; const u = c.userData || {}; const l = typeof u.lvl === 'number' ? u.lvl : (Array.isArray(u.anchor) && typeof u.anchor[2] === 'number') ? u.anchor[2] : null; if (l != null && l > cl && !(c.parent === root && F.has(l) && F.get(l).group === c)) { c.visible = false; hiddenNow.push(c); continue; } walk(c); } }; walk(scene); }   // module objects tagged with a floor above the cut (e.g. compare chips) hide with that floor
    scene.traverseVisible(o => {
      if (!o.isSprite) return; const reg = regOf(o); const g = reg && reg.group ? (LGROUP_KEY[reg.group] || null) : spriteGroup(o); if (!g && !reg) return;   // sprites of unknown origin are left alone
      if (g && !S[g]) { o.visible = false; hiddenNow.push(o); return; }
      o.getWorldPosition(tv); tvv.copy(tv).applyMatrix4(camera.matrixWorldInverse); const depth = -tvv.z; if (isP && depth <= 0) return;
      ts.setFromMatrixScale(o.matrixWorld); const k = (o.material.sizeAttenuation !== false && isP) ? 1 / depth : 1;
      const w = Math.abs(ts.x * P[0] * k * W / 2), h = Math.abs(ts.y * P[5] * k * H / 2);
      tv.project(camera); const cx = (tv.x * .5 + .5) * W, cy = (-tv.y * .5 + .5) * H;
      if (cx + w < 0 || cx - w > W || cy + h < 0 || cy - h > H) return;
      const ce = o.center; const pri = focus.has(spriteLvl(o)) ? 0 : reg && reg.priority != null ? reg.priority : 1;
      cands.push({ o, x: cx - w * ce.x, y: cy - h * (1 - ce.y), w, h, depth, pri });
    });
    // highlighted rooms (B3D.highlight): one DOM label per item, above every module label, hideable among themselves
    for (const hd of hlLabels()) { const s = project(hd.p); if (!s.ok || renderer.clippingPlanes.some(p => p.distanceToPoint(hd.p) < 0)) continue; const w = hd.text.length * 6.2 + 10; const x = s.x - w / 2, y = s.y - 7; if (x + w < 0 || x > W || y + 15 < 0 || y > H) continue; cands.push({ dom: true, text: hd.text, cls: 'hl', color: hd.color, fg: hd.fg, bd: hd.bd, x, y, w, h: 15, depth: camera.position.distanceTo(hd.p), pri: 0.5 }); }
    // N / E / S / W ground letters on the real compass (data/site/north.json: north 49.45 deg clockwise from sheet-up, so sheet-up = NW);
    // without north.json the letters say 'sheet up / right / down / left'. Lowest priority: they give way to every other label
    if (S.nesw) {
      const b = { x0: (bx0 - CX) / 1000 - 30, x1: (bx1 - CX) / 1000 + 30, z0: (by0 - CY) / 1000 - 30, z1: (by1 - CY) / 1000 + 30 }, cxw = (b.x0 + b.x1) / 2, czw = (b.z0 + b.z1) / 2;
      const R = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2;
      const pts = NORTH != null ? [['N', 0], ['E', 90], ['S', 180], ['W', 270]].map(([t, a]) => { const v = northVec(a); return [t, cxw + v.x * R, czw + v.z * R]; })
        : [['sheet up', cxw, b.z0], ['sheet down', cxw, b.z1], ['sheet right', b.x1, czw], ['sheet left', b.x0, czw]];
      for (const [t, x, z] of pts) { const wp = new THREE.Vector3(x, 0.5, z), s = project(wp), w = t.length > 1 ? t.length * 8 + 12 : 22; if (s.ok) cands.push({ dom: true, text: t, cls: 'nesw', x: s.x - w / 2, y: s.y - 10, w, h: 22, depth: camera.position.distanceTo(wp), pri: 2 }); }
    }
    if (S.lbl) {
      // looking straight down, every floor's label lands on the same plan: show only the selected / hovered floors and the top visible floor
      const down = camera.getWorldDirection(tvv).y < -0.95; const topVis = down ? Math.max(...levels.filter(l => F.get(l).group.visible)) : null;
      for (const l of levels) {
        const f = F.get(l); if (!f.group.visible) continue; if (down && l !== topVis && !focus.has(l)) continue; const rs = f.plateRings[revOf(l)] || f.plateRings.before; if (!rs) continue;
        // left / right edge of this floor as seen from the camera (screen x of every outline point at mid-slab)
        let L = null, R = null; const mw = f.group.matrixWorld;
        for (const r of rs) for (const p of r) { const q = project(tvv.set(p[0], p[1], f.slabMm / 2).applyMatrix4(mw)); if (!q.ok) continue; if (!L || q.x < L.x) L = q; if (!R || q.x > R.x) R = q; }
        if (!L) continue;
        const hasNote = notesFor(l, revOf(l)).length > 0;
        const text = (l === S.selected ? '▶ ' : '') + fl(l) + (f.plateRings[revOf(l)] ? '' : ' · not drawn') + (hasNote ? ' ⓘ' : '');
        const w = text.length * 6.4 + 10, hh = 15;
        const left = { x: L.x - w - 8, y: L.y - 7 }, right = { x: R.x + 8, y: R.y - 7 };
        const alts = S.fls === 'right' ? [right] : S.fls === 'left' ? [left] : [left, right];
        const inView = a => a.x + w > 0 && a.x < W && a.y + hh > 0 && a.y < H; const av = alts.filter(inView); if (!av.length) continue;
        const wp = new THREE.Vector3(0, 0, f.slabMm / 2).applyMatrix4(mw);
        if (renderer.clippingPlanes.some(p => p.distanceToPoint(wp) < 0)) continue;
        cands.push({ floor: true, lvl: l, note: hasNote, text, cls: (focus.has(l) ? 'sel' : '') + (hasNote ? ' note' : ''), alts: av, x: av[0].x, y: av[0].y, w, h: hh, depth: camera.position.distanceTo(wp), pri: focus.has(l) ? 0 : 1 });
      }
    }
    cands.sort((a, b) => a.pri - b.pri || (a.floor ? 1 : 0) - (b.floor ? 1 : 0) || a.depth - b.depth);   // module labels first, then floor numbers take the free side
    // the stage's own buttons (top bar, Options, compass, cut badge) count as placed labels, so no label is drawn under them
    const placed = [], sr = stage.getBoundingClientRect(); floorLabels = []; let hid = 0;
    for (const b of stage.querySelectorAll('.views button, #pToggle, #compass, #cutBadge')) { if (!b.offsetParent) continue; const r = b.getBoundingClientRect(); if (r.width) placed.push({ ui: true, x: r.left - sr.left, y: r.top - sr.top, w: r.width, h: r.height }); }
    for (const c of cands) {
      const hitL = (x, y) => placed.find(p => x < p.x + p.w + 2 && x + c.w + 2 > p.x && y < p.y + p.h + 2 && y + c.h + 2 > p.y), hits = (x, y) => !!hitL(x, y);
      let ok = true;
      if (c.alts) {
        // floor numbers: the preferred side (left) unless it covers a module / highlight label, then the other side; never flip just to dodge another floor number
        let pick = null; for (const a of c.alts) { const h = hitL(a.x, a.y); if (!h) { pick = a; break; } if (h.floor) break; }
        if (pick) { c.x = pick.x; c.y = pick.y; } else if (S.dcl && c.pri) ok = false; else { c.x = c.alts[0].x; c.y = c.alts[0].y; }
      }
      else if (S.dcl && c.pri && hits(c.x, c.y)) ok = false;
      if (ok) { placed.push(c); if (c.floor || c.dom) floorLabels.push(c); }
      else { hid++; if (c.o) { c.o.visible = false; hiddenNow.push(c.o); } }
    }
    const nShown = placed.filter(q => !q.ui).length; if (labelStats.hidden !== hid || labelStats.shown !== nShown) { labelStats = { shown: nShown, hidden: hid }; const e = $('lblInfo'); if (e) e.textContent = nShown + ' labels shown' + (hid ? ', ' + hid + ' hidden because they would overlap (hover or select a floor to see its labels)' : '') + '.'; }
  }

  // ---------- overlays: floor labels, N/E/S/W, compass, scale bar, measure label
  const v3 = new THREE.Vector3();
  function project(v) { v3.copy(v).project(camera); return { x: (v3.x * .5 + .5) * stage.clientWidth, y: (-v3.y * .5 + .5) * stage.clientHeight, ok: v3.z < 1 && v3.z > -1 }; }
  const labelPool = [];
  function drawOverlays() {
    root.updateMatrixWorld();
    let n = 0;
    const put = (txt, x, y, cls, lvl) => { let s = labelPool[n]; if (!s) { s = document.createElement('span'); overlay.appendChild(s); labelPool[n] = s; } s.className = 'ol ' + (cls || ''); s.textContent = txt; if (lvl != null) s.dataset.l = lvl; else delete s.dataset.l; if (/note/.test(cls || '')) s.title = 'This floor has a note: click to open it'; else s.removeAttribute('title'); s.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)'; s.style.display = ''; n++; };
    for (const c of floorLabels) { put(c.text, c.x, c.y, c.cls, c.note ? c.lvl : null); labelPool[n - 1].style.setProperty('--hlc', c.color || ''); labelPool[n - 1].style.setProperty('--hlfg', c.fg || ''); labelPool[n - 1].style.setProperty('--hlbd', c.bd || ''); }   // floor numbers, highlight labels and N/E/S/W: placed in labelPass (declutter with the module sprites)
    if (meas.label && meas.mid) { const s = project(meas.mid); if (s.ok) put(meas.label, s.x + 6, s.y - 22, 'meas'); }
    for (let i = n; i < labelPool.length; i++) labelPool[i].style.display = 'none';
    // compass: screen direction of grid north (data/site/north.json); hidden until north is known, never sheet-up labelled N
    const comp = $('compass'); comp.style.display = S.comp && NORTH != null ? '' : 'none';
    if (S.comp && NORTH != null) { const a = project(controls.target), b = project(controls.target.clone().add(northVec(0).multiplyScalar(10))); const ang = Math.atan2(b.x - a.x, -(b.y - a.y)); if (isFinite(ang)) comp.querySelector('svg g').setAttribute('transform', 'rotate(' + (ang * 180 / Math.PI).toFixed(1) + ' 24 24)'); }
    // scale bar
    const sb = $('scalebar'); sb.style.display = S.scale ? '' : 'none';
    if (S.scale) {
      const h = stage.clientHeight || 1; let mpp;
      if (camera === ortho) mpp = (ortho.top - ortho.bottom) / ortho.zoom / h; else mpp = 2 * camera.position.distanceTo(controls.target) * Math.tan(persp.fov * Math.PI / 360) / h;
      const NICE = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500]; let len = NICE[0]; for (const L of NICE) if (L / mpp <= 130) len = L;
      sb.querySelector('i').style.width = Math.round(len / mpp) + 'px'; sb.querySelector('b').textContent = len + ' m' + (camera === ortho ? '' : ' at the orbit centre');
    }
  }

  // ---------- 'Remove top part': hide every floor above the (highest) selected floor, so its top face and plan show from above
  let topSaved = null;
  function cutLvl() { return S.tcut === '' || S.tcut == null || !F.has(+S.tcut) ? null : +S.tcut; }
  function aboveCut(l) { if (hl.dim.size) return l > Math.max(...hl.dim); const c = cutLvl(); return c != null && l > c; }   // a highlight fit (transient) takes over from the cut while it lasts; clear() hands back to the cut   // B3D.highlight.set(..., {fit:true}) also lifts the floors above (transient)
  function planForced(l) { return (cutLvl() != null && (!!S.ttop || !!S.tlist) && l === cutLvl() && !hl.dim.size) || hl.dim.has(l); }   // also the floor framed by B3D.highlight.set(..., {fit:true})   // 'Look from the top' turns that floor's plan on at full opacity
  function focusTop() { const s = shownSet(); return s.size ? Math.max(...s) : null; }
  function removeTop() {
    const top = focusTop(); if (top == null) return;
    topSaved = { p: (tween ? tween.p1 : camera.position).clone(), t: (tween ? tween.q1 : controls.target).clone(), ortho: camera === ortho, zoom: ortho.zoom };
    S.tcut = String(top); applyDisplay(); renderInfo(); renderList(); syncCut();
    if (S.ttop) goView('top', true);
    emit('topcut', { lvl: top });
  }
  function restoreTop() {
    const sv = topSaved; topSaved = null; S.tcut = ''; applyDisplay(); renderInfo(); renderList(); syncCut();
    if (sv) { setOrtho(sv.ortho); if (sv.ortho) { ortho.zoom = sv.zoom; ortho.updateProjectionMatrix(); } tween = { t0: performance.now(), d: 500, p0: camera.position.clone(), q0: controls.target.clone(), p1: sv.p, q1: sv.t }; }
    emit('topcut', { lvl: null }); requestRender();
  }
  function toggleTop() { if (cutLvl() != null) restoreTop(); else removeTop(); }
  // direct call: the same cut as Remove top part / tcut, no camera change, no re-read of the link; null brings every floor back
  function setCut(l) {
    l = l == null || l === '' ? null : +l; if (l != null && !F.has(l)) return false;
    if (l === cutLvl()) return true;
    topSaved = null; S.tcut = l == null ? '' : String(l); applyDisplay(); renderInfo(); renderList(); syncCut(); if (typeof syncControls === 'function') syncControls();
    emit('topcut', { lvl: l }); return true;
  }
  B3D.topCut = { get: cutLvl, set: setCut, remove: removeTop, restore: restoreTop, toggle: toggleTop };
  function openNote(l) { select(l); const d = $('sec-info'); d.open = true; requestAnimationFrame(() => { const n = $('iNote'); (n || d).scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); }
  overlay.addEventListener('click', e => { const s = e.target.closest('[data-l]'); if (s) openNote(+s.dataset.l); });
  function syncCut() {
    const b = $('bCut'), c = cutLvl(); if (!b) return;
    b.style.display = (c != null || S.selected != null) ? '' : 'none'; b.textContent = c != null ? 'Restore top part' : 'Remove top part'; b.classList.toggle('on', c != null); b.setAttribute('aria-pressed', c != null ? 'true' : 'false');
    const bd = $('cutBadge'); bd.style.display = c != null ? '' : 'none'; if (c != null) bd.querySelector('span').textContent = 'Floors above ' + fl(c) + ' hidden';
    writeHash();
  }

  // ---------- selection
  function select(lvl, opt = {}) {
    lvl = lvl == null || lvl === '' ? null : +lvl; if (lvl != null && !F.has(lvl)) lvl = null;
    if (slab3j() && lvl==null && S.selected!=null && B3D.reset3j) { B3D.reset3j(false); return; }
    if (slab3j() && lvl!=null && lvl!==S.selected) { delete EXTRA.req; }
    const prev = S.selected; S.selected = lvl; S.f = lvl == null ? '' : String(lvl);
    if (hl.dim.size && lvl != null && !hl.dim.has(lvl)) hl.dim = new Set();   // another floor picked: a highlight fit on the old floor stops lifting floors, the cut takes over again
    if (cutLvl() != null && S.tfol && lvl != null) { const top = focusTop(); if (top != null && top !== cutLvl()) { S.tcut = String(top); emit('topcut', { lvl: top }); } }   // following a new selection never moves the camera
    applyDisplay(); renderInfo(); renderList(); syncMeasUI(); syncCut();
    if (lvl != null && prev !== lvl && B3D.sidebar2 && !opt.noPanel && !slab3j()) B3D.sidebar2.open();
    else if (B3D.sidebar2) B3D.sidebar2._empty();
    if (opt.fly) goView(opt.fly === true ? 'iso' : opt.fly, true);
    if (prev !== lvl) emit('select', { lvl, prev });
  }
  B3D.select = l => select(l);
  B3D.selectAtlasFloor = lvl => {
    if (!F.has(lvl)) return false;
    // A requirements pick freezes the current view and changes the scene only.
    tween = null;
    controls.stopAtlasMotion();
    if (S.ar) { S.ar = 0; controls.autoRotate = false; syncControls(); }
    if (!inRange(lvl)) { const [lo,hi]=[S.lo,S.hi]; S.lo=Math.min(lo,hi,lvl); S.hi=Math.max(lo,hi,lvl); }
    S.tcut = '';
    select(lvl, { noPanel:true }); return true;
  };
  function setRevision(k) { if (!VER[k]) return; if (CLIENT && k !== CLIENT_REV) return; const prev = S.r; S.r = k; if (CLIENT) document.documentElement.classList.add('cl-ready'); applyDisplay(); renderRev(); renderInfo(); renderList(); renderTotals(); if (prev !== k) emit('revision', { rev: k, prev }); }
  B3D.setRevision = setRevision;
  // B3D.addRevision({ key, label, short, kind, state, note, chip?, badge? }, { [lvl]: { kind, rings: [[[x, y], ...]], areaSqm, source, note } | { kind: 'none', reason } })
  // adds the revision to the Revision buttons (or updates it: only floors whose rings changed are rebuilt). Rings in registered plan mm. Contract v1.12.
  B3D.addRevision = (v, floors) => {
    const k = v && String(v.key || ''); if (!k || !/^[\w-]+$/.test(k) || !floors) return false;
    let V = VER[k]; const isNew = !V;
    if (isNew) { V = Object.assign({ rev: k, folder: null, floors: 0, state: 'built', kind: 'final' }, v); O.versions.push(V); VER[k] = V; REVKEYS.push(k); }
    else Object.assign(V, v);
    V.module = true;   // one button per option: an outlines.json revision of the same drawing folder (e.g. Compare Builder's opt3g / opt3j) steps back behind this one
    if (V.folder) for (const x of O.versions) if (x !== V && !x.module && x.folder === V.folder) { x.hiddenBy = k; if (S.r === x.key) B3D._pendingRev = k; }
    const old = []; let n = 0, shown = false;
    for (const lvl of levels) {
      const f = F.get(lvl); let e = floors[lvl] || floors[String(lvl)] || { kind: 'none', source: 'none', reason: 'No outline for this floor in ' + (V.label || k) + '.' };
      let rs = e.kind !== 'none' && Array.isArray(e.rings) && e.rings.length ? e.rings.map(RING_CLEAN).filter(r => r.length >= 3) : null; if (rs && !rs.length) rs = null;
      if (REMOVED[lvl]) { f.removedHad[k] = true; [rs, e] = dropRemoved(lvl, e, rs); }   // the module's own drawing (B3D.planFile) still shows the podium side
      O.floors[lvl].v[k] = e; if (rs) n++;
      const sig = rs ? JSON.stringify(rs) : ''; f.rsig = f.rsig || {};
      if (isNew || f.rsig[k] !== sig) { f.rsig[k] = sig; f.plateRings[k] = rs; if (f.geo[k]) { old.push(f.geo[k]); delete f.geo[k]; } if (revOf(lvl) === k) shown = true; }
    }
    V.floors = n;
    B3D.revisions = O.versions.map(x => ({ key: x.key, label: x.label, short: x.short, kind: x.kind, state: x.state, note: x.note, floors: x.floors }));
    if (B3D._pendingRev === k) { B3D._pendingRev = null; setRevision(k); }
    else if (shown) { applyDisplay(); renderInfo(); renderList(); renderTotals(); }
    renderRev();
    for (const g of old) { let used = false; for (const f of F.values()) if (f.meshes.plate && f.meshes.plate.geometry === g.g) used = true; if (!used && g.g) { g.g.dispose(); g.eg.dispose(); } }
    if (shown) queuePlans();
    emit('revisions', { key: k, isNew });
    return true;
  };
  Object.defineProperty(B3D, 'selected', { get: () => S.selected, set: v => select(v), configurable: true });
  Object.defineProperty(B3D, 'rev', { get: () => S.r, set: v => setRevision(v), configurable: true });

  // ---------- picking, hover readout, measure
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pick(ev, withGround) {
    const r = canvas.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    const list = []; for (const f of F.values()) { if (!f.group.visible) continue; const walk = o => { if (!o.visible) return; if (o.isMesh && o.userData.pick !== false && !(o.userData.measure === true && o.userData.pick !== true) && (o.userData.lvl != null || o.parent === f.group)) list.push(o); for (const c of o.children) walk(c); }; for (const c of f.group.children) walk(c); }   // module meshes inside a floor group are pickable too (userData.pick = false opts out), so one click = one selection
    if (withGround) list.push(gnd);
    // measuring: any visible Mesh / Line / Points flagged userData.measure === true (e.g. the open-space polygons) is a snap target; it never selects a floor
    if (meas.on) scene.traverseVisible(o => { if (o.userData && o.userData.measure === true && (o.isMesh || o.isLine || o.isPoints) && !list.includes(o)) list.push(o); });
    ray.params.Line.threshold = 0.4; ray.params.Points.threshold = 0.4;
    const hits = ray.intersectObjects(list, false).filter(h => !renderer.clippingPlanes.some(p => p.distanceToPoint(h.point) < 0));
    return hits[0] || null;
  }
  const meas = { on: false, pts: [], line: null, label: '', mid: null };
  const measGroup = new THREE.Group(); scene.add(measGroup);
  const FT = 3.28084, SQFT_M = 10.7639;
  const FRAME_NOTE = '<span class="mut">Registered drawing frame (1 unit = 1 mm). dx/dy are <b>sheet directions</b>: up the sheet = north-west (north is 49.45&deg; clockwise from sheet-up, data/site/north.json).</span>';
  const SIDE_NAME = { S: 'sheet down (SE)', N: 'sheet up (NW)', E: 'sheet right (NE)', W: 'sheet left (SW)' };
  const SIDE_DIR = { S: new THREE.Vector3(0, 0, 1), N: new THREE.Vector3(0, 0, -1), E: new THREE.Vector3(1, 0, 0), W: new THREE.Vector3(-1, 0, 0) };
  const m2d = { saved: null, closed: false };
  function is2D() { return meas.on && (S.mm === 'top' || S.mm === 'side'); }
  function setMeasure(on) {
    if (CLIENT && on) return;
    meas.on = on; S.mon = on ? 1 : 0; clearMeas();
    $('mBtn').classList.toggle('on', on); $('mBtn').textContent = on ? 'Stop measuring' : 'Start measuring';
    canvas.style.cursor = on ? 'crosshair' : 'grab';
    if (on && (S.mm === 'top' || S.mm === 'side')) enter2D(); else exit2D();
    measHelp(); syncMeasUI(); writeHash(); requestRender();
  }
  function clearMeas() { meas.pts = []; meas.label = ''; meas.mid = null; meas.area = null; m2d.closed = false; measGroup.clear(); }
  function measHelp() {
    if (!meas.on) { $('mOut').innerHTML = 'Off.'; return; }
    $('mOut').innerHTML = (S.mm === '3d' ? 'Click (tap) two points on floors, plans or the ground.' : S.mm === 'top' ? 'Top view, looking straight down. Click (tap) points on the ' + (S.mpl === 'sel' ? 'selected floor\'s slab top' : 'ground (LVL 0)') + ' plane; keep clicking for a polyline, then <b>Close shape</b> for the area.' : 'Side view from ' + SIDE_NAME[S.msd] + '. Click (tap) points on the vertical plane through the view centre' + (S.mlk === 'v' ? ' (vertical only)' : S.mlk === 'h' ? ' (horizontal only)' : '') + '.') + '<br>' + FRAME_NOTE;
  }
  function enter2D() {
    if (!m2d.saved) m2d.saved = { ortho: camera === ortho, p: (tween ? tween.p1 : camera.position).clone(), t: (tween ? tween.q1 : controls.target).clone(), zoom: ortho.zoom }; /* mid-tween (e.g. first load): keep where the camera was going */
    setOrtho(true);
    controls.enableRotate = false; controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }; controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    const box = S.selected != null ? visibleBox(true) : visibleBox(false);
    if (S.mm === 'top') viewTo(DIRS.top, box); else viewTo(SIDE_DIR[S.msd] || SIDE_DIR.S, box);
    $('m2dTag').textContent = S.mm === 'top' ? '2D top · orbit locked (pan / zoom only)' : '2D side from ' + SIDE_NAME[S.msd] + ' · orbit locked (pan / zoom only)'; $('m2dTag').style.display = ''; placeTag();
  }
  function exit2D() {
    controls.enableRotate = true; controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }; controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    $('m2dTag').style.display = 'none';
    const sv = m2d.saved; m2d.saved = null; if (!sv) return;
    setOrtho(sv.ortho);
    tween = { t0: performance.now(), d: 500, p0: camera.position.clone(), q0: controls.target.clone(), p1: sv.p, q1: sv.t };
    if (sv.ortho) { ortho.zoom = sv.zoom; ortho.updateProjectionMatrix(); }
    requestRender();
  }
  // B3D.setTopView2D(on, {lvl}): the same orthographic straight-down view as Measure's 2D top (pan / zoom only); off restores the camera
  const tv2 = { saved: null };
  function placeTag() { const t = $('m2dTag'), v = stage.querySelector('.views'); if (!t || !v) return; t.style.top = (v.offsetTop + v.offsetHeight + 6) + 'px'; t.style.bottom = 'auto'; }
  B3D._placeTag = placeTag;
  function lock2D(on) {
    controls.enableRotate = !on;
    controls.mouseButtons = on ? { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = on ? { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  }
  B3D.setTopView2D = (on, o = {}) => {
    if (on) {
      if (!tv2.saved) tv2.saved = { ortho: camera === ortho, p: (tween ? tween.p1 : camera.position).clone(), t: (tween ? tween.q1 : controls.target).clone(), zoom: ortho.zoom };
      setOrtho(true); lock2D(true);
      const l = o && o.lvl != null ? +o.lvl : null; let box = null;
      if (l != null && F.has(l) && F.get(l).group.visible && F.get(l).meshes.plate.visible) { root.updateMatrixWorld(true); box = new THREE.Box3().expandByObject(F.get(l).meshes.plate); }
      if (!box || box.isEmpty()) box = visibleBox(S.selected != null);
      viewTo(DIRS.top, box);
      $('m2dTag').textContent = '2D top' + (l != null && F.has(l) ? ' of ' + fl(l) : '') + ' · orbit locked (pan / zoom only)'; $('m2dTag').style.display = ''; placeTag();
    } else {
      const sv = tv2.saved; tv2.saved = null; if (!sv) return false;
      if (!is2D()) { lock2D(false); $('m2dTag').style.display = 'none'; }
      setOrtho(sv.ortho); if (sv.ortho) { ortho.zoom = sv.zoom; ortho.updateProjectionMatrix(); }
      tween = { t0: performance.now(), d: 500, p0: camera.position.clone(), q0: controls.target.clone(), p1: sv.p, q1: sv.t };
    }
    requestRender(); return true;
  };
  B3D.isTopView2D = () => !!tv2.saved;
  function planeY() {   // world height of the 2D-top snap plane
    if (S.mpl === 'sel' && S.selected != null) { const f = F.get(S.selected); root.updateMatrixWorld(true); return new THREE.Vector3(0, 0, f.slabMm).applyMatrix4(f.group.matrixWorld).y; }
    return 0;   // LVL 0 = elevation 0 = ground
  }
  function point2D(ev) {
    const r = canvas.getBoundingClientRect(); ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera);
    const p = new THREE.Vector3();
    if (S.mm === 'top') {
      const y = planeY();
      const objs = []; scene.traverseVisible(o => { if (o.userData && o.userData.measure === true && (o.isMesh || o.isLine || o.isPoints)) objs.push(o); });
      ray.params.Line.threshold = 0.4; ray.params.Points.threshold = 0.4;
      const h = objs.length ? ray.intersectObjects(objs, false)[0] : null;   // plotted open-space polygons (userData.measure) snap
      if (h) { p.copy(h.point); p.y = y; return p; }
      return ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), p) ? p : null;
    }
    const n = (SIDE_DIR[S.msd] || SIDE_DIR.S).clone(); const pl = new THREE.Plane().setFromNormalAndCoplanarPoint(n, controls.target);
    if (!ray.ray.intersectPlane(pl, p)) return null;
    const last = meas.pts[meas.pts.length - 1];
    if (last && S.mlk === 'v') { p.x = last.x; p.z = last.z; }
    if (last && S.mlk === 'h') p.y = last.y;
    return p;
  }
  const fm = (m, d = 2) => nf(m, d) + ' m (' + nf(m * FT, 1) + ' ft)';
  function drawMeasLine(close) {
    measGroup.clear();
    for (const q of meas.pts) { const dot = new THREE.Mesh(new THREE.SphereGeometry(camera === ortho ? 0.25 : 0.35, 12, 8), new THREE.MeshBasicMaterial({ color: 0x1F5FA8, depthTest: false })); dot.position.copy(q); dot.renderOrder = 10; measGroup.add(dot); }
    if (meas.pts.length > 1) { const pts = close ? meas.pts.concat([meas.pts[0]]) : meas.pts; const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x1F5FA8, depthTest: false })); ln.renderOrder = 10; measGroup.add(ln); }
  }
  function addMeas2D(p) {
    if (m2d.closed) clearMeas();
    meas.pts.push(p.clone()); drawMeasLine(false);
    const n = meas.pts.length; let h = '';
    if (n === 1) h = 'First point: x ' + nf(fromWorld(p).x) + ', y ' + nf(fromWorld(p).y) + ' mm' + (S.mm === 'side' ? ', height ' + nf(p.y / S.st, 2) + ' m' : '') + '. Click the next point.';
    else {
      const a = meas.pts[n - 2], b = p, dx = b.x - a.x, dz = b.z - a.z, dv = (b.y - a.y) / S.st;
      let total = 0; for (let i = 1; i < n; i++) { const u = meas.pts[i - 1], v = meas.pts[i]; total += S.mm === 'top' ? Math.hypot(v.x - u.x, v.z - u.z) : Math.hypot(Math.hypot(v.x - u.x, v.z - u.z), (v.y - u.y) / S.st); }
      if (S.mm === 'top') {
        const d = Math.hypot(dx, dz); meas.label = nf(d, 2) + ' m';
        h = 'Last segment <b>' + fm(d) + '</b><br>dx ' + fm(dx) + ' (sheet right = NE +) · dy ' + fm(dz) + ' (sheet down = SE +)';
      } else {
        const hz = Math.hypot(dx, dz); meas.label = S.mlk === 'h' ? nf(hz, 2) + ' m' : S.mlk === 'v' ? nf(Math.abs(dv), 2) + ' m' : nf(Math.hypot(hz, dv), 2) + ' m';
        h = 'Last segment: vertical <b>' + fm(dv) + '</b> · horizontal <b>' + fm(hz) + '</b> · straight ' + fm(Math.hypot(hz, dv)) + (S.ex ? '<br><i>Explode is on: heights include the explode gap.</i>' : '') + (S.hm === 'uniform' ? '<br><i>Uniform heights (assumed) are on.</i>' : '');
      }
      if (n > 2) h += '<br>Polyline: ' + (n - 1) + ' segments, total <b>' + fm(total) + '</b>';
      meas.mid = a.clone().add(b).multiplyScalar(.5);
    }
    $('mOut').innerHTML = h + '<br>' + FRAME_NOTE; syncMeasUI(); requestRender();
  }
  function closeShape() {
    if (S.mm !== 'top' || meas.pts.length < 3) return;
    m2d.closed = true; drawMeasLine(true);
    const P = meas.pts.map(q => [q.x, q.z]); let a2 = 0, per = 0;
    for (let i = 0; i < P.length; i++) { const u = P[i], v = P[(i + 1) % P.length]; a2 += u[0] * v[1] - v[0] * u[1]; per += Math.hypot(v[0] - u[0], v[1] - u[1]); }
    const area = Math.abs(a2) / 2; meas.area = area;
    const c = meas.pts.reduce((s, q) => s.add(q), new THREE.Vector3()).multiplyScalar(1 / meas.pts.length);
    meas.mid = c; meas.label = nf(area, 1) + ' sq m';
    $('mOut').innerHTML = 'Closed shape, ' + P.length + ' points: area <b>' + nf(area, 2) + ' sq m (' + nf(area * SQFT_M, 0) + ' sq ft)</b>, perimeter ' + fm(per) + ' (shoelace, on the ' + (S.mpl === 'sel' && S.selected != null ? fl(S.selected) + ' slab-top' : 'ground') + ' plane).<br>' + FRAME_NOTE;
    syncMeasUI(); requestRender();
  }
  function undoMeas() { if (!meas.pts.length) return; if (m2d.closed) { m2d.closed = false; drawMeasLine(false); meas.label = ''; meas.mid = null; measHelp(); syncMeasUI(); requestRender(); return; } meas.pts.pop(); const keep = meas.pts.slice(); clearMeas(); if (!keep.length) { measHelp(); requestRender(); syncMeasUI(); return; } for (const q of keep) (S.mm === '3d' ? addMeasPoint : addMeas2D)(q); }
  function syncMeasUI() {
    const q = id => $(id); if (!q('mMode')) return;
    segOn('#sec-measure', 'data-mm', S.mm); segOn('#sec-measure', 'data-mpl', S.mpl); segOn('#sec-measure', 'data-msd', S.msd); segOn('#sec-measure', 'data-mlk', S.mlk || 'free');
    q('mTop').style.display = S.mm === 'top' ? '' : 'none'; q('mSide').style.display = S.mm === 'side' ? '' : 'none';
    const sb = document.querySelector('#sec-measure [data-mpl="sel"]'); if (sb) { sb.disabled = S.selected == null; sb.title = S.selected == null ? 'Select a floor first' : 'Top of ' + fl(S.selected) + '\'s slab'; }
    q('mClose').disabled = !(S.mm === 'top' && meas.pts.length >= 3 && !m2d.closed); q('mUndo').disabled = !meas.pts.length;
  }
  function addMeasPoint(p) {
    if (meas.pts.length >= 2) { meas.pts = []; measGroup.clear(); meas.label = ''; }
    meas.pts.push(p.clone());
    const dot = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshBasicMaterial({ color: 0x1F5FA8, depthTest: false })); dot.position.copy(p); dot.renderOrder = 10; measGroup.add(dot);
    if (meas.pts.length === 2) {
      const [a, b] = meas.pts; const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0x1F5FA8, depthTest: false })); ln.renderOrder = 10; measGroup.add(ln);
      const dx = b.x - a.x, dz = b.z - a.z, dy = (b.y - a.y) / S.st, hz = Math.hypot(dx, dz), d3 = Math.hypot(hz, dy);
      meas.mid = a.clone().add(b).multiplyScalar(.5); meas.label = nf(d3, 2) + ' m';
      $('mOut').innerHTML = '<b>' + nf(d3, 2) + ' m</b> straight line<br>horizontal ' + nf(hz, 2) + ' m (sheet right ' + nf(dx, 2) + ', sheet down ' + nf(dz, 2) + ') · vertical ' + nf(dy, 2) + ' m' + (S.ex ? '<br><i>Explode is on: vertical distance includes the explode gap.</i>' : '') + (S.hm === 'uniform' ? '<br><i>Uniform heights (assumed) are on.</i>' : '') + '<br><span class="mut">Measured in the registered drawing frame (1 unit = 1 mm). Plates are drawn ' + S.th + '% of floor-to-floor thick.</span>';
    } else $('mOut').textContent = 'First point set. Click the second point.';
    requestRender();
  }
  let down = null;
  canvas.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  // B3D.tool: while B3D.tool.active is truthy a module tool owns the canvas taps (no floor selection, Measure point, hover tint or tooltip)
  B3D.tool = B3D.tool || { active: null };
  const toolOn = () => !!(B3D.tool && B3D.tool.active);
  canvas.addEventListener('pointerup', e => {
    if (toolOn()) { down = null; return; }
    if (!down) return; const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y), dt = performance.now() - down.t; down = null; if (moved > 6 || dt > 700) return;
    const h = pick(e, meas.on);
    if (meas.on) { if (S.mm === 'top' || S.mm === 'side') { const p = point2D(e); if (p) addMeas2D(p); } else if (h) addMeasPoint(h.point); return; }
    const bx = pickBox(e), boxFirst = !!bx && (!h || bx.distance <= h.distance + 1e-6);   // a room box in front of the floor takes the click (same payload as the checklist pane's onPick)
    if (boxFirst) { const en = bx.e; emit('boxpick', { layer: en.layer, lvl: en.f.lvl, floor: en.f.lvl, label: en.item.label || '', item: en.item, rectIndex: en.item.index != null ? en.item.index : -1, point: bx.point.clone(), event: e }); if (!boxFloorSelect(en)) return; }
    if (!h && !boxFirst) { select(null); return; }
    let lvl = boxFirst ? bx.e.f.lvl : h.object.userData.lvl; if (!boxFirst) for (let o = h.object; lvl == null && o; o = o.parent) if (o.userData && o.userData.lvl != null) lvl = o.userData.lvl; if (lvl == null) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey) { if (B3D.multi.has(lvl)) B3D.multi.delete(lvl); else B3D.multi.add(lvl); S.ms = [...B3D.multi].join(','); applyDisplay(); renderList(); return; }
    select(lvl);
    if (S.tlist && !slab3j()) listCut();   // legacy behaviour outside the slab preview
  });
  canvas.addEventListener('pointermove', e => {
    if (toolOn()) { tip.style.display = 'none'; setHover(null); return; }
    if (e.pointerType === 'touch' || down) { tip.style.display = 'none'; return; }
    const h = pick(e, true), bx0 = meas.on ? null : pickBox(e), bx = bx0 && (!h || bx0.distance <= h.distance + 1e-6) ? bx0 : null; setBoxHover(bx ? bx.e : null);   // a box behind a solid floor is not hovered
    if (bx) { const r0 = stage.getBoundingClientRect(); tip.textContent = boxTip(bx.e); tip.style.left = (e.clientX - r0.left) + 'px'; tip.style.top = (e.clientY - r0.top) + 'px'; tip.style.display = 'block'; canvas.style.cursor = 'pointer'; setHover(boxFloorSelect(bx.e) ? bx.e.f.lvl : null); return; }
    const r = stage.getBoundingClientRect();
    if (h) {
      const p = fromWorld(h.point), u = Object.assign({}, h.object.userData); for (let o = h.object; u.lvl == null && o; o = o.parent) if (o.userData && o.userData.lvl != null) u.lvl = o.userData.lvl;
      let t = u.lvl != null ? fl(u.lvl) + (u.kind === 'podium' ? ' · podium block' : u.kind === 'plan' ? ' · plan' : '') + ' · ' : 'Ground · ';
      if (u.lvl != null && u.kind !== 'podium') { const e2 = O.floors[u.lvl].v[revOf(u.lvl)]; if (e2 && e2.areaSqm) t += nf(e2.areaSqm) + ' sq m · '; }
      t += 'x ' + nf(p.x) + ' y ' + nf(p.y) + ' mm' + (u.lvl == null ? '' : ' · z ' + nf(p.z / 1000 - (S.ex ? 0 : 0), 2) + ' m');
      tip.textContent = t; tip.style.left = (e.clientX - r.left) + 'px'; tip.style.top = (e.clientY - r.top) + 'px'; tip.style.display = 'block';
      $('coord').textContent = 'x ' + nf(p.x) + ' · y ' + nf(p.y) + ' mm (registered) · ' + (u.lvl != null ? fl(u.lvl) : 'ground');
      canvas.style.cursor = meas.on ? 'crosshair' : u.lvl != null ? 'pointer' : 'grab';
      setHover(u.lvl != null && !meas.on ? +u.lvl : null);
    } else { tip.style.display = 'none'; canvas.style.cursor = meas.on ? 'crosshair' : 'grab'; setHover(null); }
  });
  canvas.addEventListener('pointerleave', () => { tip.style.display = 'none'; setHover(null); setBoxHover(null); });
  // hover: the floor under the pointer is tinted and its label shown, so the floor a click will pick is visible before the click
  function setHover(l) {
    if (l === hoverLvl) return; const prev = hoverLvl; hoverLvl = l; const focus = shownSet();
    for (const x of [prev, l]) { if (x == null || !F.has(x)) continue; const m = F.get(x).meshes.plate; m.material.emissive.set(focus.has(x) ? (x === S.selected ? 0x5a2a08 : 0x3a1a05) : x === l ? HOVER_EM : 0); }
    requestRender();
  }

  // ---------- distance from a floor edge to the drawn plot line
  function segDist(p, a, b) { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0; t = clamp(t, 0, 1); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); }
  function inside(p, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function plotDistance(lvl) {
    if (!plotRing) return null; const g = B3D.getRing(lvl); if (!g) return null;
    const side = { N: Infinity, E: Infinity, S: Infinity, W: Infinity }; let min = Infinity, out = 0, n = 0;
    const cen = g.ring.reduce((m, q) => [m[0] + q[0] / g.ring.length, m[1] + q[1] / g.ring.length], [0, 0]);
    for (const r of g.rings) for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      for (let k = 0; k <= 8; k++) {
        const p = [a[0] + (b[0] - a[0]) * k / 8, a[1] + (b[1] - a[1]) * k / 8]; n++;
        let d = Infinity; for (let j = 0; j < plotRing.length; j++) d = Math.min(d, segDist(p, plotRing[j], plotRing[(j + 1) % plotRing.length]));
        const ins = inside(p, plotRing); if (!ins) out++;
        const sd = ins ? d : -d; min = Math.min(min, sd);
        // side: direction of the point from the floor's centre (up the sheet = N)
        const vx = p[0] - cen[0], vy = p[1] - cen[1]; const s2 = Math.abs(vx) > Math.abs(vy) ? (vx > 0 ? 'E' : 'W') : (vy > 0 ? 'S' : 'N');
        side[s2] = Math.min(side[s2], sd);
      }
    }
    return { min, side, outsideFrac: out / n };
  }

  // ---------- panel sections
  // Selected floor (info card)
  const infoEl = el('<div><div id="info"></div><div id="infoSlots"></div></div>');
  addSection('info', 'Selected floor', infoEl, { open: true, order: 5 });
  function sideTable(bs, unit) {
    if (!bs) return '';
    return '<table class="t" title="Sheet sides: N = up the sheet (true NW), E = right (NE), S = down (SE), W = left (SW)"><tr><th></th>' + SIDES.map(s => '<th>' + s + '<br><small>' + ({ N: 'NW', E: 'NE', S: 'SE', W: 'SW' })[s] + '</small></th>').join('') + '</tr><tr><td>sq m</td>' + SIDES.map(s => '<td class="' + ((bs[s] && bs[s][0] > 1) ? 'pos' : '') + '">' + (bs[s] ? nf(bs[s][0], 1) : '—') + '</td>').join('') + '</tr><tr><td>max ' + (unit || 'm') + '</td>' + SIDES.map(s => '<td>' + (bs[s] ? nf(bs[s][1] / 1000, 2) : '—') + '</td>').join('') + '</tr></table>';
  }
  function renderInfoClient() {   // client view: the floor in plain words, no sources, files, checks or other options
    const box = $('info'), lvl = S.selected;
    if (lvl == null) { box.innerHTML = '<p class="sub">Click or tap a floor in the 3D model, or pick one in <b>Floors</b>.</p>'; return; }
    const f = F.get(lvl), rev = revOf(lvl), e = O.floors[lvl].v[rev], g = B3D.getRing(lvl, rev);
    let h = '<div class="ih"><h3>' + fl(lvl) + '</h3><span class="pill ' + (f.zone === 'basement' ? 'm' : f.zone === 'podium' ? 'g' : '') + '">' + esc(f.zone) + '</span></div>';
    h += '<div class="kv"><span class="k">Level</span><span class="v">' + (f.elevM >= 0 ? '+' : '') + f.elevM.toFixed(2) + ' m</span><span class="k">Floor-to-floor</span><span class="v">' + (f.f2fAssumed ? '3.80 m' : f.f2fM.toFixed(2) + ' m') + '</span></div>';
    if (!g && e && e.removed) {
      h += '<div class="callout"><b>Podium side only.</b> ' + esc(CLIENT_REMOVED) + '</div>';
      if (f.podiumSqm) h += '<div class="big">' + nf(f.podiumSqm, 1) + ' sq m</div><div class="sub">= ' + nf(f.podiumSqm * SQFT) + ' sq ft · podium side of ' + fl(lvl) + '</div>';
    } else if (!g) h += '<div class="callout">This floor has no outline in this option.</div>';
    else h += '<div class="big">' + nf(e.areaSqm) + ' sq m</div><div class="sub">= ' + nf(e.areaSqm * SQFT) + ' sq ft · gross floor plate (outer outline)</div>';
    h += '<div class="btns"><button type="button" class="btn pvgo" data-pv="1">Plan + requirements</button></div>';
    h += '<div class="btns"><button class="btn" id="iPlan">Top view in 3D</button><button class="btn" id="iIso">Isolate</button><button class="btn" id="iFit">Fit</button><button class="btn' + (cutLvl() != null ? ' on' : '') + '" id="iCut">' + (cutLvl() != null ? 'Restore top part' : 'Remove top part') + '</button></div>';
    box.innerHTML = h;
    $('iPlan').onclick = () => { if (S.pl === 'off') S.pl = 'sel'; S.fo = 'isolate'; syncControls(); applyDisplay(); goView('top', true); };
    $('iIso').onclick = () => { S.fo = S.fo === 'isolate' ? 'none' : 'isolate'; syncControls(); applyDisplay(); };
    $('iFit').onclick = () => goView('iso', true);
    $('iCut').onclick = toggleTop;
  }
  const CLIENT_REMOVED = 'Basement 3 (LVL -3) is under the podium side only; the building side has two basements (LVL -2 and -1).';
  function renderInfo() {
    if (typeof renderFpOpt === 'function') try { renderFpOpt(); } catch (e) { }
    if (CLIENT) return renderInfoClient();
    const box = $('info'); const lvl = S.selected;
    if (lvl == null) { box.innerHTML = '<p class="sub">Click or tap a floor in the 3D model, or pick one in <b>Floors</b>. Shift/Ctrl-click adds floors to a multi-selection.</p>' + (B3D.multi.size ? '<p class="sub">Multi-selection: ' + [...B3D.multi].sort((a, b) => a - b).map(fl).join(', ') + '</p>' : ''); return; }
    const f = F.get(lvl), rev = revOf(lvl), V = VER[rev], e = O.floors[lvl].v[rev], g = B3D.getRing(lvl, rev);
    let h = '<div class="ih"><h3>' + fl(lvl) + '</h3><span class="pill ' + (f.zone === 'basement' ? 'm' : f.zone === 'podium' ? 'g' : '') + '">' + esc(f.zone) + '</span></div>';
    h += '<div class="kv"><span class="k">Level (drawing)</span><span class="v">' + (f.elevM >= 0 ? '+' : '') + f.elevM.toFixed(2) + ' m</span><span class="k">Floor-to-floor</span><span class="v">' + (f.f2fAssumed ? '3.80 m <i>assumed (top level)</i>' : f.f2fM.toFixed(2) + ' m') + '</span></div>';
    h += '<label class="rowsel">Shown as <select id="iRev">' + O.versions.filter(v => !v.hiddenBy || v.key === rev).map(v => '<option value="' + v.key + '"' + (v.key === rev ? ' selected' : '') + '>' + esc(v.label) + (F.get(lvl).plateRings[v.key] ? '' : f.removed ? ' (' + f.removed.short + ')' : ' (not drawn)') + '</option>').join('') + '</select></label>' + (rev !== S.r ? '<div class="sub warnc">This floor overrides the building revision (' + esc(VER[S.r].label) + '). <a href="#" id="iRevClr">Clear</a></div>' : '');
    for (const nt of notesFor(lvl, rev)) h += '<div class="callout note' + (nt.tone ? ' ' + esc(nt.tone) : '') + '" id="iNote"><b>ⓘ ' + esc(nt.title || 'Note') + '</b><div>' + esc(nt.text || '') + '</div>' + (nt.compare ? '<div style="margin-top:4px">' + esc(nt.compare) + '</div>' : '') + (nt.caveat ? '<div class="small mut" style="margin-top:4px">' + esc(nt.caveat) + '</div>' : '') + (nt.sources && nt.sources.length ? '<div class="small mut">Sources: ' + nt.sources.map(esc).join(', ') + '</div>' : '') + '</div>';
    if (!g && e && e.removed) {
      h += '<div class="callout"><b>Building side removed.</b> ' + esc(e.reason) + ' The building-side plate (' + nf(f.removed.sqm, 1) + ' sq m = ' + nf(f.removed.sqm * SQFT) + ' sq ft) is not drawn and not counted.</div>';
      if (f.podiumSqm) h += '<div class="big">' + nf(f.podiumSqm, 1) + ' sq m</div><div class="sub">= ' + nf(f.podiumSqm * SQFT) + ' sq ft · podium side of ' + fl(lvl) + ' (gold, Before outline): stays</div>';
    } else if (!g) {
      h += '<div class="callout"><b>Not drawn in ' + esc(V.label) + '.</b> ' + esc((e && e.reason) || V.note || 'No outline for this floor.') + ' Nothing is copied from another revision' + (S.ghost && f.plateRings.before && rev !== 'before' ? '; the grey lines are the Before outline, for context only.' : '.') + '</div>';
    } else {
      h += '<div class="big">' + nf(e.areaSqm) + ' sq m</div><div class="sub">= ' + nf(e.areaSqm * SQFT) + ' sq ft · gross plate (outer outline, nothing subtracted)</div>';
      h += '<div class="kv"><span class="k">Source</span><span class="v">' + (e.kind === 'planned' ? '<span class="chip pl">planned</span>' : e.kind === 'final' ? '<span class="chip pl">Before outline + marks</span>' : '<span class="chip ex">exported from drawing</span>') + '</span>';
      h += '<span class="k">From</span><span class="v small">' + esc(e.file || e.source || '') + (e.modifiedAt ? ' · ' + new Date(e.modifiedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '') + '</span>';
      if (e.recordedSqm != null) h += '<span class="k">Recorded by measuring</span><span class="v">' + nf(e.recordedSqm, 1) + ' sq m</span>';
      if (e.plannedSqm != null) h += '<span class="k">Planned figure</span><span class="v">' + nf(e.plannedSqm, 1) + ' sq m</span>';
      h += '<span class="k">Outline pieces</span><span class="v">' + g.rings.length + '</span>';
      h += '<span class="k">Registration</span><span class="v small">' + (e.registered === false ? 'not column-registered' : e.registration ? esc(e.registration.status) + ' (dx ' + e.registration.dxMm + ', dy ' + e.registration.dyMm + ' mm)' : 'registered') + (e.approx ? ' · <b>approximate</b>' : '') + '</span></div>';
      const vb = e.vsBelow;
      h += '<h4>Overhang vs the floor below' + (vb ? ' (' + fl(vb.below) + ', ' + esc(vb.belowKind || '') + ')' : '') + '</h4>';
      h += vb ? '<div class="sub">Total <b>' + nf(vb.overhangSqm, 1) + ' sq m</b>, deepest ' + nf((vb.maxOverhangMm || 0) / 1000, 2) + ' m' + (vb.mainSide ? ', mostly ' + vb.mainSide : '') + '; inset (floor below not covered) ' + nf(vb.insetSqm, 1) + ' sq m' + (vb.verified === false ? ' · <b>unverified</b>' : '') + '</div>' + sideTable(vb.bySide) : e.kind === 'final' ? '<div class="sub">Not worked out for this revision (its plate is the Before outline plus the marks, not an exported drawing).</div>' : '<div class="sub">No floor below to compare (lowest level).</div>';
      if (e.vsPlot) h += '<h4>Outside the drawn plot outline</h4><div class="sub">' + nf(e.vsPlot.outsideSqm, 1) + ' sq m outside, deepest ' + nf((e.vsPlot.maxOutMm || 0) / 1000, 2) + ' m. Reference: the plot line drawn on the LVL 0 sheet (4,251 sq m), <b>not</b> the tender\'s 16,842 sq m plot; not a legal finding.</div>' + sideTable(e.vsPlot.bySide);
      const pd = plotDistance(lvl);
      if (pd) h += '<div class="sub">Edge to drawn plot line, measured here: closest ' + (pd.min < 0 ? '<b>' + nf(-pd.min / 1000, 2) + ' m outside</b>' : nf(pd.min / 1000, 2) + ' m inside') + ' (sampled along every edge against the drawn plot ring; per-side figures are in the table above).</div>';
      if (e.notes && e.notes.length) h += '<h4>Notes</h4><ul class="notes">' + e.notes.map(n => '<li>' + esc(typeof n === 'string' ? n : JSON.stringify(n)) + '</li>').join('') + '</ul>';
    }
    const fr = FJ && FJ.floors.find(x => x.lvl === lvl);
    h += '<h4>Key checks (Before drawing checklist)</h4>' + (fr && fr.counts ? '<div class="sub"><span class="chip ok">' + (fr.counts.pass || 0) + ' pass</span> <span class="chip no">' + (fr.counts.fail || 0) + ' fail</span> <span class="chip un">' + (fr.counts.unclear || 0) + ' unclear</span> · ' + esc(fr.typeName || '') + '</div>' : '<div class="sub">' + (FJ ? 'No checklist rows for this floor.' : 'Loading data/floors.json…') + '</div>');
    const ds = deptOf(lvl); if (ds && ds.length) h += '<div class="sub">Departments on this floor (floors.json): ' + ds.map(d => esc(d.name)).join(', ') + '</div>';
    const rq = encodeURIComponent(V.rev || rev);
    h += '<div class="btns"><button class="btn' + (cutLvl() != null ? ' on' : '') + '" id="iCut">' + (cutLvl() != null ? 'Restore top part' : 'Remove top part') + '</button><label class="tg" ><input type="checkbox" id="iTtop"' + (S.ttop ? ' checked' : '') + '> Look from the top</label><label class="tg" ><input type="checkbox" id="iTfol"' + (S.tfol ? ' checked' : '') + '> Follow selection</label></div>' + (cutLvl() != null ? '<div class="sub warnc">Floors above ' + fl(cutLvl()) + ' are hidden (top part removed; separate from the From / To range).</div>' : '');
    h += '<div class="btns"><button type="button" class="btn pvgo" data-pv="1">Plan + requirements · ' + esc(V.short || V.label) + '</button></div>';
    h += '<div class="btns"><button class="btn" id="iPlan">Top view in 3D</button><button class="btn" id="iIso">Isolate</button><button class="btn" id="iFit">Fit</button></div>';
    h += '<div class="btns"><a class="link" href="' + B3D.pageHref(lvl, rev) + '">Open ' + fl(lvl) + ' in the floor checklist →</a><a class="btn" href="outline-compare.html?view=floor&floor=' + lvl + '&a=before&b=' + encodeURIComponent(rev === 'before' ? 'after2' : rev) + '">Outline compare</a></div>';
    if (f.planErr) h += '<div class="sub warnc">Plan could not be drawn: ' + esc(f.planErr) + '</div>';
    else if (!planRev(lvl)) h += '<div class="sub mut">' + (g ? 'No plan drawing for a planned outline: only the ring is shown.' : '') + '</div>';
    box.innerHTML = h;
    const r = $('iRev'); if (r) r.onchange = () => { setOverride(lvl, r.value); applyDisplay(); renderInfo(); renderList(); };
    const c = $('iRevClr'); if (c) c.onclick = ev => { ev.preventDefault(); setOverride(lvl, null); applyDisplay(); renderInfo(); renderList(); };
    $('iPlan').onclick = () => { if (S.pl === 'off') S.pl = 'sel'; S.fo = 'isolate'; syncControls(); applyDisplay(); goView('top', true); };
    $('iIso').onclick = () => { S.fo = S.fo === 'isolate' ? 'none' : 'isolate'; syncControls(); applyDisplay(); };
    $('iFit').onclick = () => goView('iso', true);
    $('iCut').onclick = toggleTop; $('iTtop').onchange = e => { S.ttop = e.target.checked ? 1 : 0; writeHash(); }; $('iTfol').onchange = e => { S.tfol = e.target.checked ? 1 : 0; writeHash(); };
    const slots = $('infoSlots'); for (const [id, node] of infoSlots) if (node && !slots.contains(node)) slots.appendChild(node);
  }

  // Revision
  const revEl = el('<div><label class="tg" ><input type="checkbox" id="cGrow"> Show growth / extensions in red (' + esc(NAMES.revisionLabel('after1')) + ', ' + esc(NAMES.revisionLabel('after2')) + ', ...)</label><div class="seg wrap" id="revSeg"></div><div class="sub" id="revNote"></div><label class="tg"><input type="checkbox" id="cGhost"> Grey Before outline where this revision has no outline (context only)</label><div class="sub mut">Per-floor override: pick a floor, then “Shown as” in Selected floor. <a href="#" id="ovClr">Clear all overrides</a> <span id="ovCount"></span></div></div>');
  addSection('rev', 'Revision', revEl, { open: true, order: 10 });
  function renderRev() {
    { let rn = $('revNow'); if (!rn) { rn = document.createElement('div'); rn.id = 'revNow'; $('revSeg').before(rn); } rn.innerHTML = '<span>Showing</span>' + esc(VER[S.r].label); }
    { let rp = $('revPick'); if (!rp) { const w = document.createElement('label'); w.className = 'revpick'; w.innerHTML = '<span>Option</span><select id="revPick" aria-label="Revision shown in 3D"></select>'; const tb = $('bFl') && $('bFl').parentElement; if (tb) { tb.insertBefore(w, tb.firstChild); rp = $('revPick'); rp.onchange = () => setRevision(rp.value); } }
      if (rp) rp.innerHTML = O.versions.filter(v => !v.hiddenBy || v.key === S.r).map(v => '<option value="' + esc(v.key) + '"' + (v.key === S.r ? ' selected' : '') + '>' + esc(v.label) + '</option>').join(''); }
    if (typeof renderFpOpt === 'function') try { renderFpOpt(); } catch (e) { }
    $('revSeg').innerHTML = O.versions.filter(v => !v.hiddenBy).map(v => '<button data-r="' + v.key + '" class="' + (v.key === S.r ? 'on' : '') + '" title="' + esc(v.note || '') + '">' + esc(v.short || v.label) + (v.badge ? ' <small>' + esc(v.badge) + '</small>' : '') + (v.state === 'planned' ? (/\bplan\b/i.test(v.short || v.label) ? '' : ' <small>plan</small>') : v.state !== 'built' ? ' <small>not released</small>' : '') + '</button>').join('');
    const V = VER[S.r]; const drawn = levels.filter(l => F.get(l).plateRings[S.r]).length;
    $('revNote').innerHTML = '<b>' + esc(V.label) + '</b>: ' + (V.chip ? '<span class="chip pl">' + esc(V.chip) + '</span> ' : V.kind === 'planned' ? '<span class="chip pl">planned</span> ' : '<span class="chip ex">exported from drawing</span> ') + drawn + ' of ' + levels.length + ' floors have an outline. ' + esc(V.note || '');
    const n = Object.keys(overrides()).length; $('ovCount').textContent = n ? '(' + n + ' floor' + (n > 1 ? 's' : '') + ' overridden)' : '';
  }
  $('revSeg').onclick = e => { const b = e.target.closest('button'); if (b) setRevision(b.dataset.r); };
  $('ovClr').onclick = e => { e.preventDefault(); S.ov = ''; applyDisplay(); renderRev(); renderInfo(); renderList(); };

  // View
  const viewEl = el(`<div>
    <div class="btns">${['top', 'N', 'E', 'S', 'W', 'iso'].map(v => '<button class="btn" data-view="' + v + '">' + (v === 'top' ? 'Top' : v === 'iso' ? 'Iso' : 'From ' + ({ N: 'NW', E: 'NE', S: 'SE', W: 'SW' })[v]) + '</button>').join('')}<button class="btn" id="vReset">Reset view</button></div>
    <div class="btns"><button class="btn" id="vFitAll">Fit building</button><button class="btn" id="vFitSel">Fit selected</button></div>
    <div class="seg"><button data-pr="0">Perspective</button><button data-pr="1">Orthographic</button></div>
    <label class="tg"><input type="checkbox" id="cAr"> Auto-rotate</label>
    <label class="tg"><input type="checkbox" id="cScale"> Scale bar</label>
    <label class="tg"><input type="checkbox" id="cGrid"> Ground grid, spacing <select id="sGs"><option>5</option><option>10</option><option>25</option><option>50</option></select> m</label>
    <label class="tg"><input type="checkbox" id="cPlot"> Drawn plot outline (LVL 0 sheet, 4,251 sq m; not the 16,842 sq m tender plot)</label>
    <div class="seg"><button data-bg="light">Light</button><button data-bg="dark">Dark</button></div>
    <label class="tg"><input type="checkbox" id="cSh"> Shadows (sun from the south-west, illustrative)</label>
    <label class="tg"><input type="checkbox" id="cEd"> Edges</label>
    <label class="tg"><input type="checkbox" id="cWf"> Wireframe</label>
    <div class="rng"><div class="lab"><span>Vertical exaggeration (looks only)</span><b id="stLab"></b></div><input type="range" id="rSt" min="1" max="4" step="0.1"></div>
    <div class="lab2">Quality</div><div class="seg"><button data-q="low">Low</button><button data-q="med">Medium</button><button data-q="high">High</button></div>
    <div class="sub mut">Grid north is 49.45&deg; clockwise from sheet-up (data/site/north.json, confirmed to about 0.2&deg;), so up the sheet = north-west. The view buttons and the N/E/S/W columns from outlines.json are <b>sheet sides</b>: N = up the sheet (NW), E = right (NE), S = down (SE), W = left (SW).</div></div>`);
  addSection('view', 'View', viewEl, { open: false, order: 20 });
  if (CLIENT) {   // client view: plain wording, no file names, no plot caveat
    const n = viewEl.querySelector('.sub.mut'); if (n) n.innerHTML = 'North is 49.45&deg; clockwise from the top of the sheet, so up the sheet = north-west. The view buttons use the sheet sides: NW (up), NE (right), SE (down), SW (left).';
    const pl = viewEl.querySelector('#cPlot'); if (pl && pl.closest('label')) pl.closest('label').classList.add('cl-hide');
  }

  // Labels
  const lblEl = el(`<div>
    <label class="tg"><input type="checkbox" id="cLbl"> Floor numbers</label>
    <label class="rowsel" >Floor labels <select id="sFls" aria-label="Side of the floor labels"><option value="auto">Auto: left, other side if it would cover a label</option><option value="left">Left of the building</option><option value="right">Right of the building</option></select></label>
    <label class="tg"><input type="checkbox" id="cLcm"> Compare growth labels <i id="lcmWhy"></i></label>
    <label class="tg"><input type="checkbox" id="cLos"> Open-space labels <i id="losWhy"></i></label>
    <label class="tg"><input type="checkbox" id="cLcx"> Context labels (roads, plot, Metro) <i id="lcxWhy"></i></label>
    <label class="tg"><input type="checkbox" id="cComp"> Compass (north arrow)</label>
    <label class="tg"><input type="checkbox" id="cNesw"> N / E / S / W letters on the ground</label>
    <label class="tg"><input type="checkbox" id="cDcl"> Hide labels that would overlap (nearest to the camera wins; the selected or hovered floor always shows all its labels)</label>
    <div class="sub mut" id="lblInfo"></div></div>`);
  addSection('labels', 'Labels', lblEl, { open: false, order: 25 });

  // Floors
  // Floors list: its own sidebar at the extreme left (B3D.sidebar0)
  $('flBody').innerHTML = `<div class="fltop">
    <input type="search" id="fSearch" placeholder="Search floors: 20, 40-45, tower, not drawn…" aria-label="Search floors">
    <div class="btns"><button class="btn" data-grp="-3,59">All</button><button class="btn" data-grp="-3,-1">Basements</button><button class="btn" data-grp="0,6">Podium 0-6</button><button class="btn" data-grp="7,39">7-39</button><button class="btn" data-grp="40,59">40-59</button></div>
    <div class="rng"><div class="lab"><span>From</span><b id="loLab"></b></div><input type="range" id="rLo" min="-3" max="59" step="1"></div>
    <div class="rng"><div class="lab"><span>To</span><b id="hiLab"></b></div><input type="range" id="rHi" min="-3" max="59" step="1"></div>
    <label class="tg"><input type="checkbox" id="cTlist"> Remove the floors above when I click a floor</label>
    <div class="row" ><button class="btn" id="bAllFl">Show all floors</button><span class="small mut" id="tlistInfo"></span></div></div>
    <div class="flist" id="flist" role="listbox" aria-label="Floors"></div>
    <div class="sub mut">Tick boxes = multi-select (or Shift/Ctrl-click in 3D). ⓘ = the floor has a note. <a href="#" id="msClr">Clear selection</a></div>`;
  const floorsEl = el(`<div>
    <div class="sub mut">The floor list, search and From / To range are in the <b>Floors</b> panel on the left.</div>
    <div class="lab2">Other floors when some are selected</div>
    <div class="seg"><button data-fo="none">Show</button><button data-fo="dim">Dim</button><button data-fo="isolate">Hide (isolate)</button></div>
    <div class="rng"><div class="lab"><span>Explode spacing</span><b id="exLab"></b></div><input type="range" id="rEx" min="0" max="20" step="0.5"></div>
    <div class="rng"><div class="lab"><span>Transparency of other floors</span><b id="opLab"></b></div><input type="range" id="rOp" min="10" max="100" step="5"></div>
    <div class="rng"><div class="lab"><span>Slab thickness (share of floor-to-floor)</span><b id="thLab"></b></div><input type="range" id="rTh" min="10" max="100" step="2"></div>
    <div class="lab2">Heights</div><div class="seg"><button data-hm="data">From the drawings</button><button data-hm="uniform">Uniform 4.5 m (assumed)</button></div>
    <label class="tg"><input type="checkbox" id="cPod"> Podium block (LVL -3 to 6; Before drawing outline, no revision outline exists)</label>
    <label class="tg"><input type="checkbox" id="cCut"> Horizontal section cut at <b id="cutLab"></b></label><input type="range" id="rCut" min="-10" max="290" step="0.5" aria-label="Section cut height">
    <label class="tg"><input type="checkbox" id="cClip"> Vertical clip planes (keep west of E and south of N)</label>
    <div class="rng"><div class="lab"><span>E plane</span><b id="cxLab"></b></div><input type="range" id="rCx" min="0" max="100" step="1"></div>
    <div class="rng"><div class="lab"><span>N plane</span><b id="czLab"></b></div><input type="range" id="rCz" min="0" max="100" step="1"></div>
    <div class="lab2">Colour floors by</div><select id="sCb"><option value="zone">Zone (basement / podium / tower)</option><option value="source">Source (exported vs planned)</option><option value="overhang">Overhang vs the floor below</option><option value="check">Plate checks (overhang, plot line, registration)</option><option value="list">Before checklist status (floors.json)</option><option value="dept">Department (floors.json, Before assignment)</option></select>
    <div class="legend" id="legend"></div></div>`);
  addSection('floors', 'Floor display', floorsEl, { open: false, order: 30 });
  if (CLIENT) { const fs = $('fSearch'); if (fs) fs.placeholder = 'Search floors: 20, 40-45, tower…'; }

  // Plans
  const plansEl = el(`<div>
    <div class="seg"><button data-pl="off">Off</button><button data-pl="sel">Selected floors</button><button data-pl="all">All shown floors</button></div>
    <div class="rng"><div class="lab"><span>Plan opacity</span><b id="poLab"></b></div><input type="range" id="rPo" min="10" max="100" step="5"></div>
    <div class="lab2">Plan layers</div><div id="layBox"></div>
    <label class="tg dis"><input type="checkbox" disabled> Seats on their own <i>(not separable: seats are drawn on the furniture layers)</i></label>
    <div class="lab2">Colour the plan by</div>
    <label class="tg dis"><input type="radio" disabled> Department / grade per room <i>(not available: rooms are text labels in the SVG, with no room outlines to fill; floor-level department colouring is under Floors)</i></label>
    <div class="sub">Plan per floor follows the revision shown for that floor (building revision or the floor's override). Planned outlines (${esc(NAMES.revisionLabel('after2plan'))}) have no drawing, so they show no plan. Plans load lazily, nearest the selected floor first.</div></div>`);
  addSection('plans', 'Plans on slabs', plansEl, { open: false, order: 40 });
  $('layBox').innerHTML = LAYERS.map(([k, t]) => '<label class="tg"><input type="checkbox" data-lay="' + k + '"> ' + esc(t) + '</label>').join('');

  // Module slots are added by the modules (order 50-69).
  // Measure
  const measEl = el(`<div><div class="seg" id="mMode"><button data-mm="3d">3D</button><button data-mm="top">2D top (upar se)</button><button data-mm="side">2D side (side se)</button></div>
    <div id="mTop"><div class="lab2">Snap plane</div><div class="seg"><button data-mpl="ground">Ground (LVL 0)</button><button data-mpl="sel">Selected floor slab top</button></div></div>
    <div id="mSide"><div class="lab2">Look from (sheet side; true direction)</div><div class="seg"><button data-msd="S">Down (SE)</button><button data-msd="E">Right (NE)</button><button data-msd="W">Left (SW)</button><button data-msd="N">Up (NW)</button></div>
      <div class="lab2">Lock</div><div class="seg"><button data-mlk="free">Free</button><button data-mlk="v">Vertical only</button><button data-mlk="h">Horizontal only</button></div></div>
    <div class="btns"><button class="btn" id="mBtn">Start measuring</button><button class="btn" id="mUndo">Undo point</button><button class="btn" id="mClose">Close shape (area)</button><button class="btn" id="mClr">Clear</button></div><div class="sub" id="mOut">Off.</div><div class="lab2">Pointer</div><div class="sub" id="coord">Move the pointer over the model.</div><div class="lab2">Selected floor</div><div class="sub" id="mSel">—</div></div>`);
  addSection('measure', 'Measure', measEl, { open: false, order: 70 });

  // Totals
  const totEl = el('<div id="tot"></div>');
  const totSec = addSection('totals', 'Area totals', totEl, { open: false, order: 75 });
  { const b = document.createElement('button'); b.type = 'button'; b.className = 'ibtn'; b.dataset.areainfo = '1'; b.setAttribute('aria-haspopup', 'dialog'); b.title = 'Area details: totals by grade, special requirements, carpet'; b.innerHTML = '<i>i</i> Area details'; totSec.querySelector('summary').insertBefore(b, totSec.querySelector('summary').lastChild ? null : null); }

  // Export + presets
  const expEl = el(`<div><div class="btns"><button class="btn" id="xPng">PNG screenshot</button><button class="btn" id="xLink">Copy link to this view</button><button class="btn" id="xKeys">Keyboard shortcuts</button></div>
    <div class="lab2">Saved views (this browser only)</div><div class="row"><select id="pSel" aria-label="Saved views"></select><button class="btn" id="pLoad">Load</button><button class="btn" id="pDel">Delete</button></div>
    <div class="row"><input type="text" id="pName" placeholder="Name this view" aria-label="Name for saved view"><button class="btn" id="pSave">Save</button></div>
    <div class="btns"><button class="btn" id="xReset">Reset everything</button></div><div class="sub" id="xOut"></div></div>`);
  addSection('export', 'Export, link and presets', expEl, { open: false, order: 80 });

  const aboutEl = el(`<div class="sub">
    <p><b>Floor shapes</b>: data/compare/outlines.json (Compare Builder) - per floor and revision, the closed outer outline exported from that revision's drawing, or Space Planner's planned ring (${esc(NAMES.revisionLabel('after2plan'))}, signed); registered mm, LVL 10 axes. Floors with no outline are shown as <b>not drawn</b>.</p>
    <p><b>LVL -3 building side removed</b> (9 Dec): basement 3 is on the podium side only; the building side has two basements (LVL -2, -1). In every revision the LVL -3 ring on the building side (data/fit/basement3-split.json, 2,781.5 sq m) is not drawn and not counted; the LVL -3 podium side (gold) stays.</p>
    <p><b>Heights</b>: the level of each plan heading (e.g. +93.00 - LVL 20); floor-to-floor = step to the next level; LVL 59 has no level above, so 3.8 m is <b>assumed</b>. Plates are drawn as a share of floor-to-floor (setting) so the floors read as slabs; it is not a real slab thickness.</p>
    <p><b>Plans</b>: plans/, after/, after2/ SVGs (sheet mm, same frame), drawn on each slab clipped to its outline.</p>
    <p><b>Overhang, plot and side splits</b>: outlines.json vsBelow / vsPlot (exact polygon maths, 30 mm tolerance). "Edge to drawn plot line" is measured on this page from the same rings.</p>
    <p><b>Checks and departments</b>: data/floors.json (Before drawing checklist). Three.js r170 from lib/, no outside scripts.</p></div>`);
  addSection('about', 'Data sources and assumptions', aboutEl, { open: false, order: 90 });

  // ---------- control wiring
  const segOn = (sel, attr, val) => document.querySelectorAll(sel + ' [' + attr + ']').forEach(b => b.classList.toggle('on', String(b.getAttribute(attr)) === String(val)));
  function syncControls() {
    segOn('#sec-view', 'data-pr', S.ortho); segOn('#sec-view', 'data-bg', S.bg); segOn('#sec-view', 'data-q', S.q);
    segOn('#sec-floors', 'data-fo', S.fo); segOn('#sec-floors', 'data-hm', S.hm); segOn('#sec-plans', 'data-pl', S.pl);
    const ck = { cAr: 'ar', cComp: 'comp', cNesw: 'nesw', cScale: 'scale', cGrid: 'grid', cPlot: 'plot', cSh: 'sh', cEd: 'ed', cWf: 'wf', cLbl: 'lbl', cPod: 'pod', cCut: 'cut', cClip: 'clip', cGhost: 'ghost', cLcm: 'lcm', cLos: 'los', cLcx: 'lcx', cDcl: 'dcl' };
    for (const id in ck) $(id).checked = !!S[ck[id]];
    if (!plotRing) { $('cPlot').disabled = true; $('cPlot').parentElement.classList.add('dis'); }
    $('sGs').value = S.gs; $('rSt').value = S.st; $('stLab').textContent = (+S.st).toFixed(1) + '×';
    $('rLo').value = S.lo; $('rHi').value = S.hi; $('loLab').textContent = fl(Math.min(S.lo, S.hi)); $('hiLab').textContent = fl(Math.max(S.lo, S.hi));
    $('rEx').value = S.ex; $('exLab').textContent = S.ex ? S.ex + ' m' : 'off'; $('rOp').value = S.op; $('opLab').textContent = S.op + '%';
    $('rTh').value = S.th; $('thLab').textContent = S.th + '%'; $('rCut').value = S.cutz; $('cutLab').textContent = (S.cutz >= 0 ? '+' : '') + (+S.cutz).toFixed(1) + ' m';
    $('rCx').value = S.cxe; $('rCz').value = S.czn;
    $('cxLab').textContent = 'x ' + nf((bx0 + S.cxe / 100 * (bx1 - bx0)) / 1000, 1) + ' m'; $('czLab').textContent = 'y ' + nf((by1 - S.czn / 100 * (by1 - by0)) / 1000, 1) + ' m';
    $('cTlist').checked = !!S.tlist; $('bAllFl').disabled = cutLvl() == null; $('tlistInfo').textContent = cutLvl() != null ? 'Floors above ' + fl(cutLvl()) + ' are hidden.' : ''; $('sFls').value = S.fls; $('sCb').value = S.cb; $('rPo').value = S.po; $('poLab').textContent = S.po + '%';
    document.querySelectorAll('#layBox [data-lay]').forEach(c => c.checked = S.lay.includes(c.dataset.lay));
    $('mSel').innerHTML = S.selected == null ? '—' : (() => { const g = B3D.getRing(S.selected); return g ? fl(S.selected) + ': <b>' + nf(g.areaSqm, 1) + ' sq m</b> (' + g.source + ', ' + esc(VER[revOf(S.selected)].label) + ')' : fl(S.selected) + (F.get(S.selected).removed ? ': ' + F.get(S.selected).removed.short + ' (podium side only)' : ': not drawn'); })();
  }
  function bindSeg(sel, attr, key, after) { document.querySelector(sel).addEventListener('click', e => { const b = e.target.closest('[' + attr + ']'); if (!b) return; const v = b.getAttribute(attr); S[key] = NUMERIC.has(key) ? +v : v; syncControls(); (after || applyDisplay)(); }); }
  document.querySelectorAll('#sec-view [data-view]').forEach(b => b.onclick = () => goView(b.dataset.view));
  $('vReset').onclick = () => { if (cutLvl() != null) { topSaved = null; S.tcut = ''; syncCut(); applyDisplay(); } S.cam = ''; goView('iso'); };
  $('vFitAll').onclick = () => goView('iso'); $('vFitSel').onclick = () => goView('iso', true);
  bindSeg('#sec-view', 'data-pr', 'ortho', () => { setOrtho(!!S.ortho); applyDisplay(); });
  bindSeg('#sec-view', 'data-bg', 'bg', () => { buildGrid(); applyDisplay(); });
  bindSeg('#sec-view', 'data-q', 'q', () => { fitAspect(); for (const f of F.values()) f.planKey = null; applyDisplay(); });
  bindSeg('#sec-floors', 'data-fo', 'fo'); bindSeg('#sec-floors', 'data-hm', 'hm', () => { applyHeights(); applyDisplay(); });
  bindSeg('#sec-plans', 'data-pl', 'pl', () => { applyDisplay(); renderInfo(); });
  const ckMap = { cAr: 'ar', cComp: 'comp', cNesw: 'nesw', cScale: 'scale', cGrid: 'grid', cPlot: 'plot', cSh: 'sh', cEd: 'ed', cWf: 'wf', cLbl: 'lbl', cPod: 'pod', cCut: 'cut', cClip: 'clip', cGhost: 'ghost', cLcm: 'lcm', cLos: 'los', cLcx: 'lcx', cDcl: 'dcl' };
  for (const id in ckMap) $(id).addEventListener('change', e => { S[ckMap[id]] = e.target.checked ? 1 : 0; if (id === 'cPod') for (const f of F.values()) f.planKey = null; syncControls(); applyDisplay(); if (id === 'cGhost') renderInfo(); });
  $('sGs').onchange = e => { S.gs = +e.target.value; buildGrid(); applyDisplay(); };
  const rng = (id, key, after) => $(id).addEventListener('input', e => { S[key] = +e.target.value; syncControls(); (after || applyDisplay)(); });
  rng('rSt', 'st'); rng('rLo', 'lo', () => { applyDisplay(); renderTotals(); }); rng('rHi', 'hi', () => { applyDisplay(); renderTotals(); }); rng('rEx', 'ex'); rng('rOp', 'op'); rng('rTh', 'th', () => { applyHeights(); applyDisplay(); });
  rng('rCut', 'cutz', () => { if (!S.cut) { S.cut = 1; syncControls(); } applyDisplay(); }); rng('rCx', 'cxe', () => { if (!S.clip) { S.clip = 1; syncControls(); } applyDisplay(); }); rng('rCz', 'czn', () => { if (!S.clip) { S.clip = 1; syncControls(); } applyDisplay(); });
  rng('rPo', 'po');
  $('sCb').onchange = e => { S.cb = e.target.value; applyDisplay(); };
  $('sFls').onchange = e => { S.fls = ['left', 'right', 'auto'].includes(e.target.value) ? e.target.value : 'auto'; writeHash(); requestRender(); };
  document.querySelectorAll('#flBody [data-grp]').forEach(b => b.onclick=()=>{
    const [a,c]=b.dataset.grp.split(',').map(Number);
    if (slab3j()) {
      dir3jNav({lo:a,hi:c,f:null,fo:null,ms:null,tcut:null,cam:null,'x.plan':null,'x.req':null},false);
      return;
    }
    S.lo=a;S.hi=c;syncControls();applyDisplay();renderTotals();renderList();goView('iso');
  });
  $('layBox').addEventListener('change', e => { const k = e.target.dataset.lay; if (!k) return; S.lay = LAYERS.map(l => l[0]).filter(x => x === k ? e.target.checked : S.lay.includes(x)).join(''); for (const f of F.values()) f.planKey = null; applyDisplay(); });
  $('fSearch').addEventListener('input', renderList);
  $('msClr').onclick = e => { e.preventDefault(); B3D.multi.clear(); S.ms = ''; select(null); };
  $('mBtn').onclick = () => setMeasure(!meas.on); $('mClr').onclick = () => { clearMeas(); measHelp(); syncMeasUI(); requestRender(); };
  $('mUndo').onclick = undoMeas; $('mClose').onclick = closeShape;
  $('sec-measure').addEventListener('click', e => {
    const b = e.target.closest('[data-mm],[data-mpl],[data-msd],[data-mlk]'); if (!b || b.disabled) return;
    if (b.dataset.mm) { const was2 = is2D(); S.mm = b.dataset.mm; if (meas.on) { clearMeas(); if (S.mm === '3d') exit2D(); else { if (!was2) enter2D(); else enter2D(); } } }
    if (b.dataset.mpl) { S.mpl = b.dataset.mpl; clearMeas(); }
    if (b.dataset.msd) { S.msd = b.dataset.msd; clearMeas(); if (is2D()) enter2D(); }
    if (b.dataset.mlk) { S.mlk = b.dataset.mlk === 'free' ? '' : b.dataset.mlk; }
    measHelp(); syncMeasUI(); writeHash(); requestRender();
  });

  // floor list
  function matchQ(l, q) {
    if (!q) return true; q = q.trim().toLowerCase(); const f = F.get(l), rev = revOf(l), has = !!f.plateRings[rev];
    for (const t of q.split(/[\s,]+/).filter(Boolean)) {
      const m = t.match(/^(-?\d+)\s*-\s*(-?\d+)$/); if (m) { if (l >= +m[1] && l <= +m[2]) return true; continue; }
      if (/^-?\d+$/.test(t)) { if (l === +t) return true; continue; }
      if (t === 'not' || t === 'drawn' || t === 'notdrawn') { if (!has) return true; continue; }
      if (f.zone.includes(t) || (has && (O.floors[l].v[rev].kind || '').includes(t))) return true;
      const ds = deptOf(l); if (ds && ds.some(d => d.name.toLowerCase().includes(t))) return true;
    }
    return false;
  }
  function sync3jRanges() {
    if(!slab3j())return;
    const exactRange=[Math.min(S.lo,S.hi),Math.max(S.lo,S.hi)].join(',');
    document.querySelectorAll('#flBody [data-grp]').forEach(b=>b.setAttribute('aria-pressed',
      String(S.fo!=='isolate' && cutLvl()==null && b.dataset.grp===exactRange)));
  }
  function renderList() {
    sync3jRanges();
    const q = $('fSearch').value, box = $('flist');
    box.innerHTML = levels.slice().reverse().filter(l => matchQ(l, q)).map(l => {
      const f = F.get(l), rev = revOf(l), e = O.floors[l].v[rev], has = !!f.plateRings[rev];
      const chip = CLIENT ? (!has && e && e.removed ? '<span class="chip nd">podium side only</span>' : '') : !has ? (e && e.removed ? '<span class="chip nd" title="' + esc(e.reason) + '">' + esc(f.removed.short) + '</span>' : '<span class="chip nd">not drawn</span>') : e.kind === 'planned' ? '<span class="chip pl">planned</span>' : (e.approx ? '<span class="chip ap">approx</span>' : '<span class="chip ex">exported</span>');
      const c = '#' + new THREE.Color(has ? colourFor(f, rev) : 0xCFC6B4).getHexString();
      return '<div class="fr' + (l === S.selected ? ' on' : '') + (inRange(l) && !aboveCut(l) ? '' : ' out') + '" data-l="' + l + '" role="option" aria-selected="' + (l === S.selected) + '"><input type="checkbox" data-ms="' + l + '"' + (B3D.multi.has(l) ? ' checked' : '') + ' aria-label="Add ' + fl(l) + ' to multi-select"><i ></i><b>' + fl(l) + '</b><span class="a">' + (has ? nf(e.areaSqm) + ' sq m' : '') + '</span>' + chip + (rev !== S.r ? '<span class="chip ov" title="override">' + esc(VER[rev].short) + '</span>' : '') + (aboveCut(l) ? '<span class="chip nd" title="Remove top part is on">top removed</span>' : '') + (notesFor(l, rev).length ? '<span class="chip ov" title="This floor has a note">ⓘ note</span>' : '') + '</div>';
    }).join('') || '<div class="sub">No floor matches.</div>';
    if (S.selected !== listSel) { listSel = S.selected; const on = box.querySelector('.fr.on'); if (on && box.clientHeight) { const br = box.getBoundingClientRect(), r = on.getBoundingClientRect(); if (r.top < br.top || r.bottom > br.bottom) box.scrollTop += r.top - br.top - box.clientHeight / 2 + r.height / 2; } }   // selected floor scrolled into view (the list only, never the page)
    syncControls();
  }
  let listSel;
  $('flist').addEventListener('click', e => {
    const cb = e.target.closest('[data-ms]');
    if (cb) { const l = +cb.dataset.ms; if (cb.checked) B3D.multi.add(l); else B3D.multi.delete(l); S.ms = [...B3D.multi].join(','); if (S.tlist && cutLvl() != null) listCut(); else { applyDisplay(); renderInfo(); } return; }
    const r = e.target.closest('.fr'); if (!r) return; const l = +r.dataset.l; if (!inRange(l)) { S.lo = Math.min(S.lo, l); S.hi = Math.max(S.hi, l); syncControls(); }
    select(l, { fly: false, noPanel: !!S.tlist && (document.documentElement.clientWidth || 999) <= 960 });   // phone: the plan from above stays visible (Floor info opens the sheet)
    if (S.tlist && !slab3j()) listCut();
  });
  // Clicking a floor (Floors list or 3D) with 'Remove the floors above when I click a floor' on: cut away every floor above the
  // highest selected floor (same state as Remove top part, link key tcut). The camera angle, distance and projection are NEVER
  // changed; the orbit target only eases to the floor when it would otherwise be off-screen. The floor stays a solid box with its plan on top.
  function listCut() {
    const top = focusTop(); if (top == null) return;
    topSaved = null;   // 'Show all floors' then just brings the floors back, without moving the camera
    if (hl.dim.size && !hl.dim.has(top)) hl.dim = new Set();
    S.tcut = String(top); applyDisplay(); renderInfo(); renderList(); syncCut();
    easeToFocus(); emit('topcut', { lvl: top });
  }
  function easeToFocus() {
    const b = visibleBox(true), c = b.getCenter(new THREE.Vector3()), s = project(c), W = stage.clientWidth, H = stage.clientHeight;
    if (s.ok && s.x > 24 && s.x < W - 24 && s.y > 70 && s.y < H - 90) return;   // on screen: leave the camera alone
    const p0 = tween ? tween.p1 : camera.position, q0 = tween ? tween.q1 : controls.target, d = c.clone().sub(q0);
    tween = { t0: performance.now(), d: 450, p0: camera.position.clone(), q0: controls.target.clone(), p1: p0.clone().add(d), q1: c };   // same angle and distance, target moved
    requestRender();
  }
  $('cTlist').onchange = e => { S.tlist = e.target.checked ? 1 : 0; if (!S.tlist && cutLvl() != null) restoreTop(); syncControls(); writeHash(); };
  $('bAllFl').onclick = () => { restoreTop(); syncControls(); };
  function drawLegend() { $('legend').innerHTML = legendFor().map(([c, t]) => '<span><i ></i>' + esc(t) + '</span>').join(''); $('hudLegend').innerHTML = $('legend').innerHTML; }

  // totals
  function renderTotals() {
    const lo = Math.min(S.lo, S.hi), hi = Math.max(S.lo, S.hi); let sum = 0, n = 0, nd = 0, above = 0, pod = 0, podB = 0, planned = 0; const rm = [];
    for (const l of levels) { if (l < lo || l > hi) continue; const rev = revOf(l), e = O.floors[l].v[rev]; if (!F.get(l).plateRings[rev]) { if (e && e.removed) { rm.push(l); if (F.get(l).podiumSqm) { pod += F.get(l).podiumSqm; if (l < 0) podB += F.get(l).podiumSqm; } } else nd++; continue; } sum += e.areaSqm; n++; if (l >= 0) above += e.areaSqm; if (e.kind === 'planned') planned++; if (F.get(l).podiumSqm) { pod += F.get(l).podiumSqm; if (l < 0) podB += F.get(l).podiumSqm; } }
    const vs = (sum * SQFT / TENDER_SQFT - 1) * 100;
    $('tot').innerHTML = '<div class="big">' + nf(sum) + ' sq m</div><div class="sub">= ' + nf(sum * SQFT) + ' sq ft = <b>' + (sum * SQFT / 1e5).toFixed(2) + ' lakh sq ft</b> · ' + n + ' floors with an outline, ' + fl(lo) + ' to ' + fl(hi) + (rm.length ? ' · <b>' + rm.map(fl).join(', ') + ' building side removed (not counted)</b>' : '') + (nd ? ' · <b>' + nd + ' not drawn (not counted)</b>' : '') + (planned ? ' · ' + planned + ' planned' : '') + '</div>'
      + '<div class="kv"><span class="k">Above ground (LVL 0 up)</span><span class="v">' + nf(above) + ' sq m</span><span class="k">Basements</span><span class="v">' + nf(sum - above) + ' sq m</span><span class="k">+ podium block (Before outline, if added)</span><span class="v">' + nf(pod) + ' sq m</span>'
      + '<span class="k">Building + podium block</span><span class="v">' + nf(sum + pod, 1) + ' sq m</span><span class="k">of which basements, building + podium block' + (rm.length ? ' (LVL -3: podium side only)' : '') + '</span><span class="v">' + nf(sum - above + podB, 1) + ' sq m</span>'
      + '<span class="k">Against the tender\'s about 12 lakh sq ft (' + nf(TENDER_SQM) + ' sq m)</span><span class="v">' + (vs >= 0 ? '+' : '') + vs.toFixed(0) + '% (tower only)</span></div>'
      + '<div class="callout">Gross outer outlines: cores, shafts, stairs and voids are <b>not</b> subtracted, so true built-up area is lower. The tender does not say whether its 12 lakh sq ft includes basements or the podium block.' + (rm.length ? ' <b>Basement 3 (LVL -3) is on the podium side only</b> (9 Dec): the building side has two basements (LVL -2, -1), so the LVL -3 building-side plate (' + nf(REMOVED['-3'].sqm, 1) + ' sq m) is not drawn and not counted; the LVL -3 podium side stays.' : '') + ' Revision shown: ' + esc(VER[S.r].label) + (Object.keys(overrides()).length ? ' with per-floor overrides' : '') + '.</div>';
    if (CLIENT) $('tot').innerHTML = '<div class="big">' + nf(sum) + ' sq m</div><div class="sub">= ' + nf(sum * SQFT) + ' sq ft = <b>' + (sum * SQFT / 1e5).toFixed(2) + ' lakh sq ft</b> · ' + n + ' floors, ' + fl(lo) + ' to ' + fl(hi) + (rm.length ? ' · ' + rm.map(fl).join(', ') + ': podium side only' : '') + '</div>'
      + '<div class="kv"><span class="k">Above ground (LVL 0 up)</span><span class="v">' + nf(above) + ' sq m</span><span class="k">Basements</span><span class="v">' + nf(sum - above) + ' sq m</span><span class="k">+ podium block</span><span class="v">' + nf(pod) + ' sq m</span>'
      + '<span class="k">Building + podium block</span><span class="v">' + nf(Math.round(sum) + Math.round(pod)) + ' sq m</span><span class="k">of which basements, building + podium block</span><span class="v">' + nf(sum - above + podB) + ' sq m</span></div>'
      + '<div class="callout">Gross outer outlines of the floor plates, in whole sq m.' + (rm.length ? ' ' + esc(CLIENT_REMOVED) : '') + '</div>';
    const nll = nd ? 'not like-for-like: ' + nd + ' floor' + (nd > 1 ? 's' : '') + ' without ' + (VER[S.r].kind === 'planned' ? 'a planned outline' : 'an outline') + ' (not counted)' : '';
    $('hudv').textContent = nf(sum) + ' sq m'; $('hudsub').innerHTML = esc((sum * SQFT / 1e5).toFixed(2) + ' lakh sq ft · ' + n + ' floors · ' + VER[S.r].short) + (nll ? '<br><b class="warnc">' + esc(nll) + '</b>' : '');
  }

  // ---------- Area details modal: content from a provider module (B3D.areaInfo.register(fn)); fn(ctx) -> HTMLElement | HTML string
  const AI = { fn: null, open: false, opener: null };
  function areaCtx() {
    const lo = Math.min(S.lo, S.hi), hi = Math.max(S.lo, S.hi); let sum = 0, n = 0, nd = 0, above = 0, rmN = 0, podS = 0, podBS = 0;
    const floors = levels.map(l => { const rev = revOf(l), e = O.floors[l].v[rev], drawn = !!F.get(l).plateRings[rev], inR = l >= lo && l <= hi; const rmv = !drawn && !!(e && e.removed); if (inR) { if (drawn) { sum += e.areaSqm; n++; if (l >= 0) above += e.areaSqm; } else if (rmv) rmN++; else nd++; if ((drawn || rmv) && F.get(l).podiumSqm) { podS += F.get(l).podiumSqm; if (l < 0) podBS += F.get(l).podiumSqm; } } return { lvl: l, rev, drawn, inRange: inR, areaSqm: drawn ? e.areaSqm : null, kind: drawn ? (e.kind === 'planned' ? 'planned' : 'exported') : rmv ? 'removed' : 'not drawn', removed: rmv ? { side: REMOVED[l].side, sqm: REMOVED[l].sqm, words: REMOVED[l].words } : undefined, zone: F.get(l).zone }; });
    return { rev: S.r, revLabel: VER[S.r].label, overrides: overrides(), floors, totals: { lo, hi, grossSqm: sum, floorsWithOutline: n, floorsNotDrawn: nd, floorsRemoved: rmN, podiumBlockSqm: podS, buildingPlusPodiumSqm: sum + podS, basementsBuildingPlusPodiumSqm: sum - above + podBS, aboveGroundSqm: above, basementSqm: sum - above, sqftPerSqm: SQFT, note: 'gross outer outlines, nothing subtracted' } };
  }
  function renderAreaInfo() {
    const body = $('aiBody'); $('aiTitle').textContent = 'Area details - ' + VER[S.r].label;
    if (!AI.fn) { body.innerHTML = '<p class="sub">No details available.</p>'; return; }
    try { const r = AI.fn(areaCtx()); body.innerHTML = ''; if (r instanceof Node) body.appendChild(r); else if (r != null && r !== '') body.innerHTML = String(r); else body.innerHTML = '<p class="sub">No details available.</p>'; }
    catch (e) { console.error('B3D areaInfo provider', e); body.innerHTML = '<p class="sub warnc">The area details could not be built: ' + esc(e.message) + '</p>'; }
  }
  function openAreaInfo(opener) { AI.open = true; AI.opener = opener || document.activeElement; $('aiModal').classList.add('open'); renderAreaInfo(); $('aiClose').focus(); }
  function closeAreaInfo() { if (!AI.open) return; AI.open = false; $('aiModal').classList.remove('open'); try { AI.opener && AI.opener.focus(); } catch (e) { } }
  B3D.areaInfo = { register(fn) { AI.fn = typeof fn === 'function' ? fn : null; if (AI.open) renderAreaInfo(); return () => { if (AI.fn === fn) { AI.fn = null; if (AI.open) renderAreaInfo(); } }; }, open: () => openAreaInfo(), close: closeAreaInfo, isOpen: () => AI.open, context: areaCtx };
  document.addEventListener('click', e => { const b = e.target.closest('[data-areainfo]'); if (!b) return; e.preventDefault(); e.stopPropagation(); openAreaInfo(b); }, true);   // capture: a click on the summary button must not fold the section
  $('aiClose').onclick = closeAreaInfo;
  $('aiModal').addEventListener('click', e => { if (e.target.id === 'aiModal') closeAreaInfo(); });
  $('aiModal').addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeAreaInfo(); return; }
    if (e.key === 'Tab') { const f = [...$('aiModal').querySelectorAll('button,a[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.offsetParent); if (!f.length) return; const a = f[0], z = f[f.length - 1]; if (e.shiftKey && document.activeElement === a) { z.focus(); e.preventDefault(); } else if (!e.shiftKey && document.activeElement === z) { a.focus(); e.preventDefault(); } }
  });
  B3D.on('revision', () => { if (AI.open) { renderAreaInfo(); emit('areainfo', { rev: S.r }); } });


  // ---------- Plan + requirements (9 Dec): the ACTIVE revision's own drawing of a floor (the newest -vN for the drawn options, the same file
  // the slab shows), in 2D, with its requirement outlines tinted by department and listed. Pan (drag), zoom (wheel, pinch, + / -), Esc closes.
  // B3D.planRooms(text, lvl, rev) (lib/b3d-finals.js) reads the outlines; link key x.plan=1 reopens it.
  const PV = { lvl: null, rev: null, vb: null, home: null, rooms: [], sel: null, opener: null, job: 0, svg: null, ptrs: new Map(), q: '', moved: 0, url: '' };
  // Plan modal CSS is bundled into the standalone stylesheet.
  const pv = document.createElement('div'); pv.id = 'pvModal'; pv.setAttribute('role', 'dialog'); pv.setAttribute('aria-modal', 'true'); pv.setAttribute('aria-labelledby', 'pvOpt');
  pv.innerHTML = '<div class="box"><div class="hd"><div class="tt"><div id="pvOpt"></div><b id="pvTitle"></b><div id="pvSrc"></div></div><div class="tools">'
    + '<button type="button" class="btn" id="pvDn" title="The floor below">▼ Floor below</button><button type="button" class="btn" id="pvUp" title="The floor above">▲ Floor above</button>'
    + '<button type="button" class="btn" id="pvZo" aria-label="Zoom out">−</button><button type="button" class="btn" id="pvZi" aria-label="Zoom in">+</button><button type="button" class="btn" id="pvFit">Fit</button><button type="button" class="btn" id="pvClose">Close</button></div></div>'
    + '<div class="bd"><div id="pvPlan" aria-label="Floor plan: drag to move, scroll or pinch to zoom"><div id="pvMsg"></div></div><aside id="pvSide" aria-label="Requirements on this floor"></aside></div></div>';
  document.body.appendChild(pv);
  const pvMsg = t => { $('pvMsg').innerHTML = t || ''; };
  const PAGE_REV = k => ({ opt3gfinal: 'opt3g', opt3hfinal: 'opt3h', opt3ifinal: 'opt3i', opt3jfinal: 'opt3j', opt3kfinal: 'opt3k', after2plan: 'after2' })[k] || k;   // index.html's option ids
  const pageHref = (lvl, rev) => 'index.html#/floor/' + lvl + '?rev=' + encodeURIComponent(PAGE_REV(rev));
  B3D.pageHref = pageHref;
  const regFor = lvl => { const e = O.floors[lvl] && O.floors[lvl].v.before, r = e && (e.registration || (e.was && e.was.registration)); return r ? [+r.dxMm || 0, +r.dyMm || 0] : [0, 0]; };
  const hasDrawing = (lvl, rev) => { const f = F.get(lvl); return !!(f && (f.plateRings[rev] || (f.removed && f.removedHad[rev])) && planUrl(lvl, rev)); };
  function pvSetVB(vb) { PV.vb = vb; if (PV.svg) PV.svg.setAttribute('viewBox', vb.map(v => +v.toFixed(1)).join(' ')); }
  function pvPt(cx, cy) { const m = PV.svg && PV.svg.getScreenCTM(); if (!m) return null; const p = PV.svg.createSVGPoint(); p.x = cx; p.y = cy; return p.matrixTransform(m.inverse()); }
  function pvZoom(k, cx, cy) {
    if (!PV.vb || !PV.home) return; const [x, y, w, h] = PV.vb, nw = clamp(w * k, 1500, PV.home[2] * 4); k = nw / w;
    const p = cx != null ? pvPt(cx, cy) : { x: x + w / 2, y: y + h / 2 }; if (!p) return; pvSetVB([p.x - (p.x - x) * k, p.y - (p.y - y) * k, w * k, h * k]);
  }
  function pvStyle() {
    if (!PV.svg) return; const sel = PV.sel;
    PV.svg.querySelectorAll('.pvr').forEach(p => { const i = +p.dataset.i, x = PV.rooms[i], on = PV.focusIds ? PV.focusIds.has(i) : sel && x.req === sel;
      p.setAttribute('fill-opacity', (sel || PV.focusIds) ? (on ? '0.55' : '0.06') : '0.22'); p.setAttribute('stroke-width', on ? '3' : (sel || PV.focusIds) ? '0.8' : '1.6'); p.setAttribute('stroke-opacity', (sel || PV.focusIds) && !on ? '0.35' : '1'); });
    $('pvSide').querySelectorAll('.rq').forEach(r => r.classList.toggle('on', r.dataset.k === sel));
  }
  function pvPick(req, zoom) {
    if (PV.rev === CLIENT_REV && PV.reqTarget) { PV.focusIds=null; PV.reqTarget=null; PV.focusStatus=''; delete EXTRA.req; writeHash(); pvSide(); }
    PV.sel = PV.sel === req ? null : req; pvStyle();
    if (PV.sel && zoom) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const x of PV.rooms) if (x.req === PV.sel) for (const q of x.ring) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
      if (isFinite(x0)) { const m = Math.max(3000, (x1 - x0) * .25, (y1 - y0) * .25); pvSetVB([x0 - m, y0 - m, x1 - x0 + 2 * m, y1 - y0 + 2 * m]); } }
  }
  // client view: the drawing's own notes keep their meaning but lose internal wording (display only; the drawing files are never changed)
  const cleanTxt = s => String(s == null ? '' : s).replace(/\s*\([^)]*(Space Planner|CAD Fixer|CAD Web|Shub(?:)ham)[^)]*\)/gi, '').replace(/\b(?:[\w.-]+\/)+[\w.-]+\.(?:md|json|svg|dwg)\b/g, '').replace(/\bareas\.json\b/gi, '')
    .replace(/OPTION 3[GHIK](?: FINAL)?/g, 'OPTION 3J').replace(/Option 3[GHIK](?: final)?/g, 'Option 3J').replace(/\b3[GHIK]\b/g, '3J').replace(/\bBEFORE\b/g, 'EXISTING').replace(/\bBefore\b/g, 'existing').replace(/ {2,}/g, ' ');
  const dirtyTxt = s => /Shub(?:)ham|Space Planner|CAD (Fixer|Web)|\.(json|md|svg|dwg)\b|ledger|burn-?down|\bagents?\b/i.test(s);
  function pvClean(root) {
    root.querySelectorAll('title,desc,metadata').forEach(n => n.remove());
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
    for (const t of nodes) { const v = t.nodeValue, p = t.parentElement; if (!v || !/\S/.test(v) || !p || !/^(text|tspan|textpath)$/i.test(p.localName)) continue;
      const c = cleanTxt(v); if (dirtyTxt(c)) { p.style.display = 'none'; continue; } if (c !== v) t.nodeValue = c; }
  }
  const pvDept = d => String(d == null ? '' : d).replace(/\s*\(.*$/, '');   // client view: "Other (the plan puts no department on that floor)" -> "Other"
  function pvSide(info) {
    if (PV.rev === CLIENT_REV) { if (info) PV.info=info; else info=PV.info || {}; }
    const by = new Map(); PV.rooms.forEach(x => { const g = by.get(x.req) || { req: x.req, names: new Map(), n: 0, sqm: 0, dept: x.dept, color: x.color }; g.n++; g.sqm += x.sqm || 0; g.names.set(x.name, (g.names.get(x.name) || 0) + 1); by.set(x.req, g); });
    const list = [...by.values()].map(g => Object.assign(g, { name: [...g.names.entries()].sort((a, b) => b[1] - a[1])[0][0] })).sort((a, b) => String(a.dept).localeCompare(String(b.dept)) || b.sqm - a.sqm);
    const tot = PV.rooms.reduce((t, x) => t + (x.sqm || 0), 0), q = PV.q.toLowerCase();
    let h = info.top || '';
    if (PV.rev === CLIENT_REV && PV.focusStatus) h = '<div class="callout" id="pv3jMatch" role="status">' + esc(PV.focusStatus) + '</div>' + h;
    if (PV.rooms.length) h += '<div class="sum">' + (PV.rev===CLIENT_REV ? PV.rooms.length+' verified room outlines' : PV.rooms.length + ' requirement outlines · ' + list.length + ' requirements · ' + nf(tot, 1) + ' sq m (' + nf(tot * SQFT) + ' sq ft)') + '</div>'
      + '<input type="search" id="pvQ" placeholder="Find a requirement or room" aria-label="Find a requirement or room" value="' + esc(PV.q) + '">'
      + list.filter(g => !q || (g.name + ' ' + g.req + ' ' + g.dept).toLowerCase().includes(q)).map(g => '<div class="rq" data-k="' + esc(g.req) + '" role="button" tabindex="0"><i ></i><span><b>' + esc(CLIENT ? cleanTxt(g.name) : g.name) + '</b><br><small>' + esc(CLIENT ? pvDept(g.dept) : g.dept) + (CLIENT || /^(no requirement tag|not in the tender)/.test(g.req) ? '' : ' · ' + esc(g.req)) + '</small></span><em>' + (g.n > 1 ? g.n + ' × · ' : '') + nf(g.sqm, 1) + ' sq m</em></div>').join('')
      + '<p class="small mut" >' + (PV.rev===CLIENT_REV ? 'These outlines identify rooms in this drawing, not compliance with requirements. ' : CLIENT ? 'Outlines are coloured by department. ' : 'Outlines: the drawing\'s own requirement outlines (data-req), coloured by department. ') + 'Select a row or an outline to highlight it; select again to clear.</p>';
    else h += '<div class="callout">' + (info.none || (CLIENT ? 'No requirement outlines on this floor.' : 'This drawing has no requirement outlines (data-req).')) + '</div>';
    if (!CLIENT) h += '<div class="btns" ><a class="btn" href="' + pageHref(PV.lvl, PV.rev) + '" target="_blank" rel="noopener">Floor page ↗</a>' + (PV.url ? '<a class="btn" href="' + esc(PV.url) + '" target="_blank" rel="noopener">Drawing file ↗</a>' : '') + '</div>';
    $('pvSide').innerHTML = h; pvStyle();
  }
  function is3jFile(lvl, file) {
    const path = String(file || '').split('?')[0];
    const bound = (B3D.client3j || B3D.view3j)?.model.floors[lvl]?.file;
    return !!bound && path === new URL('../'+bound,import.meta.url).pathname;
  }
  let release3jRequest;
  function view3jRelease() {
    const v = B3D.client3j || B3D.view3j;
    if (v) return Promise.resolve(v);
    return release3jRequest ||= import('./option3j-release.js').then(async m=>{
      const release=await m.readRelease(), model=await m.readModel(release);
      B3D.view3j={release,model};
      B3D.finals?.apply3jRelease?.();
      return B3D.view3j;
    }).catch(e=>{ release3jRequest=null; throw e; });
  }
  const imageData3j = bytes => new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(new Blob([bytes],{type:'image/svg+xml'}));
  });
  function modal3j(on) {
    for (const el of document.querySelectorAll('body > .topbar, body > .layout')) el.inert=on;
  }
  async function openPV(lvl, rev, opener, target = null) {
    if(CLIENT && F.has(lvl)){
      const intent = {level:lvl,id:target || null};
      if(B3D.atlasPane)B3D.atlasPane.show2D(intent.level,intent.id); else B3D.pendingAtlas2D=intent;
      return;
    }
    lvl = +lvl; const f = F.get(lvl); if (!f) return; rev = rev && VER[rev] ? rev : revOf(lvl);
    if (!pv.classList.contains('open')) PV.opener = opener || document.activeElement;
    const job = ++PV.job, V = VER[rev]; Object.assign(PV, { lvl, rev, sel: null, rooms: [], url: '', focusIds: null, focusStatus: '', reqTarget: target, info: null, q: rev === CLIENT_REV ? '' : PV.q });
    pv.classList.add('open'); modal3j(rev===CLIENT_REV);
    if (EXTRA.plan !== '1') { EXTRA.plan = '1'; writeHash(); } if(slab3j())emit('planview',{open:true});
    $('pvOpt').textContent = V.label; $('pvTitle').textContent = fl(lvl) + ' · plan + requirements'; $('pvSrc').textContent = '';
    $('pvDn').disabled = lvl <= levels[0]; $('pvUp').disabled = lvl >= levels[levels.length - 1];
    if (PV.svg) { PV.svg.remove(); PV.svg = null; } $('pvSide').innerHTML = ''; try { $('pvClose').focus({ preventScroll: true }); } catch (e) { }
    const rmv = f.removed ? (CLIENT ? '<div class="callout"><b>Podium side only.</b> ' + esc(CLIENT_REMOVED) + '</div>' : '<div class="callout"><b>' + esc(f.removed.short[0].toUpperCase() + f.removed.short.slice(1)) + '.</b> ' + esc(f.removed.words) + '</div>') : '';
    let issue = null, api3j = null;
    if (rev === CLIENT_REV) {
      pvMsg('Loading the Option 3J drawing of ' + fl(lvl) + '…');
      try {
        api3j=await import('./option3j-release.js'); issue=await view3jRelease();
        if (job !== PV.job) return;
        if (EXTRA.issue && EXTRA.issue !== issue.release.id) {
          pvMsg('This link is for a different drawing release. Close the plan and open the floor again from Requirements for this release.');
          return;
        }
        $('pvOpt').textContent=issue.release.label;
      } catch { if(job===PV.job) pvMsg('The Option 3J release could not be loaded. No other drawing is substituted.'); return; }
    }
    if ((!issue && !hasDrawing(lvl, rev)) || (issue && !is3jFile(lvl, planUrl(lvl, rev)))) {
      const e = O.floors[lvl].v[rev]; pvMsg('<b>' + esc(V.label) + ' has no drawing of ' + fl(lvl) + '.</b> ' + esc((e && e.reason) || 'Nothing is copied from another revision.'));
      pvSide({ top: rmv, none: 'No drawing, so no requirement outlines. Pick another floor or revision.' }); return;
    }
    const url = planUrl(lvl, rev); PV.url = url; pvMsg('Loading the ' + esc(V.label) + ' drawing of ' + fl(lvl) + '…');
    let text, bytes;
    try {
      const r = await fetch(issue ? url : url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(),
        issue ? {cache:'no-cache',mode:'same-origin',redirect:'error'} : {cache:'no-store'});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (issue) {
        bytes=await r.arrayBuffer();
        if (await api3j.fileSha(bytes)!==issue.model.floors[lvl].sha256) throw new Error('Unmatched drawing issue');
        text=new TextDecoder().decode(bytes);
      } else text=await r.text();
    }
    catch (e) { if (job === PV.job) pvMsg(CLIENT ? 'The drawing could not be loaded. Please try again.' : 'The drawing ' + esc(url) + ' could not be read (' + esc(e.message) + ').'); return; }
    if (job !== PV.job) return;
    const doc = new DOMParser().parseFromString(text.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*')/gi, ''), 'image/svg+xml'), root = doc.documentElement;
    if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) { pvMsg(CLIENT ? 'The drawing could not be loaded. Please try again.' : 'The drawing ' + esc(url) + ' could not be read (not an SVG).'); return; }
    root.querySelectorAll('script,foreignObject').forEach(n => n.remove());
    const NS = 'http://www.w3.org/2000/svg';
    let svg;
    if (issue) {
      // Render the exact validated plan bytes as an inert SVG image (no links, styles or scripts
      // in the page); independent overlays only point to audited, retained geometry.
      const vb=String(root.getAttribute('viewBox')||'').trim().split(/[\s,]+/).map(Number);
      if(vb.length!==4 || !vb.every(Number.isFinite) || vb[2]<=0 || vb[3]<=0){pvMsg('The drawing has no valid plan bounds.');return;}
      const image=document.createElementNS(NS,'image');
      const data=await imageData3j(bytes);
      if(job!==PV.job)return;
      for(let i=0;i<4;i++) image.setAttribute(['x','y','width','height'][i],vb[i]);
      image.setAttribute('href',data);
      svg=document.createElementNS(NS,'svg');svg.appendChild(image);
      svg.setAttribute('role','img');svg.setAttribute('aria-label',issue.release.label+' plan, '+fl(lvl));
    } else {
      svg = document.importNode(root,true);
      for (const a of ['width','height','style']) svg.removeAttribute(a);
    }
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    $('pvPlan').appendChild(svg); PV.svg = svg;
    const reg = regFor(lvl), rs = (f.plateRings[rev] || []).concat(f.podiumRing ? [f.podiumRing] : []);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const r of rs) for (const q of r) { x0 = Math.min(x0, q[0] + reg[0]); y0 = Math.min(y0, q[1] + reg[1]); x1 = Math.max(x1, q[0] + reg[0]); y1 = Math.max(y1, q[1] + reg[1]); }
    if (!isFinite(x0)) { const vb = String(root.getAttribute('viewBox') || '0 0 210000 148500').split(/[\s,]+/).map(Number); [x0, y0, x1, y1] = [vb[0], vb[1], vb[0] + vb[2], vb[1] + vb[3]]; }
    PV.home = [x0 - 4000, y0 - 4000, x1 - x0 + 8000, y1 - y0 + 8000]; pvSetVB(PV.home.slice());
    let R = null;
    if (issue) {
      try {
        const items=await api3j.readSidecar(issue.release,issue.model.floors[lvl],lvl);
        if(job!==PV.job)return;
        R={rooms:items.flatMap(entry=>{
          if(!api3j.validId(entry.id) || !Array.isArray(entry.at) || !entry.at.every(i=>Number.isInteger(i)&&i>=0))return [];
          let n=root; for(const i of entry.at) n=n?.children[i];
          const ring=n&&B3D.planOutlineRing?.(n);
          if(!ring || !ring.every(p=>p.every(Number.isFinite)))return [];
          const name=api3j.publicText(entry.name), dept=api3j.publicText(entry.department,'Room or space');
          return name?[{req:entry.id,name,dept,ring,sqm:Number(entry.drawingSqFt||0)/SQFT,color:'#A54129'}]:[];
        }),none:lvl===1?'Lobby shell; no room outlines in this drawing.':'No matching room outlines have been verified on this floor.'};
      } catch { if(job!==PV.job)return; R={rooms:[],none:'The room outline index could not be verified for this floor.'}; }
    } else try { R = typeof B3D.planRooms === 'function' ? B3D.planRooms(text, lvl, rev) : null; } catch (e) { console.error('B3D.planRooms', e); }
    PV.rooms = (R && Array.isArray(R.rooms) ? R.rooms : []).filter(x => x && Array.isArray(x.ring) && x.ring.length >= 3);
    let hlNote = '';
    if (!PV.rooms.length && ['before', 'after1', 'after2'].includes(rev)) {   // drawings without requirement tags: the floor checklist's labelled room outlines of that revision (data/highlights)
      try { const r = await fetch('data/highlights/LVL-' + lvl + '.json', { cache: 'no-cache' }); const j = r.ok ? await r.json() : null; if (job !== PV.job) return;
        const list = j && j.rooms && Array.isArray(j.rooms[rev]) ? j.rooms[rev] : [];
        PV.rooms = list.filter(x => x && Array.isArray(x.rings) && x.rings[0] && x.rings[0].length >= 3).map(x => { const nm = String(x.label || 'Room').replace(/\s+/g, ' ').trim();
          return { req: nm.replace(/\s*\d+(\.\d+)?\s*[xX×]\s*\d+(\.\d+)?.*$/, '').replace(/\s*\(.*$/, '').trim() || nm, name: nm, sqm: +x.areaSqm || 0, dept: 'Labelled room (floor checklist outline)', color: '#C6982F', ring: x.rings[0] }; });
        if (PV.rooms.length) hlNote = 'This drawing has no requirement tags. The outlines are the labelled rooms the floor checklist found on it (data/highlights, closed wall outlines), grouped by label.';
      } catch (e) { }
    }
    const g = document.createElementNS(NS, 'g'); g.setAttribute('id', 'pvReq');
    PV.rooms.forEach((x, i) => { const p = document.createElementNS(NS, 'polygon'); p.setAttribute('points', x.ring.map(q => q[0] + ',' + q[1]).join(' ')); p.setAttribute('class', 'pvr'); p.dataset.i = i;
      p.setAttribute('fill', x.color || '#C6982F'); p.setAttribute('stroke', x.color || '#9E2B22'); const t = document.createElementNS(NS, 'title'); t.textContent = (CLIENT ? cleanTxt(x.name) : x.name) + ' · ' + nf(x.sqm, 1) + ' sq m · ' + (CLIENT ? pvDept(x.dept) : (x.dept || '') + ' · ' + x.req); p.appendChild(t); g.appendChild(p); });
    svg.appendChild(g);
    const file = url.replace(/\?.*$/, ''), e = O.floors[lvl].v[rev] || {};
    $('pvSrc').textContent = CLIENT ? (e.areaSqm != null ? 'Floor plate ' + nf(e.areaSqm, 1) + ' sq m' : '') : 'Drawing: ' + file + (PLAN_FOLDER[rev] ? '' : ' (the newest issue of this floor)') + (e.areaSqm != null ? ' · plate ' + nf(e.areaSqm, 1) + ' sq m' : '');
    if (rev === CLIENT_REV && target) {
      try {
        const {focus3j} = await import('./b3d-3j-directory.js');
        const match = await focus3j(B3D, target, lvl, file, bytes, PV.rooms);
        if (job !== PV.job) return;
        PV.focusStatus = match.message;
        if (match.indices.length) {
          PV.focusIds = new Set(match.indices);
          const rows=match.indices.map(i=>PV.rooms[i]), ps=rows.flatMap(x=>x.ring);
          const xs=ps.map(p=>p[0]), ys=ps.map(p=>p[1]), a=Math.min(...xs),b=Math.min(...ys),c=Math.max(...xs),d=Math.max(...ys);
          const m=Math.max(2000,(c-a)*.32,(d-b)*.32);
          if ([a,b,c,d].every(Number.isFinite)) pvSetVB([a-m,b-m,c-a+2*m,d-b+2*m]);
        }
      } catch (e) {
        if (job !== PV.job) return;
        PV.focusStatus='This floor is shown. A matching outline could not be verified.';
      }
    }
    pvMsg(''); pvSide({ top: rmv + (R && R.note ? '<div class="callout">' + esc(R.note) + '</div>' : '') + (hlNote ? '<div class="callout">' + esc(hlNote) + '</div>' : ''), none: R && R.none });
  }
  function closePV() { if (!pv.classList.contains('open')) return; pv.classList.remove('open'); modal3j(false); PV.job++; if (PV.svg) { PV.svg.remove(); PV.svg = null; } delete EXTRA.plan; if (PV.rev === CLIENT_REV) { delete EXTRA.req; delete EXTRA.issue; } writeHash(); if(slab3j())emit('planview',{open:false}); try { PV.opener && PV.opener.focus({ preventScroll: true }); } catch (e) { } }
  B3D.planView = { open: (lvl, rev) => openPV(lvl != null ? lvl : S.selected, rev), close: closePV, isOpen: () => pv.classList.contains('open'), state: () => ({ lvl: PV.lvl, rev: PV.rev, url: PV.url, rooms: PV.rooms.length, match: PV.focusIds?.size || 0, reqs: new Set(PV.rooms.map(x => x.req)).size, open: pv.classList.contains('open') }) };
  $('pvClose').onclick = closePV; pv.addEventListener('click', e => { if (e.target === pv) closePV(); });
  pv.addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closePV(); } else if ((e.key === '+' || e.key === '=') && !/input/i.test(e.target.tagName)) pvZoom(1 / 1.4); else if (e.key === '-' && !/input/i.test(e.target.tagName)) pvZoom(1.4); });
  $('pvZi').onclick = () => pvZoom(1 / 1.4); $('pvZo').onclick = () => pvZoom(1.4); $('pvFit').onclick = () => PV.home && pvSetVB(PV.home.slice());
  const pvStep = d => { const i = levels.indexOf(PV.lvl), n = levels[i + d]; if (n == null) return;
    if (PV.rev === CLIENT_REV) { dir3jNav({'f':String(n),'x.req':null,'x.plan':'1','cam':null},false); return; }
    select(n); openPV(n, revOf(n)); };
  $('pvDn').onclick = () => pvStep(-1); $('pvUp').onclick = () => pvStep(1);
  $('pvSide').addEventListener('click', e => { const r = e.target.closest('.rq'); if (r) pvPick(r.dataset.k, true); });
  $('pvSide').addEventListener('keydown', e => { const r = e.target.closest('.rq'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pvPick(r.dataset.k, true); } });
  $('pvSide').addEventListener('input', e => { if (e.target.id !== 'pvQ') return; PV.q = e.target.value; const pos = e.target.selectionStart; pvSide(PV.rev === CLIENT_REV ? null : {}); const q = $('pvQ'); if (q) { q.focus(); try { q.setSelectionRange(pos, pos); } catch (er) { } } });
  { const pl = $('pvPlan');
    pl.addEventListener('wheel', e => { e.preventDefault(); pvZoom(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
    pl.addEventListener('pointerdown', e => { if (!PV.svg) return; PV.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); PV.moved = 0; pl.classList.add('drag'); try { pl.setPointerCapture(e.pointerId); } catch (_) { } });
    pl.addEventListener('pointermove', e => {
      const a = PV.ptrs.get(e.pointerId); if (!a || !PV.vb) return; const m = PV.svg.getScreenCTM(); if (!m) return;
      if (PV.ptrs.size === 1) { const dx = (e.clientX - a.x) / m.a, dy = (e.clientY - a.y) / m.d; PV.moved += Math.abs(e.clientX - a.x) + Math.abs(e.clientY - a.y); pvSetVB([PV.vb[0] - dx, PV.vb[1] - dy, PV.vb[2], PV.vb[3]]); }
      else if (PV.ptrs.size === 2) { const [p, q] = [...PV.ptrs.entries()].map(([id, v]) => id === e.pointerId ? { x: e.clientX, y: e.clientY } : v), [o1, o2] = [...PV.ptrs.values()];
        const d0 = Math.hypot(o1.x - o2.x, o1.y - o2.y), d1 = Math.hypot(p.x - q.x, p.y - q.y); if (d0 > 10 && d1 > 10) pvZoom(d0 / d1, (p.x + q.x) / 2, (p.y + q.y) / 2); PV.moved += 20; }
      PV.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    const up = e => { const had = PV.ptrs.delete(e.pointerId); if (!PV.ptrs.size) pl.classList.remove('drag');
      if (had && e.type === 'pointerup' && PV.moved < 6) { const t = document.elementFromPoint(e.clientX, e.clientY), p = t && t.closest && t.closest('.pvr'); if (p) pvPick(PV.rooms[+p.dataset.i].req, false); } };
    pl.addEventListener('pointerup', up); pl.addEventListener('pointercancel', up);
  }
  B3D.on('revision', () => { if (pv.classList.contains('open') && PV.lvl != null && S.r !== CLIENT_REV && PV.rev !== CLIENT_REV) openPV(PV.lvl, revOf(PV.lvl)); });
  document.addEventListener('click', e => { const b = e.target.closest('[data-pv]'); if (!b) return; e.preventDefault(); if (S.selected != null) openPV(S.selected, revOf(S.selected), b); }, true);
  { let n = 0; const t = setInterval(() => {   // link x.plan=1: open once the revision (a module one too) and its drawing list are in
    if (CLIENT || S.r === CLIENT_REV || B3D._pendingRev === CLIENT_REV) { clearInterval(t); return; }
    if (EXTRA.plan !== '1' || S.selected == null) { if (++n > 4) clearInterval(t); return; }
    const rev = revOf(S.selected), ok = !B3D._pendingRev && VER[rev] && (typeof B3D.planRooms === 'function' || n > 40) && (!hasDrawing(S.selected, rev) ? (PLAN_FOLDER[rev] || n > 30) : true);   // wait for the requirement reader (b3d-finals) too
    if (ok || ++n > 60) { clearInterval(t); openPV(S.selected, rev); } else n++; }, 500); }

  // Route 3J directory/plan without a reload. Push a result; keep query/filter state in memory, not storage.
  function dir3jNav(fields, replace) {
    if (S.r !== CLIENT_REV) return false;
    const h = new URLSearchParams(hashString());
    for (const [k,v] of Object.entries(fields)) if (v == null) h.delete(k); else h.set(k,v);
    h.set('r', CLIENT_REV);
    const old = location.href, url = new URL(old);
    url.hash=h.toString();
    if (url.href === old) return true;
    clearTimeout(hashTimer); lastHash='';
    history[replace ? 'replaceState':'pushState'](null,'',url.href);
    window.dispatchEvent(new HashChangeEvent('hashchange',{oldURL:old,newURL:url.href}));
    return true;
  }
  B3D.dir3jNav=dir3jNav;
  if(slab3j()){
    B3D.reset3j=(defaultRoads=true)=>{
      B3D.atlasPane?.resetMode();
      const last=location.hash;
      dir3jNav({f:null,fo:null,lo:null,hi:null,pod:null,ms:null,tcut:null,cam:null,ortho:null,
        ar:null,ex:null,op:null,st:null,'x.req':null,'x.plan':null,'x.issue':B3D.client3j.release.id,
        ...(defaultRoads?{'x.roads':null}:{})},false);
      if(location.hash===last)goView('iso');
    };
    const btn=(id)=>{const x=document.createElement('button');x.id=id;x.type='button';x.className='btn j3Reset';x.textContent='Reset 3D';
      x.title='Show the whole Option 3J building and reset the 3D camera';x.addEventListener('click',()=>B3D.reset3j());return x;};
    document.querySelector('.topbar .in').append(btn('b3jReset'));
    document.querySelector('#pvModal .tools').append(btn('b3jResetFromPlan'));
    document.documentElement.classList.add('j3SlabUI');
  }
  function plan3jRoute() {
    if (!B3D.planRooms || !B3D.modules) return;
    if (S.r === CLIENT_REV && EXTRA.plan === '1' && S.selected != null && !EXTRA.jdir) {
      const target = EXTRA.req || null;
      if (PV.lvl !== S.selected || PV.rev !== CLIENT_REV || PV.reqTarget !== target || !pv.classList.contains('open')) {
        openPV(S.selected, CLIENT_REV, $('b3jPlan') || $('bFp'), target);
      }
    } else if (PV.rev === CLIENT_REV && pv.classList.contains('open')) {
      // A history traversal closes presentation only; don't overwrite the incoming history entry.
      pv.classList.remove('open'); modal3j(false); PV.job++; if (PV.svg) { PV.svg.remove(); PV.svg=null; } PV.reqTarget=null; if(slab3j())emit('planview',{open:false});
    }
  }
  B3D.on('state', plan3jRoute); B3D.on('revision', plan3jRoute);

  // floor panel (sidebar2) bar: the option shown + the one button; the panel title follows the ACTIVE revision
  const fpOpt = document.createElement('div'); fpOpt.id = 'fpOpt'; fpOpt.style.display = 'none'; { const h = document.querySelector('#fpanel .fphead'); if (h) h.after(fpOpt); }
  function renderFpOpt() {
    const l = S.selected; if (l == null || !F.get(l)) { fpOpt.style.display = 'none'; return; }
    const rev = revOf(l), V = VER[rev]; fpOpt.style.display = '';
    fpOpt.innerHTML = '<div class="k">Option shown</div><div class="n">' + esc(V.label) + '</div><div class="btns"><button type="button" class="btn pvgo" data-pv="1">Plan + requirements</button>' + (CLIENT ? '' : '<a class="btn" href="' + pageHref(l, rev) + '" target="_blank" rel="noopener">Floor page ↗</a>') + '</div>';
    $('fpTitle').textContent = fl(l) + ' · ' + V.label;
  }

  // export / presets
  $('xPng').onclick = () => { try { renderer.render(scene, camera); const a = document.createElement('a'); a.href = canvas.toDataURL('image/png'); a.download = 'rbi-ncc-3d-' + S.r + (S.selected != null ? '-lvl' + S.selected : '') + '.png'; a.click(); $('xOut').textContent = 'Screenshot saved by the browser (the 3D view only, without the labels).'; } catch (e) { $('xOut').textContent = 'Screenshot failed: ' + e.message; } };
  $('xLink').onclick = async () => { saveCam(); clearTimeout(hashTimer); const h = hashString(); try { history.replaceState(null, '', location.pathname + location.search + (h ? '#' + h : '')); } catch (e) { } const u = location.href; try { await navigator.clipboard.writeText(u); $('xOut').textContent = 'Link copied. It restores this floor, revision, layers, settings and camera.'; } catch (e) { $('xOut').innerHTML = 'Copy this link: <input readonly value="' + esc(u) + '" style="width:100%">'; } };
  const keysHelp = '<b>Keyboard</b><br>↑ / ↓ select the floor above / below · Esc clear selection / stop measuring<br>I isolate · D dim others · P plans on/off · T top view · F fit selected · A fit all<br>1-5 revision · M measure · O orthographic · R auto-rotate · ? this help';
  $('xKeys').onclick = () => { $('xOut').innerHTML = keysHelp; };
  function presets() { try { return JSON.parse(localStorage.getItem('b3d.presets') || '{}') || {}; } catch (e) { return {}; } }
  function renderPresets() { const p = presets(); $('pSel').innerHTML = Object.keys(p).length ? Object.keys(p).map(k => '<option>' + esc(k) + '</option>').join('') : '<option value="">(none saved)</option>'; }
  $('pSave').onclick = () => { const n = $('pName').value.trim() || ('View ' + new Date().toLocaleString('en-GB')); saveCam(); const p = presets(); p[n] = hashString(); try { localStorage.setItem('b3d.presets', JSON.stringify(p)); $('xOut').textContent = 'Saved "' + n + '" in this browser.'; } catch (e) { $('xOut').textContent = 'This browser does not allow saving (storage blocked).'; } renderPresets(); };
  $('pLoad').onclick = () => { const k = $('pSel').value; const p = presets(); if (k && p[k] != null) loadState(p[k]); };
  $('pDel').onclick = () => { const k = $('pSel').value; const p = presets(); if (k && p[k] != null) { delete p[k]; try { localStorage.setItem('b3d.presets', JSON.stringify(p)); } catch (e) { } renderPresets(); } };
  $('xReset').onclick = () => { loadState(''); goView('iso'); };
  function loadState(h) {
    const obj = {}; for (const kv of String(h).split('&')) { const i = kv.indexOf('='); if (i > 0) obj[decodeURIComponent(kv.slice(0, i))] = decodeURIComponent(kv.slice(i + 1)); }
    const prevRev = S.r, prevSel = S.selected; applyHash(obj); afterStateLoad(prevRev, prevSel);
  }
  function afterStateLoad(prevRev, prevSel) {
    if (CLIENT && !EXTRA.issue && B3D.client3j) EXTRA.issue=B3D.client3j.release.id;
    if (!VER[S.r]) { B3D._pendingRev = S.r || null; S.r = 'before'; }
    B3D.multi = new Set(String(S.ms || '').split(',').filter(x => x !== '' && F.has(+x)).map(Number));
    S.selected = S.f !== '' && F.has(+S.f) ? +S.f : null;
    setOrtho(!!S.ortho); applyHeights(); buildGrid(); syncControls(); applyDisplay(); renderRev(); renderInfo(); renderList(); renderTotals();
    if (!restoreCam()) goView('iso', S.r === CLIENT_REV && S.fo === 'isolate');
    topSaved = null; syncCut(); if (B3D.sidebar2) B3D.sidebar2._fromLink(); if (B3D.sidebar0) B3D.sidebar0._fromLink();
    if (!!S.mon !== meas.on) { m2d.saved = null; setMeasure(!!S.mon); } else { if (meas.on) { clearMeas(); if (is2D()) enter2D(); else exit2D(); measHelp(); } syncMeasUI(); }
    if (prevRev !== S.r) emit('revision', { rev: S.r, prev: prevRev });
    if (prevSel !== S.selected) emit('select', { lvl: S.selected, prev: prevSel });
    emit('state', { extra: Object.assign({}, EXTRA) });
  }
  window.addEventListener('hashchange',()=>{
    const h=location.hash.replace(/^#/,'');
    if (h===hashString() || !slab3j() && h===lastHash)return;
    if(slab3j()){clearTimeout(hashTimer);lastHash='';}
    const prevRev=S.r,prevSel=S.selected;applyHash(parseHash());afterStateLoad(prevRev,prevSel);
  });

  // keyboard
  window.addEventListener('keydown', e => {
    if (e.target.closest && e.target.closest('input,select,textarea')) return; if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (AI.open || (S.r === CLIENT_REV && ($('pvModal')?.classList.contains('open') || $('j3Directory')?.open))) return;   // modal owns the keyboard
    if (toolOn() && (e.key === 'Escape' || e.key === 'Enter' || e.key === 'm' || e.key === 'M')) return;   // these stay with the active tool
    const k = e.key;
    if (k === 'ArrowUp' || k === 'ArrowDown') { const vis = levels.filter(inRange); const i = vis.indexOf(S.selected); const n = S.selected == null ? (k === 'ArrowUp' ? vis[0] : vis[vis.length - 1]) : vis[clamp(i + (k === 'ArrowUp' ? 1 : -1), 0, vis.length - 1)]; select(n); e.preventDefault(); }
    else if (k === 'Escape') { if (meas.on) setMeasure(false); else if (cutLvl() != null) restoreTop(); else select(null); }
    else if (k === 'i' || k === 'I') { S.fo = S.fo === 'isolate' ? 'none' : 'isolate'; syncControls(); applyDisplay(); }
    else if (k === 'd' || k === 'D') { S.fo = S.fo === 'dim' ? 'none' : 'dim'; syncControls(); applyDisplay(); }
    else if (k === 'p' || k === 'P') { S.pl = S.pl === 'off' ? 'sel' : 'off'; syncControls(); applyDisplay(); }
    else if (k === 't' || k === 'T') goView('top', S.selected != null && S.fo === 'isolate');
    else if (k === 'f' || k === 'F') goView('iso', true);
    else if (k === 'a' || k === 'A') goView('iso');
    else if (k === 'm' || k === 'M') setMeasure(!meas.on);
    else if (k === 'o' || k === 'O') { S.ortho = S.ortho ? 0 : 1; setOrtho(!!S.ortho); syncControls(); applyDisplay(); }
    else if (k === 'r' || k === 'R') { S.ar = S.ar ? 0 : 1; syncControls(); applyDisplay(); }
    else if (/^[1-9]$/.test(k) && O.versions[+k - 1]) setRevision(O.versions[+k - 1].key);
    else if (k === '?' && !CLIENT) { const d = document.getElementById('sec-export'); d.open = true; $('xOut').innerHTML = keysHelp; d.scrollIntoView({ block: 'nearest' }); }
  });

  // stage buttons
  $('pToggle').onclick = () => { const v = document.body.classList.contains('pclosed'); if (B3D._setOptions) B3D._setOptions(v); else document.body.classList.toggle('pclosed'); setTimeout(fitAspect, 50); };
  document.querySelectorAll('.views [data-view]').forEach(b => b.onclick = () => {
    if (slab3j() && b.dataset.view==='iso' && !b.dataset.sel) { B3D.reset3j(false); return; }
    if (S.r===CLIENT_REV && S.fo==='isolate' && b.dataset.view==='iso' && !b.dataset.sel) {
      dir3jNav({fo:null,f:null,cam:null,tcut:null,'x.plan':null,'x.req':null,'x.issue':null},false);
    } else goView(b.dataset.view,b.dataset.sel==='1');
  });

  // ---------- start
  new ResizeObserver(fitAspect).observe(stage);
  B3D.multi = new Set(String(S.ms || '').split(',').filter(x => x !== '' && F.has(+x)).map(Number));
  S.selected = S.f !== '' && F.has(+S.f) ? +S.f : null; B3D.multi = B3D.multi;
  setOrtho(!!S.ortho); applyHeights(); buildGrid(); fitAspect(); syncControls(); applyDisplay(); renderRev(); renderInfo(); renderList(); renderTotals(); renderPresets();
  if (CLIENT && B3D.client3j?.release.roads) {
    try { const { mount3jRoads } = await import('./b3d-3j-roads.js'); await mount3jRoads(B3D); }
    catch { /* keep the building usable; never substitute unverified context */ }
  }
  if (!restoreCam()) {   // no cam= in the link: 'Fit all' at once, so the whole model fills the viewport
    const fitNow = () => { const b = visibleBox(S.r === CLIENT_REV && S.fo === 'isolate'); viewTo(DIRS.iso, b); tween.d = 1; };
    fitNow(); if (!stage.clientHeight) requestAnimationFrame(fitNow);
  }
  syncMeasUI(); if (S.mon) setMeasure(true); syncCut();
  $('bCut').onclick = toggleTop; $('cutBadge').querySelector('button').onclick = restoreTop;
  B3D.ready = true; emit('ready', B3D);
  status('');
  window.__dbg = { S, F, B3D, scene, renderer, controls, get camera() { return camera; } };

  // background: floors.json (checklist counts + departments)
  if (!CLIENT) fetch('data/floors.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => {
    if (!j) return; FJ = j; let i = 0; for (const d of j.depts || []) if (!deptColor.has(d.name)) deptColor.set(d.name, PAL[i++ % PAL.length]);
    renderInfo(); applyDisplay(); renderList();
  }).catch(() => { });

  // north (data/site/north.json, CONTEXT): grid north in degrees clockwise from sheet-up; drives the compass and the N/E/S/W ground letters
  if (!CLIENT) fetch('data/site/north.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => { const v = j ? +j.northDegCwFromSheetUp : NaN; if (isFinite(v)) { NORTH = v; B3D.north = { degCwFromSheetUp: v, status: j.status || '', kind: j.northKind || '' }; requestRender(); } }).catch(() => { });

  // floor notes (data/3d/floor-notes.json, written by Lead): shown in the card, 'i' marker on the floor label and in the list
  if (!CLIENT) fetch('data/3d/floor-notes.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => {
    if (!j || !Array.isArray(j.notes)) return; NOTES = j.notes.filter(n => n && F.has(+n.lvl));
    const line = $('noteLine'); if (line) { line.innerHTML = NOTES.map(n => '<a href="#" data-note="' + n.lvl + '">' + esc(n.legend || n.title || fl(n.lvl)) + ' - see note</a>').join('<br>'); line.style.display = NOTES.length ? '' : 'none'; line.onclick = e => { const a = e.target.closest('[data-note]'); if (!a) return; e.preventDefault(); openNote(+a.dataset.note); }; }
    renderInfo(); renderList(); requestRender();
  }).catch(() => { });

  // ---------- side panels: [Floors = sidebar0] [Floor panel = sidebar2] [stage] [Options]
  // A side panel docks as a grid column only while the stage keeps at least STAGE_MIN px; otherwise it slides over the stage
  // (a drawer), and below 960 px the floor panel is a bottom sheet and the floors panel a left slide-over.
  {
    const lay = document.querySelector('.layout'), body = document.body, STAGE_MIN = 560, GAP = 14;
    const P = {
      fl: { el: $('flpanel'), body: $('flBody'), cls: 'fl-open', btn: $('bFl'), key: 'fl', store: 'b3d.flw', w: 270, min: 220, max: 460, side: 'left', fns: [] },
      fp: { el: $('fpanel'), body: $('fpBody'), cls: 'fp-open', btn: $('bFp'), key: 'fp', store: 'b3d.fpw', w: 360, min: 300, max: 760, side: 'right', fns: [] }
    };
    for (const p of Object.values(P)) { try { const v = +localStorage.getItem(p.store); if (v >= p.min) { p.w = Math.min(v, p.max); p.stored = true; } } catch (e) { } }
    const isOpen = p => body.classList.contains(p.cls);
    let lastSig = '', canOpt = true, optAuto = false, prevOptDock = false;   // optAuto: Options was closed by the layout, not by the user
    function relayout() {
      const vw = document.documentElement.clientWidth || window.innerWidth, narrow = vw <= 960;
      // docking order: Floors, floor panel, then Options (Options slides over from the right when the stage would get too small)
      const optOpen = !body.classList.contains('pclosed'), optW = vw >= 1900 ? 440 : vw >= 1600 ? 400 : 360;
      if (!P.fl.stored) P.fl.w = vw >= 1900 ? 300 : 270; if (!P.fp.stored) P.fp.w = vw >= 1900 ? 420 : 360;   // wider default panels on big screens (a dragged width wins)
      const hdr = document.querySelector('.topbar'); document.documentElement.style.setProperty('--hh', ((hdr ? hdr.offsetHeight : 70) + 22) + 'px');   // panels and stage fill the height under the header
      const atlasDrawer = body.classList.contains('atlasDrawerOpen');
      let avail = (atlasDrawer ? lay.clientWidth : vw) - 24;   // full browser width, 12 px gutters
      const dock = {};
      for (const k of ['fl', 'fp']) { const p = P[k]; p.w = clamp(p.w, p.min, Math.max(p.min, Math.min(p.max, vw * 0.5))); dock[k] = !atlasDrawer && !narrow && isOpen(p) && avail - (p.w + GAP) >= STAGE_MIN; if (dock[k]) avail -= p.w + GAP; }
      canOpt = !narrow && avail - (optW + GAP) >= STAGE_MIN; dock.op = optOpen && canOpt;
      // Options was a column and a side panel just took its room: close it (it comes back by itself when there is room) instead of letting it slide over the stage
      if (optOpen && !dock.op && prevOptDock && !narrow) { body.classList.add('pclosed'); optAuto = true; prevOptDock = false; return relayout(); }
      prevOptDock = dock.op;
      const cols = [];
      if (dock.fl) cols.push(P.fl.w + 'px'); if (dock.fp) cols.push(P.fp.w + 'px'); cols.push('minmax(0,1fr)'); if (dock.op) cols.push(optW + 'px');
      lay.style.gridTemplateColumns = narrow ? '' : cols.join(' ');
      for (const k of ['fl', 'fp']) { const p = P[k]; p.el.classList.toggle('drawer', !narrow && isOpen(p) && !dock[k]); p.el.style.setProperty('--dw', p.w + 'px'); }
      P.fp.el.style.left = !narrow && dock.fl && P.fp.el.classList.contains('drawer') ? (P.fl.el.getBoundingClientRect().right + 8) + 'px' : '';   // floor-panel drawer opens beside a docked Floors column
      panel.classList.toggle('drawer', !narrow && optOpen && !dock.op);
      pToggle.classList.toggle('on', optOpen);
      const sig = lay.style.gridTemplateColumns + '|' + P.fl.el.className + '|' + P.fp.el.className + '|' + panel.className;
      if (sig !== lastSig) { lastSig = sig; requestAnimationFrame(() => { fitAspect(); for (const p of Object.values(P)) for (const f of p.fns.slice()) try { f(p.el.clientWidth); } catch (e) { console.error(e); } }); }
    }
    B3D._relayout = relayout;
    const empty = () => { $('fpEmpty').style.display = S.selected == null ? '' : 'none'; };
    function setOpen(p, v, link = true) {
      body.classList.toggle(p.cls, !!v); p.btn.classList.toggle('on', !!v); p.btn.setAttribute('aria-pressed', v ? 'true' : 'false');
      if (link) { EXTRA[p.key] = v ? '1' : '0'; writeHash(); }
      if (p === P.fp) empty();
      // only one slide-over at a time: opening a drawer closes the other drawer
      relayout(); if (!v) reopenOpt(); const nar = (document.documentElement.clientWidth || 999) <= 960;
      // a side panel that would have to slide over the stage (covering its buttons) takes the place of the other docked side panel instead
      if (v && !nar && p.el.classList.contains('drawer')) for (const q of Object.values(P)) if (q !== p && isOpen(q) && !q.el.classList.contains('drawer')) { setOpen(q, false, link); break; }
      if (v && !nar && p.el.classList.contains('drawer') && $('panel').classList.contains('drawer')) { body.classList.add('pclosed'); relayout(); }
      if (v && (nar || p.el.classList.contains('drawer'))) for (const q of Object.values(P)) if (q !== p && isOpen(q) && (nar || q.el.classList.contains('drawer'))) setOpen(q, false, link);
      if (v && p === P.fl) requestAnimationFrame(() => { listSel = undefined; renderList(); });   // scroll the selected floor into view
    }
    const api = p => ({
      el: p.body, open: () => setOpen(p, true), close: () => setOpen(p, false), isOpen: () => isOpen(p),
      onResize: fn => { p.fns.push(fn); return () => { const i = p.fns.indexOf(fn); if (i >= 0) p.fns.splice(i, 1); }; }
    });
    B3D.sidebar0 = Object.assign(api(P.fl), { _fromLink: () => { setOpen(P.fl, EXTRA.fl != null ? EXTRA.fl === '1' : (document.documentElement.clientWidth || window.innerWidth) >= 1100, false); } });
    B3D.sidebar2 = Object.assign(api(P.fp), {
      setTitle: t => { const l = S.selected; $('fpTitle').textContent = l != null && F.get(l) && VER[revOf(l)] ? fl(l) + ' · ' + VER[revOf(l)].label : (t || 'Floor information'); },   // the floor panel module may not know a module revision: the title always names the ACTIVE one
      _empty: empty, _fromLink: () => { if (EXTRA.fp != null) setOpen(P.fp, EXTRA.fp === '1', false); else setOpen(P.fp, S.selected != null && (document.documentElement.clientWidth || 999) > 960, false); empty(); }   // phone: a link never opens the bottom sheet over the model by itself
    });
    $('fpClose').onclick = () => setOpen(P.fp, false); P.fp.btn.onclick = () => setOpen(P.fp, !isOpen(P.fp));
    $('flClose').onclick = () => setOpen(P.fl, false); P.fl.btn.onclick = () => setOpen(P.fl, !isOpen(P.fl));
    $('flist').addEventListener('click', e => { if (!e.target.closest('[data-ms]') && e.target.closest('.fr') && isOpen(P.fl) && (document.documentElement.clientWidth || 999) <= 960) setOpen(P.fl, false); });   // phone: picking a floor closes the slide-over
    for (const [p, h, dir] of [[P.fl, $('flHandle'), 1], [P.fp, $('fpHandle'), 1]]) {
      let drag = null;
      const end = () => { if (!drag) return; drag = null; p.stored = true; try { localStorage.setItem(p.store, String(p.w)); } catch (e) { } relayout(); };
      h.addEventListener('pointerdown', e => { drag = { x: e.clientX, w: p.w }; try { h.setPointerCapture(e.pointerId); } catch (_) { } e.preventDefault(); });
      h.addEventListener('pointermove', e => { if (!drag) return; p.w = clamp(Math.round(drag.w + dir * (e.clientX - drag.x)), p.min, p.max); relayout(); });
      h.addEventListener('pointerup', end); h.addEventListener('pointercancel', end);
      h.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { p.w = clamp(p.w + dir * (e.key === 'ArrowRight' ? 20 : -20), p.min, p.max); drag = {}; end(); e.preventDefault(); } });
      new ResizeObserver(() => { for (const f of p.fns.slice()) try { f(p.el.clientWidth); } catch (e) { } }).observe(p.el);
    }
    // Options: open / close (a drawer when it does not fit; opening it closes the other drawers)
    const setOpt = v => { body.classList.toggle('pclosed', !v); relayout(); if (v && $('panel').classList.contains('drawer')) for (const q of Object.values(P)) if (isOpen(q) && q.el.classList.contains('drawer')) setOpen(q, false); };
    B3D._setOptions = v => { optAuto = false; setOpt(v); };
    B3D._optDefault = () => { optAuto = false; setOpt(true); if ($('panel').classList.contains('drawer')) { setOpt(false); optAuto = true; } };   // as on first load
    $('pClose').onclick = () => { optAuto = false; setOpt(false); };
    // Collapse all / Expand all (Options sections); each section remembers its state through its toggle event
    const secs = () => [...document.querySelectorAll('#pbody details')];   // nested blocks added by modules (e.g. Advanced in Mark extensions) too
    const syncAll = () => { $('pAll').textContent = secs().some(d => d.open) ? 'Collapse all' : 'Expand all'; };
    $('pAll').onclick = () => { const open = !secs().some(d => d.open); for (const d of secs()) d.open = open; syncAll(); };
    $('pbody').addEventListener('toggle', syncAll, true); syncAll();
    window.addEventListener('resize', () => { relayout(); if (B3D._placeTag) B3D._placeTag(); reopenOpt(); });
    function reopenOpt() { if (optAuto && canOpt && body.classList.contains('pclosed')) { optAuto = false; setOpt(true); } }
    B3D.sidebar0._fromLink(); B3D.sidebar2._fromLink();
    if ($('panel').classList.contains('drawer')) { setOpt(false); optAuto = true; }   // first load: Options that would cover the stage starts closed (the Options button opens it)
  }

  // modules (each optional; a failure never breaks the page). lib/b3d-modules.json lists them: only "enabled" ones are requested,
  // so a module that is not written yet costs no request and no console error. Without the manifest the three known ones are probed.
  let MODS = [['compare', 'lib/b3d-compare.js'], ['openspace', 'lib/b3d-openspace.js'], ['context', 'lib/b3d-context.js']], manifest = false;
  if (CLIENT) { MODS = [['finals','lib/b3d-finals.js',true]]; manifest=true; }
  else try { const r = await fetch('lib/b3d-modules.json', { cache: 'no-cache' }); if (r.ok) { const j = await r.json(); MODS = (j.modules || []).map(m => [m.name, m.path, m.enabled !== false]); manifest = true; } } catch (e) { }
  const modState = {};
  for (const [name, path, enabled] of MODS) {
    try {
      if (CLIENT && name !== 'finals') { modState[name] = 'not used in this view'; continue; }   // client view: only the Option 3J module
      if (manifest && !enabled) { modState[name] = 'not installed yet'; continue; }
      if (!manifest) { const h = await fetch(path, { method: 'HEAD', cache: 'no-cache' }); if (!h.ok) { modState[name] = 'not installed yet'; continue; } }
      const mod = await import(new URL('../' + path, import.meta.url).href + '?v=' + Date.now());
      if (typeof mod.default !== 'function') throw new Error('no default export');
      await mod.default(B3D); modState[name] = 'loaded';
    } catch (e) { console.error('B3D module ' + name, e); modState[name] = 'failed: ' + e.message; }
  }
  B3D.modules = modState;
  if (CLIENT) setTimeout(() => { if (!VER[CLIENT_REV] || S.r !== CLIENT_REV) showErr('Option 3J could not be loaded. Please reload the page.'); }, 25000);
  $('modStatus').textContent = 'Modules: ' + Object.entries(modState).map(([k, v]) => k + ' ' + v).join(' · ');
  // label toggles of modules that are not loaded: disabled, with the reason
  for (const [id, mod, why] of [['cLcm', 'compare', 'lcmWhy'], ['cLos', 'openspace', 'losWhy'], ['cLcx', 'context', 'lcxWhy']]) {
    const ok = modState[mod] === 'loaded'; $(id).disabled = !ok; $(id).parentElement.classList.toggle('dis', !ok); $(why).textContent = ok ? '' : '(module ' + modState[mod] + ')';
  }
  // top-bar 'Open spaces' button -> OPENSPACE module's plot layer (B3D.openSpace.setPlot / isPlot); state x.osp in the link
  const bOsp = $('bOsp');
  const ospApi = () => { const os = B3D.openSpace; return os && typeof os.setPlot === 'function' ? os : null; };
  function syncOsp() {
    const os = ospApi(); bOsp.disabled = !os; bOsp.title = os ? 'Show or hide the open-space plot layer (open-space module)' : 'not loaded';
    const on = !!(os && typeof os.isPlot === 'function' && os.isPlot()); bOsp.classList.toggle('on', on); bOsp.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function applyOspFromLink() { const os = ospApi(), v = EXTRA.osp; if (os && v != null) { try { os.setPlot(v === '1'); } catch (e) { console.error(e); } requestRender(); } syncOsp(); }
  bOsp.onclick = () => { const os = ospApi(); if (!os) return; let on = false; try { on = !(typeof os.isPlot === 'function' && os.isPlot()); os.setPlot(on); } catch (e) { console.error(e); } B3D.urlState.set('osp', on ? '1' : '0'); syncOsp(); requestRender(); };
  B3D.on('state', applyOspFromLink);
  applyOspFromLink(); for (const t of [800, 2500, 6000]) setTimeout(applyOspFromLink, t);   // the module may publish B3D.openSpace after its data loads
  renderInfo();

  // ---------- master switch: growth / extensions in red (compare volumes + their labels, red growth hatch on plans, growth arrows)
  // Default OFF; link key x.grow (an old link with x.cmp=1 and no x.grow turns it on); remembered in localStorage b3d.grow.
  // Off saves each part's own state (b3d.growPrev) and turns it off; On restores each part as the user had it.
  // It drives the parts through their own controls (change events), so the modules keep their own state and link keys.
  {
    const cmpCb = () => document.querySelector('#sec-compare [data-k="on"]'), osCb = () => document.getElementById('osGrowth');
    const flip = (cb, v) => { if (cb && !cb.disabled && cb.checked !== v) { cb.checked = v; cb.dispatchEvent(new Event('change', { bubbles: true })); } };
    const setLayX = v => { if (S.lay.includes('x') === v) return; S.lay = v ? S.lay + 'x' : S.lay.replace(/x/g, ''); for (const f of F.values()) f.planKey = null; syncControls(); applyDisplay(); };
    let growOn = null;
    function setGrow(on, save = true, force = false) {
      on = !!on; if (on === growOn && !force) return;
      if (!on) {
        if (growOn !== null || true) { const prev = { cmp: cmpCb() ? cmpCb().checked : true, lcm: S.lcm ? 1 : 0, layx: S.lay.includes('x'), osg: osCb() ? osCb().checked : false }; if (growOn === true || !localStorage.getItem('b3d.growPrev')) try { localStorage.setItem('b3d.growPrev', JSON.stringify(prev)); } catch (e) { } }
        flip(cmpCb(), false); S.lcm = 0; setLayX(false); flip(osCb(), false);
      } else {
        let prev = { cmp: true, lcm: 1, layx: true, osg: false }; try { prev = Object.assign(prev, JSON.parse(localStorage.getItem('b3d.growPrev') || '{}')); } catch (e) { }
        if (!prev.cmp && !prev.lcm && !prev.layx && !prev.osg) prev = { cmp: true, lcm: 1, layx: true, osg: false };   // nothing to restore: turn the main parts on
        flip(cmpCb(), !!prev.cmp); S.lcm = prev.lcm ? 1 : 0; setLayX(!!prev.layx); flip(osCb(), !!prev.osg);
      }
      growOn = on; syncControls(); applyDisplay(); requestRender();
      $('cGrow').checked = on; const b = $('bGrow'); if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
      if (save) { EXTRA.grow = on ? '1' : '0'; writeHash(); try { localStorage.setItem('b3d.grow', on ? '1' : '0'); } catch (e) { } }
      emit('growth', { on });
    }
    B3D.growth = { isOn: () => !!growOn, set: v => setGrow(v), _reset: () => setGrow(false, true, true) };
    $('cGrow').onchange = e => setGrow(e.target.checked); if ($('bGrow')) $('bGrow').onclick = () => setGrow(!growOn);
    let start = false; if (linkGrow) start = linkGrow[2] === '1'; else if (linkHadGrowOn) start = true; else { try { start = localStorage.getItem('b3d.grow') === '1'; } catch (e) { } }
    setGrow(start);
    B3D.on('state', () => { const g = EXTRA.grow; if (g === '0' || g === '1') setGrow(g === '1', true, g === '0'); else if (/^1\./.test(EXTRA.cmp || '')) setGrow(true); });   // a link opened in the same tab
  }

  // ---------- Reset: back to what building-3d.html with no hash gives. Never deletes server data, saved views (b3d.presets) or drafts.
  // Modules: B3D.onReset(fn, { pending: () => 'one line' | null }) ; fn runs before the core resets its own state.
  const RESET = [];
  B3D.onReset = (fn, o = {}) => { const h = { fn, pending: o.pending, name: o.name || '' }; RESET.push(h); return () => { const i = RESET.indexOf(h); if (i >= 0) RESET.splice(i, 1); }; };
  const extHooked = () => RESET.some(h => h.name === 'extend');
  function resetPending() {
    const out = [];
    for (const h of RESET) if (h.pending) try { const m = h.pending(); if (m) out.push(String(m)); } catch (e) { }
    const X = B3D.extend;   // fallback until Mark extensions registers its own hook
    if (X && !extHooked()) { let n = 0; try { n = typeof X.unsent === 'function' ? X.unsent().length : 0; } catch (e) { } if ((X.state && X.state.dirty) || (X.state && X.state.draft) || n) out.push('You have unsaved marks, reset anyway? They stay in this browser as a draft.'); }
    return out;
  }
  function askReset(msg) {
    return new Promise(res => {
      const m = $('rsModal'), prev = document.activeElement; $('rsMsg').textContent = msg; m.classList.add('open'); $('rsCancel').focus();
      const done = v => { m.classList.remove('open'); m.removeEventListener('keydown', key); $('rsCancel').onclick = $('rsGo').onclick = null; try { prev && prev.focus(); } catch (e) { } res(v); };
      const key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(false); } else if (e.key === 'Tab') { e.preventDefault(); (document.activeElement === $('rsCancel') ? $('rsGo') : $('rsCancel')).focus(); } };
      m.addEventListener('keydown', key); $('rsCancel').onclick = () => done(false); $('rsGo').onclick = () => done(true);
    });
  }
  async function resetAll(o = {}) {
    const pend = resetPending();
    if (pend.length && !o.force && !(await askReset(pend[0]))) return false;
    for (const h of RESET.slice()) try { h.fn(); } catch (e) { console.error('B3D reset hook ' + h.name, e); }
    const X = B3D.extend; if (X && !extHooked()) try { if (X.isTool && X.isTool()) X.setTool(false); if (X.setOff) X.setOff(); } catch (e) { console.error('B3D reset extend', e); }
    if (meas.on) setMeasure(false);
    closeAreaInfo(); B3D.highlight.clear();
    const collapse = () => { for (const d of document.querySelectorAll('#pbody details')) d.open = false; try { localStorage.removeItem('b3d.open3'); localStorage.removeItem('b3d.open2'); } catch (e) { } };
    collapse();   // every Options section collapsed, nested blocks too (= Collapse all); the panel itself stays as on first load
    loadState('');
    B3D.growth._reset();   // after loadState: growth off also turns the plan layer x and lcm off, as on a first load
    if (B3D._optDefault) B3D._optDefault();
    if (B3D.sidebar0) B3D.sidebar0._fromLink(); if (B3D.sidebar2) B3D.sidebar2._fromLink();
    emit('reset', {});
    const clearHash = () => { clearTimeout(hashTimer); lastHash = ''; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { } };
    setTimeout(() => { collapse(); fitAspect(); goView('iso'); clearHash(); setTimeout(clearHash, 300); setTimeout(clearHash, 1100); }, 60);   // 1100: after the 650 ms camera move saves the camera   // camera after the panels settle; hash cleared after any late writeHash
    requestRender(); return true;
  }
  B3D.reset = resetAll;
  $('bReset').onclick = () => resetAll();
  let directoryLoading=false;
  const ensureDirectory=()=>{
    if (S.r !== CLIENT_REV || directoryLoading) return;
    directoryLoading=true;
    view3jRelease().catch(()=>{});
    import('./b3d-3j-directory.js').then(m=>m.install3j(B3D)).catch(e=>console.error('Option 3J requirements',e));
  };
  B3D.on('revision',ensureDirectory); B3D.on('state',ensureDirectory);
  ensureDirectory();
  if(slab3j()){
    const {mount3jFloorOverlay}=await import('./b3d-3j-floor-overlay.js');
    mount3jFloorOverlay(B3D);
  }
  if (CLIENT && B3D.planRooms) document.documentElement.classList.add('cl-ready');
  plan3jRoute();
}

function showErr(m) { const e = document.getElementById('err'); e.style.display = 'block'; e.textContent = m; }
