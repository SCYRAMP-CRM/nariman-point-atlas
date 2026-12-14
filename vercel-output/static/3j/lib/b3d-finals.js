// b3d-finals.js - "Option 3G final (Type 2)" and "Option 3H final (Type 1)" as two revisions of building-3d.html (3D Builder, 8 Dec 2026). Contract: lib/b3d-contract.md v1.12.
// Plate of a floor = its Before outline + that floor's extension marks (3G: the owner's M2 + the after10 G1 / G2 marks, replaced by the straightened GS-n / G2S-n of
// data/extend/option3g-marks-straight.json while that file is there; 3H: the H-n marks of data/extend/option3h-marks.json, or his accepted after11 marks).
// Rooms: on the DRAWN floors (the newest -vN SVG in opt3g-final/ or opt3h-final/, as data/option-files.json lists them) the drawing's own requirement
// outlines (data-req), coloured by department; on the floors not drawn yet the plan's boxes (Option 3 plan layer, lighter). Checks every 45 s and redraws
// without a reload. Viewer only: reads, never writes.
export default async function init(B3D) {
  const HLS = B3D.HLS, SQFT = 10.7639, LAYER = 'fin', POLL_MS = 45000, HEAD_EVERY = 6;
  if (!B3D.addRevision || !B3D.boxes || !HLS) throw new Error('b3d-finals needs the core with B3D.addRevision (contract v1.12)');
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }, esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ESC[c]);
  const nf = (n, d = 0) => n == null || !isFinite(n) ? '—' : Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const num = v => (v == null || v === '' || !isFinite(+v)) ? null : +v;
  const hhmm = d => d ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';

  const FIN = [
    { key: 'opt3gfinal', vk: '3g', folder: 'opt3g-final', label: 'Option 3G final (Type 2)', short: '3G final', type: 'Type 2', plan: 'data/fit/option3-fitall-3g.json' },
    { key: 'opt3hfinal', vk: '3h', folder: 'opt3h-final', label: 'Option 3H final (Type 1)', short: '3H final', type: 'Type 1', plan: 'data/fit/option3h-plan.json' },
    // 3I (accepted by 9 Dec) = 3H + the LVL 1 podium shell + the executive rooms on LVL 48, 51, 52; same H marks (rev 3); no 3I plan file: the 3H plan's boxes stand in on any floor not drawn
    { key: 'opt3ifinal', vk: '3h', folder: 'opt3i-final', label: 'Option 3I', short: '3I', type: 'Type 1', plan: 'data/fit/option3h-plan.json', what: '3I = 3H + the LVL 1 podium shell + the executive rooms on LVL 48, 51 and 52 (accepted by 9 Dec). Same 3H marks (rev 3). Floors 1, 48, 51 and 52 are its own drawings; the others are copies of the latest 3H.' },
    // 3J (9 Dec, data/fit/option3j-order.md) = 3G unchanged + LVL 1 back to the Before drawing (no marks, no rooms) + the LVL 1 items on P2 (extended cantilever to the podium start)
    // on the P2 floors of data/extend/option3j-marks.json. Rooms and the not-drawn boxes as 3G (vk 3g); marks mk 3j = the 3G marks + P2.
    { key: 'opt3jfinal', vk: '3g', mk: '3j', folder: 'opt3j-final', label: 'Option 3J', short: '3J', type: 'Type 2', plan: 'data/fit/option3-fitall-3g.json', noRooms: [1], beforePlan: [1],
      what: '3J = 3G unchanged + LVL 1 back to the Before drawing (empty double-height lobby, no rooms) + the LVL 1 items moved onto P2, the extended cantilever to the podium start, re-planned with each P2 floor as one unit (9 Dec). Other floors are copies of the latest 3G.' },
    // 3K (9 Dec, data/fit/option3k-order.md) = an exact copy of 3J + small floor-wise changes (first: LVL 6). 3J is frozen; 3K reads opt3k-final (CAD Web copies the 3J
    // drawings in as -v1) and option3k-marks.json (Space Planner's copy of option3j-marks.json; until it exists the 3J marks file). copyOf: the plan pop-up shows the 3J drawing
    // of a floor that has no 3K file yet, and says so.
    { key: 'opt3kfinal', vk: '3g', mk: '3k', folder: 'opt3k-final', label: 'Option 3K', short: '3K', type: 'Type 2', plan: 'data/fit/option3-fitall-3g.json', noRooms: [1], beforePlan: [1], copyOf: 'opt3jfinal',
      what: '3K = an exact copy of 3J + small floor-wise changes (9 Dec; the first is LVL 6, not given yet). Until a change is issued every 3K floor is the 3J floor.' }
  ];
  const FBY = Object.fromEntries(FIN.map(f => [f.key, f]));
  const IDX = 'data/option-files.json', FX = 'lib/b3d-finals-files.json', AREAS = 'data/extend/areas.json', FLOORS = 'data/floors.json';
  const MK = { g: 'data/extend/option3g-marks.json', gs: 'data/extend/option3g-marks-straight.json', h: 'data/extend/option3h-marks.json', j: 'data/extend/option3j-marks.json', k: 'data/extend/option3k-marks.json' };   // j: read only once lib/b3d-finals-files.json lists it (no 404 before Space Planner writes it)
  const LEVELS = [...B3D.floors.keys()].sort((a, b) => a - b), NLV = LEVELS.length;
  const S = { j: {}, txt: {}, st: {}, regSig: {}, active: null, files: new Map(), queue: new Set(), loading: false, sel: HLS.newSelection(), anchor: null, q: '', checkedAt: null, changes: [], tick: 0, dbook: {}, dsum: new Map(), seenIdx: null };
  let layer = null, ui = {}, sectionEl = null, reqOrder = [], reqs = new Map(), rebuildT = 0;

  // ---------------------------------------------------------------- reading (no-store; a file that is being written keeps the last good copy)
  async function getJ(url) {
    try {
      const r = await fetch(url + '?t=' + Date.now(), { cache: 'no-store' }); S.st[url] = r.status;
      if (!r.ok) { const had = S.j[url] != null; if (r.status === 404) { S.j[url] = null; S.txt[url] = ''; } return had && r.status === 404; }
      const t = await r.text(); if (t === S.txt[url]) return false;
      let j; try { j = JSON.parse(t); } catch (e) { S.st[url] = 'being written'; return false; }
      S.txt[url] = t; S.j[url] = j; return true;
    } catch (e) { S.st[url] = 0; return false; }
  }
  // floor index: Floor Checklist's option-files.json, merged with 3D Builder's own list of the three final folders (lib/b3d-finals-files.json); per floor the higher -vN wins
  const idxOf = F => { const a = ((S.j[IDX] && S.j[IDX].folders) || {})[F.folder] || {}, b = ((S.j[FX] && S.j[FX].folders) || {})[F.folder] || {}, o = Object.assign({}, a);
    for (const l of Object.keys(b)) if (b[l] && b[l].svg && (!o[l] || !o[l].svg || (+b[l].v || 0) > (+o[l].v || 0))) o[l] = b[l]; return o; };

  // ---------------------------------------------------------------- geometry helpers (registered plan mm)
  const shoe = r => { let a = 0; for (let i = 0; i < r.length; i++) { const q = r[(i + 1) % r.length]; a += r[i][0] * q[1] - q[0] * r[i][1]; } return a / 2; };
  const sqmOf = r => Math.abs(shoe(r)) / 1e6;
  const bbox = r => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of r) { if (p[0] < x0) x0 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[0] > x1) x1 = p[0]; if (p[1] > y1) y1 = p[1]; } return [x0, y0, x1, y1]; };
  function pip(x, y, r) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
  function overlapSqm(p, r) {   // sampled on a 0.5 m grid inside the common box (marks only touch the facade, so this is small)
    const a = bbox(p), b = bbox(r), x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]), x1 = Math.min(a[2], b[2]), y1 = Math.min(a[3], b[3]); if (x1 <= x0 || y1 <= y0) return 0;
    let n = 0; for (let x = x0 + 250; x < x1; x += 500) for (let y = y0 + 250; y < y1; y += 500) if (pip(x, y, p) && pip(x, y, r)) n++; return n * 0.25;
  }

  // ---------------------------------------------------------------- the marks of a floor
  const okP = a => a && Array.isArray(a.polygon) && a.polygon.length >= 3;
  const optIs = (a, re) => [].concat(a.option || []).some(o => re.test(String(o)));
  const covers = (a, l) => l >= (num(a.fromLvl) != null ? +a.fromLvl : 0) && l <= (num(a.toLvl) != null ? +a.toLvl : 59);
  const grp = a => String(a.group || String(a.id).split('-')[0]).toUpperCase();
  const areasOf = u => (S.j[u] && Array.isArray(S.j[u].areas) ? S.j[u].areas : []);
  function pick(list, lvl) {   // per group: the per-floor mark (X-n) first, else the whole mark covering the floor
    const by = new Map(); for (const a of list) { if (!okP(a) || !covers(a, lvl)) continue; const g = grp(a), per = /-\d+$/.test(String(a.id)), c = by.get(g); if (!c || (per && !c.per)) by.set(g, { a, per }); }
    return [...by.values()].map(x => x.a);
  }
  const straight3g = () => areasOf(MK.gs).filter(okP);
  const acc3g = () => areasOf(AREAS).filter(a => okP(a) && /^G\d/i.test(String(a.id)) && optIs(a, /^(after10|3g)$/i));
  const acc3h = () => areasOf(AREAS).filter(a => okP(a) && /^H\d*(-\d+)?$/i.test(String(a.id)) && optIs(a, /^(after11|3h)$/i));
  const P2RE = /^P2(-\d+)?$/i;
  const mkFile = mk => mk === '3k' && S.j[MK.k] ? MK.k : MK.j;   // 3K: option3k-marks.json once Space Planner writes it, else the 3J file (3K = 3J)
  function p2On(lvl, mk) {   // 3J / 3K: P2 (areas.json, unchanged) on the P2 floors of Space Planner's marks file; none before that file exists; never on LVL 1
    const mf = mkFile(mk), j = S.j[mf]; if (!j || lvl === 1) return [];
    const u = j.use3K || j.use3J || {}, top = [u.p2DrawnOnLvls, u.p2Floors, j.p2Floors, j.p2FloorsUsed, j.floorsUsed, j.p2 && j.p2.floors].find(Array.isArray), only = top ? top.map(Number) : null;   // Space Planner: use3J.p2DrawnOnLvls
    if (Array.isArray(u.p2NotUsedOnLvls) && u.p2NotUsedOnLvls.map(Number).includes(lvl)) return [];
    const onL = a => { if (only && !only.includes(lvl)) return false; const fl = [a.floors, a.lvls, a.levels, a.usedOn].find(Array.isArray); return fl ? fl.map(Number).includes(lvl) : (only ? true : covers(a, lvl)); };
    let list = areasOf(mf).filter(a => okP(a) && (P2RE.test(String(a.id)) || String(a.group || '').toUpperCase() === 'P2') && onL(a));
    if (!list.length && only && only.includes(lvl)) { const base = areasOf(AREAS).find(a => okP(a) && String(a.id).toUpperCase() === 'P2'); if (base) list = [base]; }
    return pick(list.map(a => Object.assign({}, a, { group: 'P2', fromLvl: lvl, toLvl: lvl, derived: false })), lvl);
  }
  const p2Floors = mk => LEVELS.filter(l => p2On(l, mk).length);
  const polySig = a => JSON.stringify((a.polygon || []).map(p => [Math.round(+p[0]), Math.round(+p[1])]));
  function changed3k(lvl) {   // 3K floor changes: a non-P2 mark in option3k-marks.json that is new or differs from option3j-marks.json (replaces the mark of the same id)
    if (!S.j[MK.k] || !S.j[MK.j]) return [];
    const jm = new Map(areasOf(MK.j).filter(okP).map(a => [String(a.id).toUpperCase(), polySig(a)]));
    return areasOf(MK.k).filter(a => okP(a) && !P2RE.test(String(a.id)) && String(a.group || '').toUpperCase() !== 'P2' && covers(a, lvl) && jm.get(String(a.id).toUpperCase()) !== polySig(a)).map(a => Object.assign({}, a, { change3k: true }));
  }
  function marksOn(vk, lvl) {
    if (vk === '3j') return lvl === 1 ? [] : marksOn('3g', lvl).concat(p2On(lvl, '3j'));   // LVL 1 = the Before drawing (9 Dec)
    if (vk === '3k') { if (lvl === 1) return []; const ms = marksOn('3g', lvl).concat(p2On(lvl, '3k'));   // 3K = 3J + its floor changes
      for (const c of changed3k(lvl)) { const i = ms.findIndex(m => String(m.id).toUpperCase() === String(c.id).toUpperCase()); if (i >= 0) ms.splice(i, 1, c); else ms.push(c); }
      return ms; }
    if (vk === '3g') {
      const m2 = areasOf(AREAS).find(a => okP(a) && String(a.id).toUpperCase() === 'M2'), acc = acc3g();
      const der = areasOf(MK.g).filter(a => okP(a) && /^G\d/i.test(String(a.id))).map(a => Object.assign({}, a, { derived: true }));
      const ms = pick((m2 ? [Object.assign({}, m2, { group: 'M2' })] : []).concat(acc.length ? acc : der), lvl);
      for (const s of straight3g().filter(a => covers(a, lvl))) {   // Space Planner's / Compare Builder's straightened marks replace the mark they straighten on that floor
        const from = String((s.straight && s.straight.from) || '').toUpperCase(), i = ms.findIndex(m => String(m.id).toUpperCase() === from || grp(m) === from);
        const st = Object.assign({}, s, { straightened: true, derived: true }); if (i >= 0) ms.splice(i, 1, st); else ms.push(st);
      }
      return ms;
    }
    const acc = acc3h().map(a => Object.assign({}, a, { group: 'H' }));
    const file = areasOf(MK.h).filter(a => okP(a) && /^H(-\d+)?$/i.test(String(a.id))).map(a => Object.assign({}, a, { group: 'H', derived: !(a.accepted === true || a.approved === true) }));
    return pick(acc.length ? acc.concat(file.filter(m => !acc.some(x => covers(x, +m.fromLvl)))) : file, lvl);
  }
  function marksWords(F) {
    if (F.mk === '3k') { const pf = p2Floors('3k'), ch = LEVELS.filter(l => changed3k(l).length), mf = mkFile('3k');
      return 'the 3J marks: the 3G marks (as 3G) + P2 ' + (pf.length ? 'on LVL ' + pf.join(', ') : 'on no floor yet') + ' (' + mf + (mf === MK.j ? ', until Space Planner writes ' + MK.k : '') + ')' + (ch.length ? ' + the 3K changes on LVL ' + ch.join(', ') : '; no 3K floor change marked yet'); }
    if (F.mk === '3j') { const pf = p2Floors('3j'); return 'the 3G marks (as 3G) + P2, the extended cantilever to the podium start (areas.json, unchanged), ' + (S.j[MK.j] ? (pf.length ? 'on LVL ' + pf.join(', ') : 'on no floor yet') + ' (data/extend/option3j-marks.json)' : 'once Space Planner names the P2 floors in data/extend/option3j-marks.json (not written yet)') + '; LVL 1 = the Before outline, no marks and no rooms'; }
    if (F.vk === '3g') return straight3g().length ? "the straightened Type 2 marks (GS-n for M2 / G1, G2S-n for G2; derived, waiting for the owner's Accept; areas.json untouched)" : "the owner's Type 2 mark M2 (LVL 0-49) + G1 / G2 (" + (acc3g().length ? 'option after10, accepted' : 'derived, not yet accepted') + ', LVL 50-59)';
    return 'the 3H marks H-n (Type 1, one per floor; ' + (acc3h().length ? "the owner's accepted after11 marks where he accepted them" : "derived from his M1, waiting for his Accept") + ')';
  }

  // ---------------------------------------------------------------- the two revisions (plates), re-registered when a mark or the drawn list changes
  function register() {
    for (const F of FIN) {
      // 3J's catalogue, plans and plates travel together. Other revisions still use their own live marks.
      if (F.key === 'opt3jfinal' && B3D.view3j) {
        const {release,model}=B3D.view3j, sig='release:'+release.id;
        F.drawn=model.levels.slice();
        if (S.regSig[F.key]===sig) continue;
        const floors=Object.fromEntries(model.levels.map(l=>{
          const p=model.floors[l];
          return [l,{kind:p.rings.length?'final':'none',source:release.mode==='preview'?'Option 3J preview outline':'Option 3J reviewed outline',
            rings:p.rings,areaSqm:p.areaSqm,registered:true,drawn:true}];
        }));
        S.regSig[F.key]=sig;
        B3D.addRevision({key:F.key,label:release.label,short:F.short,kind:'final',state:'built',folder:F.folder,
          chip:'Floor outline',badge:F.drawn.length+'/'+NLV,note:release.mode==='preview'?'Preview drawings for reference.':'Reviewed drawings.'},floors);
        continue;
      }
      const idx = idxOf(F), floors = {}, drawn = [];
      for (const lvl of LEVELS) {
        const e = idx[lvl] || idx[String(lvl)]; if (e && e.svg) drawn.push(lvl);
        const b = B3D.getRing(lvl, 'before'); if (!b) { floors[lvl] = { kind: 'none', source: 'none', reason: 'Before has no outline on this floor, so there is no plate to extend.' }; continue; }
        const ms = marksOn(F.mk || F.vk, lvl); let add = 0; const rings = b.rings.map(r => r.map(p => [p[0], p[1]]));
        for (const m of ms) { const p = m.polygon.map(q => [+q[0], +q[1]]), prev = grp(m) === 'P2' ? rings.slice(b.rings.length) : []; rings.push(p); add += Math.max(0, sqmOf(p) - b.rings.reduce((s, r) => s + overlapSqm(p, r), 0) - prev.reduce((s, r) => s + overlapSqm(p, r), 0)); }
        floors[lvl] = { kind: 'final', source: ms.length ? 'Before outline + mark ' + ms.map(m => m.id).join(' + ') : ((F.noRooms || []).includes(lvl) && lvl === 1 ? 'Before outline (LVL 1 = the Before drawing, double-height lobby, 9 Dec)' : 'Before outline (no ' + F.type + ' mark on this floor)'), file: e && e.svg ? F.folder + '/' + e.svg : null,
          rings, areaSqm: +(b.areaSqm + add).toFixed(2), beforeSqm: b.areaSqm, marksSqm: +add.toFixed(2), marks: ms.map(m => String(m.id)), derivedMarks: ms.filter(m => m.derived).map(m => String(m.id)), registered: true, approx: true, drawn: !!e, notes: [] };
      }
      F.drawn = drawn;
      const V = { key: F.key, label: F.label, short: F.short, kind: 'final', state: 'built', folder: F.folder, badge: drawn.length + '/' + NLV, chip: 'Before outline + marks',
        note: (F.what ? F.what + ' ' : '') + 'Drawn ' + drawn.length + ' of ' + NLV + ' floors so far (' + F.folder + '/, the newest -vN of each floor; checked every ' + POLL_MS / 1000 + ' s, no reload needed). Plate = the Before outline + ' + marksWords(F) + '; not the drawing\'s own outline. Rooms: the drawn floors show the drawing\'s requirement outlines, coloured by department; the floors not drawn yet show the plan\'s boxes, lighter.' };
      const sig = V.note + JSON.stringify(floors);
      if (S.regSig[F.key] !== sig) { S.regSig[F.key] = sig; B3D.addRevision(V, floors); }
    }
  }

  // ---------------------------------------------------------------- reading a drawn floor's rooms (data-req outlines; markup differs from drawer to drawer)
  const ZONE_RE = /^(M\d|H\d*|G\d+|GS|G2S|P\d|L\d+)(-\d+)?$/i, GEO_RE = /^(path|polygon|polyline|rect)$/i;
  const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
  function parseTf(s) {
    let m = [1, 0, 0, 1, 0, 0];
    for (const f of String(s).matchAll(/(\w+)\s*\(([^)]*)\)/g)) {
      const v = f[2].trim().split(/[\s,]+/).map(Number), n = f[1]; let t = null;
      if (n === 'matrix' && v.length >= 6) t = v.slice(0, 6); else if (n === 'translate') t = [1, 0, 0, 1, v[0] || 0, v[1] || 0]; else if (n === 'scale') t = [v[0], 0, 0, v.length > 1 ? v[1] : v[0], 0, 0];
      else if (n === 'rotate') { const a = (v[0] || 0) * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), cx = v[1] || 0, cy = v[2] || 0; t = [c, sn, -sn, c, cx - c * cx + sn * cy, cy - sn * cx - c * cy]; }
      if (t && t.every(isFinite)) m = mul(m, t);
    }
    return m;
  }
  function matOf(el) { let m = [1, 0, 0, 1, 0, 0]; for (let p = el; p && p.nodeType === 1 && p.localName !== 'svg'; p = p.parentNode) { const t = p.getAttribute('transform'); if (t) m = mul(parseTf(t), m); } return m; }
  const ARGS = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  function pathRing(d) {   // the biggest subpath of a path; curves taken to their end points
    const t = String(d).match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []; const subs = []; let cur = [], x = 0, y = 0, sx = 0, sy = 0, cmd = '', i = 0;
    while (i < t.length) {
      if (/^[a-zA-Z]$/.test(t[i])) { cmd = t[i++]; if (cmd === 'Z' || cmd === 'z') { if (cur.length) subs.push(cur); cur = []; x = sx; y = sy; continue; } }
      else if (!cmd) { i++; continue; }
      const C = cmd.toUpperCase(), rel = cmd !== C, na = ARGS[C]; if (na == null) { i++; continue; } if (i + na > t.length) break;
      const a = t.slice(i, i + na).map(Number); i += na; if (a.some(v => !isFinite(v))) break;
      if (C === 'M') { if (cur.length) subs.push(cur); x = rel ? x + a[0] : a[0]; y = rel ? y + a[1] : a[1]; sx = x; sy = y; cur = [[x, y]]; cmd = rel ? 'l' : 'L'; continue; }
      if (C === 'H') x = rel ? x + a[0] : a[0]; else if (C === 'V') y = rel ? y + a[0] : a[0]; else { x = rel ? x + a[na - 2] : a[na - 2]; y = rel ? y + a[na - 1] : a[na - 1]; }
      cur.push([x, y]);
    }
    if (cur.length) subs.push(cur);
    let best = null, ba = 0;
    for (const s0 of subs) { const r = s0.slice(); if (r.length > 2) { const p = r[0], q = r[r.length - 1]; if (Math.abs(p[0] - q[0]) < 1 && Math.abs(p[1] - q[1]) < 1) r.pop(); } if (r.length < 3) continue; const a = Math.abs(shoe(r)); if (a > ba) { ba = a; best = r; } }
    return best;
  }
  function ringOfEl(g) {
    const n = g.localName.toLowerCase(); let pts = null;
    if (n === 'rect') { const x = +g.getAttribute('x') || 0, y = +g.getAttribute('y') || 0, w = +g.getAttribute('width') || 0, h = +g.getAttribute('height') || 0; if (w > 0 && h > 0) pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]; }
    else if (n === 'polygon' || n === 'polyline') { const v = String(g.getAttribute('points') || '').trim().split(/[\s,]+/).map(Number); pts = []; for (let i = 0; i + 1 < v.length; i += 2) if (isFinite(v[i]) && isFinite(v[i + 1])) pts.push([v[i], v[i + 1]]); }
    else if (n === 'path') pts = pathRing(g.getAttribute('d') || '');
    if (!pts || pts.length < 3) return null;
    const m = matOf(g); if (m[0] === 1 && m[1] === 0 && m[2] === 0 && m[3] === 1 && m[4] === 0 && m[5] === 0) return pts;
    return pts.map(p => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]);
  }
  const attrUp = (el, n) => { for (let p = el; p && p.nodeType === 1; p = p.parentNode) { const v = p.getAttribute(n); if (v) return v; } return ''; };
  const regOf = lvl => { const f = B3D.outlines && B3D.outlines.floors[lvl], e = f && f.v && f.v.before && f.v.before.registration; return e ? [+e.dxMm || 0, +e.dyMm || 0] : [0, 0]; };
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  // an unnamed room group (data-req="" and no name attribute, e.g. 3G LVL 17) is named by its own text label: the tspans that are not sizes or notes
  function textName(el) { const t = el.querySelector('text'); if (!t) return ''; const ts = [...t.querySelectorAll('tspan')].map(x => x.textContent.trim()).filter(Boolean);
    const parts = (ts.length ? ts : [t.textContent.trim()]).filter(s => !/^\(|\d\s*X\s*\d|SQ\.?\s*(M|FT)\b/i.test(s)); return parts.join(' ').replace(/\s+/g, ' ').trim().slice(0, 60); }
  function parseRooms(text, lvl) {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('the SVG could not be read');
    const reg = regOf(lvl), raw = [];
    // rooms: every [data-req] element, plus rooms drawn as data-kind="room" with no requirement tag anywhere on or around them (some drawers:
    // <g data-kind="room" data-space="cabin" data-dept="DCM" data-grade="C"><path data-label=...>); those get a key made of department, grade and space
    const cands = [...doc.querySelectorAll('[data-req]')];
    const reqAnc = el => { for (let p = el.parentElement; p; p = p.parentElement) { const v = p.getAttribute && p.getAttribute('data-req'); if (v != null && !ZONE_RE.test(String(v).trim())) return true; } return false; };
    for (const el of doc.querySelectorAll('[data-kind="room"]:not([data-req])')) if (!el.querySelector('[data-req]') && !reqAnc(el)) cands.push(el);
    for (const el of cands) {
      let tn = ''; const own = el.hasAttribute('data-req'), kidLab = own ? null : el.querySelector('[data-label],[data-name],[data-room]');
      let req = own ? String(el.getAttribute('data-req') || '').trim() : [attrUp(el, 'data-dept'), el.getAttribute('data-grade') ? 'grade ' + el.getAttribute('data-grade') : '', el.getAttribute('data-space') || ''].filter(Boolean).join(' ');
      if (!own && req && !el.getAttribute('data-space')) req += ' room';
      const tender = !!req; if (own && req && ZONE_RE.test(req)) continue;
      const nm0 = el.getAttribute('data-label') || el.getAttribute('data-name') || el.getAttribute('data-room') || el.getAttribute('data-req-label') || (kidLab && (kidLab.getAttribute('data-label') || kidLab.getAttribute('data-name') || kidLab.getAttribute('data-room'))) || el.getAttribute('data-space') || (el.getAttribute('data-kind') === 'corr' ? 'Corridor' : '') || (own && !req && !GEO_RE.test(el.localName) ? (tn = textName(el)) : '');
      if (!req) { if (!nm0) continue; req = (!own ? 'room: ' : tn && nm0 === tn ? 'no requirement tag: ' : 'not in the tender: ') + clean(nm0).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 40); }
      const geo = GEO_RE.test(el.localName); let els;
      if (geo) els = [el]; else { const kids = [...el.querySelectorAll('[data-req]')]; if (kids.some(c => String(c.getAttribute('data-req') || '').trim()) || (!tender && kids.length)) continue; els = [...el.querySelectorAll('path,polygon,polyline,rect')]; }
      let rings = []; for (const g of els) { const r = ringOfEl(g); if (r) { const a = sqmOf(r); if (a >= 0.5) rings.push({ r, a }); } }
      if (!rings.length) continue;
      if (!geo) { rings.sort((p, q) => q.a - p.a); const keep = []; for (const x of rings) { const bb = bbox(x.r), cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2; if (!keep.some(k => pip(cx, cy, k.r))) keep.push(x); } rings = keep; }   // a group: the room outline, not the furniture inside it
      const name = nm0 || attrUp(el, 'data-req-label') || req;
      const ae = !own && !geo && els.length === 1 ? els[0] : el, sqmA = num(ae.getAttribute('data-net-sqm')) != null ? num(ae.getAttribute('data-net-sqm')) : num(ae.getAttribute('data-area-sqm')), sqftA = num(ae.getAttribute('data-net-sqft')) != null ? num(ae.getAttribute('data-net-sqft')) : num(ae.getAttribute('data-area-sqft'));
      for (const { r, a } of rings) raw.push({ req, name: clean(name), sqm: rings.length === 1 ? (sqmA != null ? sqmA : sqftA != null ? sqftA / SQFT : a) : a, ring: r.map(p => [p[0] - reg[0], p[1] - reg[1]]), group: !geo, deptAttr: attrUp(el, 'data-dept'), space: attrUp(el, 'data-space') || el.getAttribute('data-kind') || '', grade: el.getAttribute('data-grade') || '', made: !own });
    }
    const roomReq = new Set(raw.filter(x => !x.group).map(x => x.req)), seen = new Set(), out = [], bk = x => bbox(x.ring).map(v => Math.round(v / 20)).join(',');   // a requirement drawn room by room: its group outline is not drawn again
    const tagged = new Set(raw.filter(x => !x.made).map(bk));   // a made-up key never doubles a room that carries a real data-req
    for (const x of raw) { if (x.group && !x.made && roomReq.has(x.req)) continue; if (x.made && tagged.has(bk(x))) continue; const k = x.req + '|' + bk(x); if (seen.has(k)) continue; seen.add(k); out.push(x); }
    return out;
  }

  // ---------------------------------------------------------------- departments (floors.json + the plan's department moves), colour per department
  const COMMON = /corr|passage|lobby|toilet|\bwc\b|washroom|pantry|caf[eé]|collab|vendor|servic|recept|\bps\b|print|store|lounge|dining|kitchen|canteen|refuge|\blift|stair|shaft|electric|server|\bups\b|\bahu\b|maint|housekeep|first aid|creche|gym|library|auditorium|banquet|residen|protocol|dispensar|parking|security|spine|circulation|visitor|waiting|mother|prayer|locker|sick|janitor|plant|garbage/i;
  const DCOL = ['#6F8FB0', '#C27D5B', '#76A066', '#A07CB5', '#C9A040', '#4F9E97', '#B86F82', '#8C8F4A', '#6F7FC0', '#C48A3E', '#4F8A6E', '#B0727A', '#8A6FA8', '#9BA65A', '#5B93B3', '#B9875F', '#7A9C8E', '#A86A9A', '#6E8D5A', '#C29A6A', '#7D7FB0', '#9E7B57', '#5E9A7C', '#B5795B', '#8D9DBE', '#A3A35A'];
  const COMMONC = { name: 'Shared / common (circulation, toilets, pantry, café, services, building-wide rooms)', color: '#B4A992' }, OTHERC = { name: 'Other (the plan puts no department on that floor)', color: '#8C8375' };
  const normName = s => String(s || '').toLowerCase().replace(/\b(dept|department|of|and|the)\b/g, ' ').replace(/[^a-z]+/g, ' ').trim();
  function deptBook(F) {
    const sigk = (S.txt[FLOORS] || '').length + '|' + (S.txt[F.plan] || '').length; if (S.dbook[F.key] && S.dbook[F.key].sig === sigk) return S.dbook[F.key];
    const depts = ((S.j[FLOORS] && S.j[FLOORS].depts) || []).slice().sort((a, b) => (a.sr || 0) - (b.sr || 0));
    const moves = (S.j[F.plan] && S.j[F.plan].departmentPlan && Array.isArray(S.j[F.plan].departmentPlan.moves)) ? S.j[F.plan].departmentPlan.moves : [];
    const list = depts.map((d, i) => {
      const w = normName(d.name).split(' ').filter(Boolean), acr = w.map(x => x[0]).join('').toUpperCase(), keys = new Set([acr, 'D' + acr, w.join('').toUpperCase()]), lv = new Set((d.lvls || []).map(Number));
      for (const m of moves) if (m && normName(m.dept) === normName(d.name)) { if (m.key) keys.add(String(m.key).toUpperCase()); for (const l of [].concat(m.from || [])) lv.delete(+l); for (const l of [].concat(m.to || [])) lv.add(+l); }
      return { name: d.name, color: DCOL[i % DCOL.length], keys, pre: (w[0] || '').slice(0, 3).toUpperCase(), lv };
    });
    return S.dbook[F.key] = { sig: sigk, list, onFloor: l => list.filter(d => d.lv.has(l)) };
  }
  function byTok(tok, book) { tok = String(tok || '').toUpperCase(); if (tok.length < 2) return null; return book.list.find(d => d.keys.has(tok)) || (tok.length >= 4 && tok.length <= 5 ? book.list.find(d => d.pre.length === 3 && tok.startsWith(d.pre)) : null) || null; }
  function deptOf(x, lvl, book) {   // shared spaces first (drawers tag them differently), then the drawing's data-dept, the requirement key, the plan's department on that floor
    const txt = x.name + ' ' + x.req + ' ' + x.space; if (COMMON.test(txt) && !/cabin|workstation|\bws\b/i.test(txt)) return COMMONC;
    if (x.deptAttr) { const a = x.deptAttr, d = book.list.find(q => normName(q.name) === normName(a)) || byTok(a.split(/[-_\s.:]/)[0], book); if (d) return d; if (COMMON.test(a)) return COMMONC; }
    const d2 = byTok(String(x.req).split(/[-_\s.:]/)[0], book); if (d2) return d2;
    const fd = book.onFloor(lvl); return fd.length ? fd[0] : OTHERC;
  }

  // ---------------------------------------------------------------- drawn floors of the revision shown: fetch (nearest to the selected floor first), parse, draw
  const activeF = () => FBY[S.active] || null;
  function pumpFiles(forceKeys) {
    const F = activeF(); if (!F) return; const idx = idxOf(F); let gone = false;
    if (F.key==='opt3jfinal' && B3D.view3j?.release.mode==='reviewed') return;
    for (const [k, c] of S.files) if (k.startsWith(F.key + '|') && !(idx[c.lvl] && idx[c.lvl].svg)) { S.files.delete(k); gone = true; }
    for (const l of F.drawn || []) { const e = idx[l], k = F.key + '|' + l, c = S.files.get(k); if (!c || c.file !== e.svg || (forceKeys && forceKeys.has(k))) S.queue.add(k); }
    if (gone) scheduleRebuild();
    if (S.queue.size) loadNext();
  }
  async function loadNext() {
    if (S.loading) return; S.loading = true;
    try {
      while (S.queue.size) {
        const F = activeF(); if (!F) { S.queue.clear(); break; }
        const c0 = B3D.selected != null ? B3D.selected : 30, keys = [...S.queue].filter(k => k.startsWith(F.key + '|')); if (!keys.length) { S.queue.clear(); break; }
        keys.sort((a, b) => Math.abs(+a.split('|')[1] - c0) - Math.abs(+b.split('|')[1] - c0));
        const k = keys[0]; S.queue.delete(k); const lvl = +k.split('|')[1], e = idxOf(F)[lvl]; if (!e || !e.svg) continue;
        const old = S.files.get(k), rec = { lvl, file: e.svg, url: F.folder + '/' + e.svg, rooms: null, err: null, bytes: 0, mod: '', gen: old && old.file === e.svg ? (old.gen || 0) + 1 : 0, at: new Date() };
        try { const r = await fetch(rec.url + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); rec.bytes = +r.headers.get('content-length') || 0; rec.mod = r.headers.get('last-modified') || ''; const t = await r.text(); rec.rooms = (F.noRooms || []).includes(lvl) ? [] : parseRooms(t, lvl); }
        catch (er) { rec.err = String(er.message || er); rec.rooms = []; }
        S.files.set(k, rec); scheduleRebuild(); pushO3(); drawPanel();
        if (old && old.file === e.svg && rec.gen && B3D.revisionOf && B3D.revisionOf(lvl) === F.key && B3D.applyDisplay) B3D.applyDisplay();   // the same file name rewritten: redraw its plan on the slab
        await new Promise(r => setTimeout(r, 20));
      }
    } finally { S.loading = false; }
  }
  async function headCheck() {   // a drawing rewritten under the same name (no new -vN): compare size / date
    const F = activeF(); if (!F) return; const force = new Set();
    for (const [k, c] of S.files) { if (!k.startsWith(F.key + '|') || !c.url || (!c.bytes && !c.mod)) continue; try { const r = await fetch(c.url + '?t=' + Date.now(), { method: 'HEAD', cache: 'no-store' }); if (!r.ok) continue; const b = +r.headers.get('content-length') || 0, m = r.headers.get('last-modified') || ''; if ((c.bytes && b && b !== c.bytes) || (c.mod && m && m !== c.mod)) force.add(k); } catch (e) { } }
    if (force.size) { note(F, [...force].map(k => +k.split('|')[1]), 'rewritten'); pumpFiles(force); }
  }
  function pushO3() {   // the Option 3 plan layer draws the plan's boxes on the floors without drawn rooms (not drawn yet, or a drawing with no data-req outlines)
    const F = activeF(); if (!F || !B3D.option3 || typeof B3D.option3.finalMode !== 'function') return;
    const skip = []; for (const l of F.drawn || []) { const c = S.files.get(F.key + '|' + l); if (!c || c.rooms == null || c.rooms.length) skip.push(l); }
    for (const l of F.noRooms || []) if (!skip.includes(l)) skip.push(l);   // 3J LVL 1: the Before shell, no plan boxes
    try { B3D.option3.finalMode({ vk: F.vk, key: F.key, label: F.label, skip }); } catch (e) { console.error('b3d-finals option3', e); }
  }
  const scheduleRebuild = () => { clearTimeout(rebuildT); rebuildT = setTimeout(rebuild, 120); };
  const shortName = s => s.length > 34 ? s.slice(0, 33) + '…' : s;
  function rebuild() {
    const F = activeF(); if (!F) return; if (!layer) layer = B3D.boxes.layer(LAYER, { selectFloor: false, tip: tipOf });
    const book = deptBook(F), items = [], dsum = new Map(); reqs = new Map(); let n = 0;
    const recs = [...S.files.entries()].filter(([k, c]) => k.startsWith(F.key + '|') && c.rooms && c.rooms.length && B3D.floors.get(c.lvl) && (!B3D.revisionOf || B3D.revisionOf(c.lvl) === F.key)).map(x => x[1]).sort((a, b) => a.lvl - b.lvl);
    for (const c of recs) c.rooms.forEach((x, i) => {
      const d = deptOf(x, c.lvl, book); x.dept = d.name;
      if (!reqs.has(x.req)) reqs.set(x.req, { req: x.req, names: new Map(), rooms: 0, sqm: 0, floors: new Set(), depts: new Set(), idx: n++ });
      const q = reqs.get(x.req); q.rooms++; q.sqm += x.sqm; q.floors.add(c.lvl); q.depts.add(d.name); q.names.set(x.name, (q.names.get(x.name) || 0) + 1);
      const ds = dsum.get(d.name) || { d, sqm: 0, n: 0, floors: new Set() }; ds.sqm += x.sqm; ds.n++; ds.floors.add(c.lvl); dsum.set(d.name, ds);
      items.push({ lvl: c.lvl, ring: x.ring, label: shortName(x.name) + ' · ' + nf(x.sqm, 1) + ' sq m', req: x.req, neutral: d.color, base: 'slab', sqm: x.sqm, sqft: x.sqm * SQFT, room: x, dept: d.name, file: c.file, id: c.lvl + ':' + i });
    });
    for (const q of reqs.values()) q.name = [...q.names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    reqOrder = [...reqs.values()].sort((a, b) => a.idx - b.idx).map(q => q.req); S.dsum = dsum;
    layer.set(items, { state: 'unselected' }); pruneSel(); restyle(); drawPanel();
  }
  function tipOf(it, lvl) { if (B3D.client) return HLS.tipText(lvl, it.room.name) + ' · ' + nf(it.sqm, 1) + ' sq m (' + nf(it.sqft, 0) + ' sq ft) · ' + String(it.dept || '').replace(/\s*\(.*$/, ''); return HLS.tipText(lvl, it.room.name) + ' · ' + nf(it.sqm, 1) + ' sq m (' + nf(it.sqft, 0) + ' sq ft) · ' + it.dept + (/^not in the tender: /.test(it.req) ? ' · not a tender requirement' : ' · requirement ' + it.req) + ' · drawn in ' + it.file; }
  function restyle() {
    if (!layer) return; const none = !S.sel.order.length;
    layer.update(it => { const c = S.sel.col[it.req]; if (c) return { state: 'selected', color: c, showLabel: true }; if (none) return { state: 'selected', color: it.neutral, showLabel: B3D.selected === it.lvl }; return { state: 'unselected', neutral: it.neutral, showLabel: false }; });
    drawList(); drawHud();
  }
  function pruneSel() { const keep = S.sel.order.filter(k => reqs.has(k)); if (keep.length !== S.sel.order.length && reqs.size) { const n = HLS.newSelection(); for (const k of keep) { n.order.push(k); n.col[k] = S.sel.col[k]; } S.sel = n; saveLink(); } }
  function click(req, ev, fromList) { if (!req) return; S.sel = HLS.selectClick(S.sel, req, ev, { keys: reqOrder, anchor: S.anchor }); S.anchor = req; saveLink(); restyle(); if (fromList && S.sel.col[req] && layer) layer.fit(it => it.req === req); }

  // ---------------------------------------------------------------- which revision is shown
  function syncActive() {
    const k = FBY[B3D.rev] ? B3D.rev : null;
    if (k === S.active) { if (k) { pumpFiles(); pushO3(); scheduleRebuild(); } drawPanel(); return; }
    S.active = k;
    if (!k) { if (layer) layer.clear(); reqs = new Map(); reqOrder = []; S.queue.clear(); if (B3D.option3 && B3D.option3.finalMode) try { B3D.option3.finalMode(null); } catch (e) { console.error('b3d-finals option3', e); } drawPanel(); drawHud(); return; }
    pumpFiles(); pushO3(); rebuild();   // the section stays as the user left it (contract v1.10a)
  }
  function note(F, lvls, what) { const t = new Date(); for (const l of lvls) S.changes.unshift({ t, k: F.short, lvl: l, what }); S.changes = S.changes.slice(0, 8); }
  function diffIdx(prev) {   // floors that landed or got a new -vN since the last check (for the "latest" line)
    for (const F of FIN) { const a = (prev && prev[F.folder]) || {}, b = idxOf(F); const neu = [], upd = []; for (const l of Object.keys(b)) { if (!a[l]) neu.push(+l); else if (a[l].svg !== b[l].svg) upd.push(+l); } if (neu.length) note(F, neu, 'drawn'); for (const l of upd) note(F, [l], 'now ' + b[l].svg); }
  }

  // ---------------------------------------------------------------- poll
  let polling = false;
  async function poll(first) {
    if (polling || (!first && document.hidden)) return; polling = true;
    try {
      const prevIdx = S.j[IDX] || S.j[FX] ? JSON.parse(JSON.stringify(Object.fromEntries(FIN.map(F => [F.folder, idxOf(F)])))) : null;
      const ch = await Promise.all([getJ(IDX), getJ(AREAS), getJ(MK.g), getJ(MK.gs), getJ(MK.h), getJ(FX)]);
      for (const mf of [MK.j, MK.k]) { if (S.j[FX] && S.j[FX].files && S.j[FX].files[mf]) ch.push(await getJ(mf)); else if (S.j[mf]) { S.j[mf] = null; S.txt[mf] = ''; ch.push(true); } }
      if (first || S.tick % 5 === 0) await Promise.all([getJ(FLOORS), ...[...new Set(FIN.map(F => F.plan))].map(getJ)]);
      S.checkedAt = new Date(); S.tick++;
      if ((ch[0] || ch[5]) && prevIdx && !first) diffIdx(prevIdx);
      if (first || ch.some(Boolean)) register();
      if (S.active) { pumpFiles(); pushO3(); if (S.tick % HEAD_EVERY === 0) headCheck(); }
      drawPanel();
    } catch (e) { console.error('b3d-finals poll', e); } finally { polling = false; }
  }

  // ---------------------------------------------------------------- link: x.fr = selected requirements (the revision itself is the core's r=)
  function saveLink() { B3D.urlState.set('fr', S.active && S.sel.order.length ? S.sel.order.map(encodeURIComponent).join('~') : null); }
  function readLink() { const r = B3D.urlState.get('fr'), sel = HLS.newSelection(); if (r) for (const k of String(r).split('~').map(decodeURIComponent)) if (!sel.col[k]) { sel.col[k] = HLS.nextColor(sel); sel.order.push(k); } S.sel = sel; }

  // ---------------------------------------------------------------- panel (right bar, just under Revision)
  const css = document.createElement('style'); css.textContent = `
    #finbox .fst{font-size:12px;margin:8px 0;padding:7px 9px;border-radius:8px;background:var(--card2);border-left:4px solid var(--gold);color:var(--ink2)} #finbox .fst.ok{border-left-color:var(--ok)}
    #finbox .fgo{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0} #finbox .fgo button{font:inherit;font-size:12px;font-weight:600;border:1px solid var(--line);background:var(--card2);color:var(--ink2);border-radius:999px;padding:6px 12px;min-height:36px;cursor:pointer} #finbox .fgo button.on{background:var(--brick);border-color:var(--brick);color:#fff}
    #finbox .fstrip{display:flex;flex-wrap:wrap;gap:2px;margin:6px 0} #finbox .fstrip b{display:inline-flex;align-items:center;justify-content:center;width:24px;height:22px;font-size:9.5px;font-weight:600;border-radius:3px;border:1px solid var(--line);background:var(--card2);color:var(--mut);cursor:pointer;font-variant-numeric:tabular-nums}
    #finbox .fstrip b.d{background:var(--brick);border-color:var(--brick);color:#fff} #finbox .fstrip b.z{background:var(--gold);border-color:var(--gold);color:#2E2A24} #finbox .fstrip b.w{background:#d9b3ae;border-color:#d9b3ae;color:#2E2A24} #finbox .fstrip b.sel{outline:2px solid var(--ink);outline-offset:1px}
    #finbox .frq{display:flex;gap:6px;align-items:center;padding:6px 8px;border-bottom:1px solid var(--line);font-size:12px;cursor:pointer;min-height:36px;border-left:5px solid transparent} #finbox .frq:hover{background:#f3e9d6} #finbox .frq.on{background:#fbf0ec} #finbox .frq b{font-weight:600;min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap} #finbox .frq span{color:var(--ink2);white-space:nowrap;font-variant-numeric:tabular-nums}
    #finbox .fdl{display:flex;align-items:center;gap:6px;font-size:11.5px;padding:2px 0} #finbox .fdl i{flex:0 0 12px;width:12px;height:12px;border-radius:3px} #finbox .fdl em{font-style:normal;flex:1;min-width:0} #finbox .fdl span{color:var(--ink2);white-space:nowrap;font-variant-numeric:tabular-nums}
    #finhud{display:none} #finhud.show{display:block;max-width:340px} #finhud .k{font-size:10px;letter-spacing:1.3px;text-transform:uppercase;color:var(--mut);font-weight:700} #finhud .s{font-size:11.5px;color:var(--ink2)} @media (max-width:600px){#finhud .s.m{display:none}}`;
  if (!B3D.client3j) document.head.appendChild(css);
  function buildPanel() {
    const el = document.createElement('div'); el.id = 'finbox';
    el.innerHTML = `<div class="sub">The drawn options as revisions (also in Revision above). Plate = the Before outline + the option's marks; rooms = the drawn floors' requirement outlines, by department. Floors not drawn yet: the plan's boxes, lighter.</div>
      <div class="fgo" id="fingo"></div>
      <div class="fst" id="finst"></div>
      <div class="lab2">Floors (tap one to open it: the floors above are hidden)</div><div class="fstrip" id="finfl"></div>
      <div class="btns"><button type="button" class="btn" id="finall">Show all floors again</button></div>
      <div class="small mut" id="finflk"></div>
      <div class="lab2">Departments on the drawn floors</div><div id="finlg"></div>
      <div class="lab2">Requirements on the drawn floors</div>
      <input type="search" id="finq" placeholder="Find a room or requirement" aria-label="Find a room or requirement on the drawn floors">
      <div class="btns"><button type="button" class="btn" id="finfit">Zoom to selection</button><button type="button" class="btn" id="finclr">Clear selection</button></div>
      <div class="flist" id="finlist" style="max-height:260px"></div>
      <div class="small mut" id="finhint" style="margin-top:6px"></div>`;
    sectionEl = B3D.panel.addSection('finals', 'Option 3G / 3H final, 3I, 3J and 3K (drawn floors)', el, { order: 11 });
    const q = id => el.querySelector('#' + id); ui = { go: q('fingo'), st: q('finst'), fl: q('finfl'), flk: q('finflk'), lg: q('finlg'), q: q('finq'), fit: q('finfit'), clr: q('finclr'), list: q('finlist'), hint: q('finhint') };
    ui.go.addEventListener('click', e => { const b = e.target.closest('button[data-fk]'); if (!b) return; if (b.dataset.fk === S.active) { if (B3D.setRevision) B3D.setRevision('before'); } else if (B3D.setRevision) B3D.setRevision(b.dataset.fk); });
    ui.fl.addEventListener('click', e => { const b = e.target.closest('b[data-l]'); if (!b) return; const l = +b.dataset.l; if (B3D.select) B3D.select(l); if (B3D.topCut) B3D.topCut.set(l); setTimeout(() => { if (layer && !layer.fit(it => it.lvl === l) && B3D.fitSelected) B3D.fitSelected(); }, 60); drawPanel(); });
    el.querySelector('#finall').addEventListener('click', () => { if (B3D.topCut) B3D.topCut.set(null); });
    ui.q.addEventListener('input', () => { S.q = ui.q.value.trim().toLowerCase(); drawList(); });
    ui.fit.addEventListener('click', () => { if (layer) layer.fit(S.sel.order.length ? (it => !!S.sel.col[it.req]) : null); });
    ui.clr.addEventListener('click', () => { S.sel = HLS.newSelection(); S.anchor = null; saveLink(); restyle(); });
    ui.list.addEventListener('click', e => { const r = e.target.closest('.frq'); if (r) click(r.dataset.k, e, true); });
    ui.hint.textContent = matchMedia('(pointer:coarse)').matches ? 'Tap a room or a row to light its requirement. Tap it again to switch it off.' : 'Click a room or a row to light its requirement. Ctrl-click lights several, Shift-click takes a range, click again to switch off.';
    const hud = document.querySelector('.hud'); if (hud) { const h = document.createElement('div'); h.className = 'chipbox'; h.id = 'finhud'; hud.appendChild(h); ui.hud = h; }
  }
  function drawPanel() {
    if (!ui.st) return; const F = activeF();
    ui.go.innerHTML = FIN.map(f => `<button type="button" data-fk="${f.key}" class="${f.key === S.active ? 'on' : ''}" title="${esc(f.label)}">${esc(f.short)} · ${(f.drawn || []).length}/${NLV} drawn</button>`).join('');
    const latest = S.changes.length ? '<br><b>Latest:</b> ' + S.changes.slice(0, 3).map(c => hhmm(c.t) + ' ' + esc(c.k) + ' LVL ' + c.lvl + ' ' + esc(c.what)).join(' · ') : '';
    if (!F) {
      ui.st.className = 'fst'; ui.st.innerHTML = 'Pick <b>3G final</b>, <b>3H final</b>, <b>3I</b>, <b>3J</b> or <b>3K</b> (here or in Revision) to see the drawn floors. Drawn so far: ' + FIN.map(f => esc(f.short) + ' ' + (f.drawn || []).length + ' of ' + NLV).join(', ') + '.' + (S.checkedAt ? '<br>Checked ' + hhmm(S.checkedAt) + ', every ' + POLL_MS / 1000 + ' s.' : '') + latest;
      ui.fl.innerHTML = ''; ui.flk.textContent = ''; ui.lg.innerHTML = ''; drawList(); drawHud(); return;
    }
    const recs = (F.drawn || []).map(l => S.files.get(F.key + '|' + l)), withRooms = recs.filter(c => c && c.rooms && c.rooms.length).length, loading = recs.filter(c => !c || c.rooms == null).length;
    const noReq = (F.drawn || []).filter(l => { const c = S.files.get(F.key + '|' + l); return c && c.rooms && !c.rooms.length; }), rooms = recs.reduce((s, c) => s + (c && c.rooms ? c.rooms.length : 0), 0);
    const st = straight3g().length && F.vk === '3g' ? '<br><b>Marks:</b> the straightened marks file (option3g-marks-straight.json) is used: derived, waiting for the owner\'s Accept.' : '';
    ui.st.className = 'fst ok';
    ui.st.innerHTML = '<b>' + esc(F.label) + '</b> is shown. ' + (F.what ? esc(F.what) + ' ' : '') + (!(F.drawn || []).length ? '<b>' + esc(F.folder) + '/ has no drawings yet;</b> they appear here by themselves as they land. ' : '') + '<b>Drawn ' + (F.drawn || []).length + ' of ' + NLV + ' floors.</b> Rooms read from ' + withRooms + ' drawing' + (withRooms === 1 ? '' : 's') + ' (' + nf(rooms) + ' room outlines)' + (loading ? ', ' + loading + ' still loading' : '') + '.'
      + (noReq.length ? '<br><b>No requirement outlines (data-req) in the drawing of LVL ' + noReq.join(', ') + ':</b> the plan\'s boxes are shown there instead.' : '')
      + '<br>Plate = the Before outline + ' + esc(marksWords(F)) + '.' + st
      + '<br>Checked ' + hhmm(S.checkedAt) + ', every ' + POLL_MS / 1000 + ' s; new floors appear without a reload.' + latest;
    const dl = new Set(F.drawn || []);
    ui.fl.innerHTML = LEVELS.slice().reverse().map(l => { const c = S.files.get(F.key + '|' + l), cls = !dl.has(l) ? '' : !c || c.rooms == null ? 'w' : c.rooms.length ? 'd' : 'z'; return `<b data-l="${l}" class="${cls}${B3D.selected === l ? ' sel' : ''}" title="LVL ${l}${dl.has(l) ? ' · drawn: ' + esc(idxOf(F)[l].svg) + (c && c.rooms ? ' · ' + c.rooms.length + ' room outlines' : ' · loading') : ' · not drawn yet (plan boxes)'}">${l}</b>`; }).join('');
    ui.flk.innerHTML = '<span style="color:var(--brick)">■</span> drawn, rooms from the drawing · <span style="color:var(--gold)">■</span> drawn, no room outlines in it · <span style="color:#d9b3ae">■</span> loading · □ not drawn yet';
    const ds = [...S.dsum.values()].sort((a, b) => b.sqm - a.sqm);
    ui.lg.innerHTML = ds.length ? ds.map(x => `<div class="fdl"><i style="background:${x.d.color}"></i><em>${esc(x.d.name)}</em><span>${nf(x.sqm, 0)} sq m · ${x.floors.size} fl.</span></div>`).join('') + '<div class="small mut" style="margin-top:4px">Department per room: the drawing\'s data-dept where it has one, else the requirement key, else the department the plan puts on that floor (floors.json + the plan\'s department moves). Circulation, toilets, pantry, café and building-wide rooms are shared.</div>' : '<div class="small mut">No room outlines read yet.</div>';
    drawList(); drawHud();
  }
  function drawList() {
    if (!ui.list) return; if (!S.active || !reqs.size) { ui.list.innerHTML = '<div style="padding:10px;font-size:12px;color:var(--mut)">' + (S.active ? 'Nothing read yet.' : 'Pick 3G final or 3H final.') + '</div>'; return; }
    const q = S.q, rows = reqOrder.map(k => reqs.get(k)).filter(r => r && (!q || (r.name + ' ' + r.req + ' ' + [...r.depts].join(' ')).toLowerCase().includes(q)));
    ui.list.innerHTML = rows.length ? rows.slice(0, 400).map(r => { const c = S.sel.col[r.req], lv = [...r.floors].sort((a, b) => a - b), span = lv.length > 3 ? 'LVL ' + lv[0] + '…' + lv[lv.length - 1] : 'LVL ' + lv.join(', ');
      return `<div class="frq${c ? ' on' : ''}" data-k="${esc(r.req)}" style="${c ? 'border-left-color:' + c : ''}" title="${esc(r.name)} · requirement ${esc(r.req)} · ${esc([...r.depts].join(', '))}"><b>${esc(r.name)}</b><span>${r.rooms}× · ${nf(r.sqm, 1)} sq m · ${esc(span)}</span></div>`; }).join('') : '<div style="padding:10px;font-size:12px;color:var(--mut)">No match.</div>';
  }
  function drawHud() {
    if (!ui.hud) return; const F = activeF(); ui.hud.classList.toggle('show', !!F);
    if (F) { const fst = B3D.option3 && B3D.option3.finalState ? B3D.option3.finalState() : null, skip = new Set(((fst && fst.skip) || []).map(Number)), dr = new Set((F.drawn || []).map(Number));
      const noRooms = LEVELS.filter(l => dr.has(l) && !skip.has(l)), notDrawn = LEVELS.filter(l => !dr.has(l)), lv = a => a.length > 6 ? a.slice(0, 6).join(', ') + ' …' : a.join(', ');
      const tail = !noRooms.length && !notDrawn.length ? 'every floor: its drawn rooms, by department' : 'rooms by department' + (notDrawn.length ? ' · not drawn yet (' + notDrawn.length + '): plan boxes, lighter' : '') + (noRooms.length ? ' · no room outlines in the drawing: LVL ' + lv(noRooms) + (notDrawn.length ? '' : ' (plan boxes there, lighter)') : '');
      ui.hud.innerHTML = '<div class="k">' + esc(F.label) + (B3D.client ? '' : ' · drawn ' + (F.drawn || []).length + '/' + NLV) + '</div><div class="s">' + (S.sel.order.length ? S.sel.order.length + ' requirement' + (S.sel.order.length > 1 ? 's' : '') + ' lit' : 'click a room to light its requirement') + '</div>' + (B3D.client ? '' : '<div class="s m" style="color:var(--mut)">' + esc(tail) + '</div>'); }
  }

  // ---------------------------------------------------------------- wiring
  const finOf = rev => FBY[rev] || (() => { const v = ((B3D.outlines && B3D.outlines.versions) || []).find(x => x.key === rev); return v && v.folder ? FIN.find(f => f.folder === v.folder) || null : null; })();   // also an outlines.json revision of a final folder
  B3D.planRooms = (text, lvl, rev) => {   // the core's "Plan + requirements" pop-up: requirement outlines of any drawing, in the drawing's own coordinates, department colours as the 3D boxes
    lvl = +lvl; const F = finOf(rev);
    if (F && (F.noRooms || []).includes(lvl)) return { rooms: [], none: B3D.client ? 'LVL ' + lvl + ' is the double-height lobby: it has no rooms.' : F.label + ': LVL ' + lvl + ' is the Before drawing (empty double-height lobby), with no rooms (9 Dec).' };
    const book = deptBook(F || FIN[0]), reg = regOf(lvl), cp = F && F.copyOf && FBY[F.copyOf], e0 = F && idxOf(F)[lvl];
    const note = cp && (!e0 || !e0.svg) && idxOf(cp)[lvl] && idxOf(cp)[lvl].svg ? F.label + ': LVL ' + lvl + ' has no ' + F.folder + ' file yet (CAD Web copies the ' + cp.short + ' drawings in as -v1), so this is the ' + cp.label + ' drawing; ' + F.short + ' = ' + cp.short + ' on this floor until a change is issued.' : null;
    return { note, rooms: parseRooms(text, lvl).map(x => { const d = deptOf(x, lvl, book); return { req: x.req, name: x.name, sqm: x.sqm, dept: d.name, color: d.color, ring: x.ring.map(p => [p[0] + reg[0], p[1] + reg[1]]) }; }),
      none: F ? null : 'This drawing has no requirement outlines (data-req). The requirement rows of this floor are on the floor page (Floor page ↗) and in the floor panel (By Requirements).' };
  };
  B3D.planOutlineRing = ringOfEl;
  B3D.planFile = (lvl, rev) => { const F = finOf(rev); if (!F) return null;
    const issue = B3D.client3j || B3D.view3j;
    if (rev === 'opt3jfinal') return issue?.model.floors[lvl]?.file ? new URL('../'+issue.model.floors[lvl].file, import.meta.url).pathname : null;
    if (B3D.client3j) return null;
    const e = idxOf(F)[lvl]; if (!e || !e.svg) { if ((F.beforePlan || []).includes(+lvl)) return 'plans/LVL-' + (+lvl) + '.svg'; const cp = F.copyOf && FBY[F.copyOf]; return cp ? B3D.planFile(lvl, cp.key) : null; } const c = S.files.get(F.key + '|' + lvl); return F.folder + '/' + e.svg + (c && c.file === e.svg && c.gen ? '?g=' + c.gen : ''); };
  // Client bundles ship the issued 3J massing/file map, not private inputs or other options.
  // Reuse only this module's drawing parser. Plans load only for floors the visitor opens.
  if (B3D.client3j) { B3D.applyDisplay(); return; }
  B3D.on('boxpick', p => { if (p.layer !== LAYER || !p.item) return; click(p.item.req, p.event, false); });
  B3D.on('revision', () => syncActive());
  B3D.on('state', () => { readLink(); syncActive(); restyle(); });
  B3D.on('select', () => { restyle(); if (S.active) drawPanel(); });
  if (B3D.onReset) B3D.onReset(() => { S.sel = HLS.newSelection(); S.anchor = null; saveLink(); restyle(); }, { name: 'finals' });
  buildPanel(); readLink();
  await poll(true);   // registers both revisions now (a link with r=opt3gfinal / r=opt3hfinal is applied by the core when they arrive)
  syncActive(); drawPanel();
  setInterval(() => poll(false), POLL_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.checkedAt && Date.now() - S.checkedAt > POLL_MS) poll(false); });
  B3D.finals = {
    revisions: FIN.map(f => f.key), poll: () => poll(false),
    state: () => ({ active: S.active, checkedAt: S.checkedAt, drawn: Object.fromEntries(FIN.map(f => [f.key, (f.drawn || []).slice()])), loaded: [...S.files.entries()].filter(([k]) => S.active && k.startsWith(S.active + '|')).map(([, c]) => ({ lvl: c.lvl, file: c.file, rooms: c.rooms ? c.rooms.length : null, err: c.err })), queue: S.queue.size, items: layer ? layer.count() : 0, reqs: reqs.size, selected: S.sel.order.slice(), depts: [...S.dsum.values()].map(x => ({ name: x.d.name, sqm: +x.sqm.toFixed(1), rooms: x.n })), changes: S.changes.map(c => ({ t: c.t.toISOString(), k: c.k, lvl: c.lvl, what: c.what })), problems: Object.entries(S.st).filter(([, v]) => v !== 200).map(([u, v]) => u + ': ' + v) }),
    click: (req, ev) => click(req, ev || {}), layer: () => layer,
    apply3jRelease:()=>register()
  };
}
