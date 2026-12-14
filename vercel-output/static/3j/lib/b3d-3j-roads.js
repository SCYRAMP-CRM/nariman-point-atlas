// Exact legacy site-context geometry/material routine; Atlas host, no legacy panel or private notes.
import {assetUrl,fileSha} from './option3j-release.js';
const CONTEXT_PATH='data/3j-site-context-v1.json';
const CONTEXT_SHA='d52e55e5ceaa320a5e1328c1a6033ab3bceb1a8526712e58681e3da93d737bb9';
const SOURCE_MODEL='dc1169f56c8cb98c558a096ee2d05f23c930be8846297e55ccfe2d215c2149e6';
const EXPECTED='3j-preview-b67901ccf9b2';
export async function mount3jRoads(B3D){
  const release=B3D.client3j?.release, THREE=B3D.THREE;
  if(!B3D.client||B3D.rev!=='opt3jfinal'||release?.id!==EXPECTED||release.modelSha256!==SOURCE_MODEL)return;
  const reply=await fetch(assetUrl(CONTEXT_PATH),{mode:'same-origin',credentials:'omit',redirect:'error',signal:AbortSignal.timeout(5000)});
  if(!reply.ok)throw Error('Site context unavailable');
  const bytes=await reply.arrayBuffer();
  if(await fileSha(bytes)!==CONTEXT_SHA)throw Error('Site context integrity check failed');
  const C=JSON.parse(new TextDecoder().decode(bytes));
  if(C.schema!=='atlas-site-context/1'||C.issue!==release.id||C.floor!==0||C.frame!=='registered-plan-mm')
    throw Error('Site context is not bound to this issue');
  const root = new THREE.Group(); root.name = 'b3d-context';
  const groups = {};
  const Z = { fill: -40, veg: -20, line: 30, metro: 15 }; // mm: roads just under LVL 0, lines just above it
  const mats = [];
  const lineMat = (color, opacity = 1) => { const m = new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }); mats.push(m); return m; };
  const fillMat = (color, opacity) => { const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }); mats.push(m); return m; };

  // ---------- helpers ----------
  function segmentsGeom(items, z) {
    const a = [];
    for (const it of items) { const p = it.pts; if (!p || p.length < 2) continue; const n = it.closed ? p.length : p.length - 1;
      for (let i = 0; i < n; i++) { const q = p[i], w = p[(i + 1) % p.length]; a.push(q[0], q[1], z, w[0], w[1], z); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); return g;
  }
  const ringArea = p => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
  const inRing = (pt, r) => { let y = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < (b[0] - a[0]) * (pt[1] - a[1]) / (b[1] - a[1]) + a[0]) y = !y; } return y; };
  // even-odd fill of the closed rings of ONE drawing element (same rule as an SVG path with fill-rule evenodd)
  function evenOddShapes(rings) {
    rings = rings.filter(r => r.length > 2 && Math.abs(ringArea(r)) > 1e6 * 0.5); // drop rings under 0.5 sq m (bollard dots)
    const depth = rings.map((r, i) => rings.reduce((d, o, j) => d + (j !== i && Math.abs(ringArea(o)) > Math.abs(ringArea(r)) && inRing(r[0], o) ? 1 : 0), 0));
    const shapes = [];
    rings.forEach((r, i) => {
      if (depth[i] % 2) return;
      const sh = new THREE.Shape(r.map(([x, y]) => new THREE.Vector2(x, y)));
      rings.forEach((h, j) => { if (depth[j] === depth[i] + 1 && inRing(h[0], r)) sh.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y)))); });
      shapes.push(sh);
    });
    return shapes;
  }
  function fillMesh(items, z, mat) {
    const byEl = new Map();
    for (const it of items) if (it.closed) { const k = (it.g || '') + '#' + (it.el != null ? it.el : Math.random()); (byEl.get(k) || byEl.set(k, []).get(k)).push(it.pts); }
    const geoms = [];
    for (const rings of byEl.values()) { const shapes = evenOddShapes(rings); if (shapes.length) { try { geoms.push(new THREE.ShapeGeometry(shapes)); } catch (e) { } } }
    const grp = new THREE.Group();
    for (const g of geoms) { const m = new THREE.Mesh(g, mat); m.position.z = z; m.renderOrder = 1; grp.add(m); }
    return grp;
  }
  function label(text, sub, at, z, color, size) {
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d'), fs = 44, pad = 16;
    ctx.font = 'bold ' + fs + 'px Arial'; const w1 = ctx.measureText(text).width; ctx.font = (fs * 0.62) + 'px Arial'; const w2 = sub ? ctx.measureText(sub).width : 0;
    cv.width = Math.ceil(Math.max(w1, w2) + pad * 2); cv.height = Math.ceil(fs * (sub ? 1.9 : 1.2) + pad * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.86)'; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.fillStyle = color || '#333'; ctx.font = 'bold ' + fs + 'px Arial'; ctx.textBaseline = 'top'; ctx.fillText(text, pad, pad);
    if (sub) { ctx.fillStyle = '#7C2019'; ctx.font = (fs * 0.62) + 'px Arial'; ctx.fillText(sub, pad, pad + fs * 1.15); }
    const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 4;
    const m = new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }); mats.push(m);
    const s = new THREE.Sprite(m); const hMm = (size || 1) * (sub ? 5200 : 3200); s.scale.set(hMm * cv.width / cv.height, hMm, 1);
    s.position.set(at[0], at[1], z); s.renderOrder = 10; return s;
  }
  // label registry (contract v1.4): site labels give way to floor numbers (priority 1). They are ground items, not one floor,
  // so no userData.lvl (a lvl would make them pickable as that floor and hide them under Remove top part).
  const regLabel = (s, name, priority) => { s.name = name; s.userData.labelGroup = 'context';
    try { if (B3D.labels && B3D.labels.register) unreg.push(B3D.labels.register(s, { priority, group: 'context' })); } catch (e) { }
    return s; };
  const unreg = [];
  // root has a negative determinant and y down; sprites are screen-aligned so they read correctly.

  // ---------- layers ----------
  const L = C.layers || {};
  const add = (id, title, obj, on) => { obj.name = 'ctx-' + id; obj.visible = !!on; root.add(obj); groups[id] = obj; };

  if (L.roads) { const g = new THREE.Group(); g.add(fillMesh(L.roads.items, Z.fill, fillMat(0x8c8c8c, 0.55)));
    const ls = new THREE.LineSegments(segmentsGeom(L.roads.items.filter(i => !i.closed || Math.abs(ringArea(i.pts)) > 5e5), Z.line), lineMat(0x6e6e6e, 0.8)); g.add(ls);
    add('roads', 'Roads and paved areas (2D$Roads_h)', g, true); }
  if (L.context) add('context', 'Context lines (kerbs, edges)', new THREE.LineSegments(segmentsGeom(L.context.items, Z.line), lineMat(0x646464, 0.75)), true);
  if (L.parking) add('parking', 'Parking road', new THREE.LineSegments(segmentsGeom(L.parking.items, Z.line + 10), lineMat(0x3a3a3a, 0.9)), true);
  if (L.plot) { const g = new THREE.Group(); g.add(new THREE.LineSegments(segmentsGeom(L.plot.items, Z.line + 20), lineMat(0x930909)));
    // low see-through fence (600 mm) along the drawn plot lines so they read from far away
    const a = []; const H = 600;
    for (const it of L.plot.items) { const p = it.pts, n = it.closed ? p.length : p.length - 1; for (let i = 0; i < n; i++) { const q = p[i], w = p[(i + 1) % p.length]; a.push(q[0], q[1], 0, w[0], w[1], 0, w[0], w[1], H, q[0], q[1], 0, w[0], w[1], H, q[0], q[1], H); } }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.add(new THREE.Mesh(fg, fillMat(0x930909, 0.35)));
    add('plot', 'Plot outline (drawn)', g, true); }
  if (L.metro) { const g = new THREE.Group(); g.add(new THREE.LineSegments(segmentsGeom(L.metro.items, Z.metro + 10), lineMat(0xff1515)));
    for (const b of L.metro.bands || []) { const sh = new THREE.Shape(b.ring.map(([x, y]) => new THREE.Vector2(x, y))); const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), fillMat(0xff1515, 0.22)); m.position.z = Z.metro; g.add(m); }
    for (const t of L.metro.texts || []) g.add(regLabel(label(t.text, 'as drawn (2D$Metro clear zone)', t.at, 2500, '#c00000'), 'ctx-lbl-metro', 2));
    add('metro', 'Metro clear zone (drawn)', g, true); }
  if (L.vegetation) add('vegetation', 'Vegetation (planting areas)', fillMesh(L.vegetation.items, Z.veg, fillMat(0x8fae4a, 0.45)), true);
  if (L.trees && L.trees.items.length) {
    const geo = new THREE.IcosahedronGeometry(1, 1), mat = new THREE.MeshLambertMaterial({ color: 0x5f8f3a, transparent: true, opacity: 0.8 }); mats.push(mat);
    const im = new THREE.InstancedMesh(geo, mat, L.trees.items.length), o = new THREE.Object3D();
    L.trees.items.forEach((t, i) => { const r = Math.max(800, t.rMm || 1500); o.position.set(t.at[0], t.at[1], r * 0.9 + 1500); o.scale.set(r, r, r * 0.9); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    add('trees', 'Trees (symbols)', im, true); }
  // street labels (probable names, never confirmed)
  if (Array.isArray(C.streets) && C.streets.length) {
    const g = new THREE.Group();
    const conf = C.north && C.north.state === 'confirmed';
    for (const s of C.streets) {
      const L2 = s.label || {};
      const t1 = L2.probable ? L2.probable + ' ' + (L2.tenderWidth || '') + (L2.confirmed ? '' : '?') : 'Street';
      const t2 = L2.confirmed ? 'faces ' + (s.facing ? s.facing.compass : '?') + ' · name from tender p461 · width not measured' : 'name not confirmed' + (s.facing ? ' (faces ' + s.facing.compass + ' if Rhino +Y = north)' : '');
      g.add(regLabel(label(t1, t2, s.at, 3000, '#333', 1.8), 'ctx-lbl-street', 1.5));
    }
    add('labels', conf ? 'Street labels (tender names)' : 'Street labels (probable names)', g, true);
  }


  B3D.addToRoot(root);
  const btn=document.createElement('button');
  btn.id='b3jRoads';btn.type='button';btn.textContent='Roads';
  btn.setAttribute('aria-label','Show or hide the ground-level roads and site context');
  document.querySelector('#stage .views').append(btn);
  function sync(){
    const ground=B3D.floors.get(0)?.group.visible===true;
    root.visible=ground&&B3D.urlState.get('roads')!=='0';
    btn.setAttribute('aria-pressed',String(root.visible));btn.classList.toggle('on',root.visible);
    btn.disabled=!ground;btn.title=ground?'Roads and site context from the ground-floor drawing':'Site context is at ground level';
    B3D.requestRender();
  }
  btn.addEventListener('click',()=>{
    B3D.urlState.set('roads',root.visible?'0':null);
    sync(); // toggling context must never move the camera or select a floor
  });
  B3D.on('visibility',sync);B3D.on('state',sync);
  B3D.roads3j={group:root,layers:groups,
    worldBounds:()=>new THREE.Box3().setFromObject(groups.roads),
    state:()=>({visible:root.visible,floor:0,sourceRings:C.layers.roads.items.length,
      pavementRings:C.layers.roads.items.filter(i=>i.closed&&Math.abs(ringArea(i.pts))>500000).length,
      labels:C.streets.map(x=>x.label.probable),siteLayers:Object.keys(groups)})};
  sync();
}
