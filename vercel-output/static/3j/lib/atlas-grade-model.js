// Search → Grades hierarchy: the pure data model. No DOM, no network, so Node runs the same code the drawer runs.
//
// A "unit" is one documented line under a (department, grade, level) triple. Four kinds, never merged by similarity:
//   tender  a department's Grade places on a floor, from the pinned tender schedule (Annexure I floor evidence). Floor only.
//   block   a drawing block the plan audit lists as verified (its own audited id). Highlights on the plan.
//   index   a named room / item of the Search index (placement not proven unless the audit says so). Floor, plus the
//           existing exact-id footprint when the audit lists that id.
//   role    a documented role group of the index ("Grade D cabins (each)"): a requirement with NO department. Listed apart.
// Nothing is derived from geometry, and no department is guessed: a department appears only when the index row, the audit
// entry or the tender row states it. The one convenience is a display-only merge: an audited block and an index room that
// carry the very same drawn name on the very same floor (exactly one of each) show as ONE line, with the block's own
// verified id; the index row never becomes "verified" through it.
import { category } from './atlas-requirements-ui.js';

export const norm = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Same department written two ways ("...Operation..." / "...Operations..."): compare singular word stems only.
export const looseKey = s => norm(s).split(' ').map(w => w.length > 4 && w.endsWith('s') ? w.slice(0, -1) : w).join(' ');
export const GRADE_ORDER = ['A', 'B', 'C', 'D', 'E', 'F', 'III', 'IV', 'CONTRACT'];
export const gradeText = g => g === 'CONTRACT' ? 'Contract' : String(g).length === 1 ? 'Grade ' + g : 'Class ' + g;
const gradeRank = g => { const i = GRADE_ORDER.indexOf(g); return i < 0 ? 99 : i; };

// Grade letters a drawn / index name states: "Grade D cabins", "C GRADE CABIN 9", "GRADE C/B OFFICER'S FLAT".
export function gradesIn(name) {
  const out = new Set(), t = String(name || '');
  for (const m of t.matchAll(/\bgrade\s+([a-f](?:\s*[/&,]\s*[a-f])*)(?![a-z0-9])/gi)) for (const c of m[1].matchAll(/[a-f]/gi)) out.add(c[0].toUpperCase());
  for (const m of t.matchAll(/\b([a-f])\s+grade\b/gi)) out.add(m[1].toUpperCase());
  return [...out].sort((a, b) => gradeRank(a) - gradeRank(b));
}

export const ROLE = Object.freeze({ key: '~role', name: 'Documented role group (no department stated)', pseudo: 1 });
export const NONE = Object.freeze({ key: '~none', name: 'Department not stated', pseudo: 2 });

const num = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const fmt = n => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 }).format(n);
const plural = (n, one, many = one + 's') => fmt(n) + ' ' + (n === 1 ? one : many);

// rows    drawer rows (normalized index rows)           depts   departmentTable(index rows)
// blocks  [{id,lvl,name,department,sqft}] | null        tender  [{deptName,grade,reported[],source,schedule}] | null
export function buildUnits({ rows, depts, blocks, tender, floorName }) {
  const units = []; let uid = 0;
  const table = new Map(depts.entries.map(e => [looseKey(e.full), e]));
  const byName = name => { const e = table.get(looseKey(name)); return { key: looseKey(e ? e.full : name), name: e ? e.full : name, source: e ? e.source : '' }; };
  const bySource = src => { if (!src) return null; const full = depts.full(src), e = table.get(looseKey(full)); return { key: looseKey(full), name: full, source: src }; };
  const push = (u, d, extraTerms = []) => {
    const dept = d || NONE;
    Object.assign(u, { uid: ++uid, deptKey: dept.key, deptName: dept.name, deptSource: dept.source || '', pseudo: dept.pseudo || 0 });
    u.search = norm([u.label, u.pseudo ? '' : u.deptName, ...(u.deptSource ? depts.terms(u.deptSource) : []), gradeText(u.grade), u.grade + ' grade',
      u.lvl == null ? '' : floorName(u.lvl) + ' level ' + u.lvl + ' floor ' + u.lvl, ...extraTerms].join(' '));
    units.push(u);
  };

  const gradeRows = rows.filter(r => r.kind !== 'floor' && r.kind !== 'department' && category(r) === 0);
  // exact same drawn name on the same floor, exactly one index room and exactly one audited block: one displayed line
  const key = (lvl, name) => lvl + '|' + norm(name);
  const roomCount = new Map(), blockCount = new Map(), roomAt = new Map();
  for (const r of gradeRows) if (r.kind === 'room' && r.lvl != null) { const k = key(r.lvl, r.name); roomCount.set(k, (roomCount.get(k) || 0) + 1); roomAt.set(k, r); }
  for (const b of blocks || []) { const k = key(b.lvl, b.name); blockCount.set(k, (blockCount.get(k) || 0) + 1); }
  const twin = new Map(), merged = new Set();
  for (const b of blocks || []) { const k = key(b.lvl, b.name); if (roomCount.get(k) === 1 && blockCount.get(k) === 1) { twin.set(b.id, roomAt.get(k)); merged.add(roomAt.get(k)); } }

  for (const r of gradeRows) {
    if (merged.has(r)) continue;
    const role = r.kind === 'requirement';
    const d = role ? ROLE : bySource(r.dept);
    const parts = [role ? 'Requirement' : (r.kind === 'room' ? 'Index room' : 'Index item'), role ? 'no department stated' : null,
      role ? null : (r.r?.placement === 'drawn' ? null : 'block not proven'), r.area == null ? null : 'Required ' + fmt(r.area) + ' sq ft', r.req].filter(Boolean);
    for (const g of gradesIn(r.name)) push({ kind: role ? 'role' : 'index', grade: g, lvl: r.lvl, label: r.label || r.name, parts, row: r, action: role ? 'Show floor' : 'Show on plan' }, d, [role ? 'role group requirement' : '']);
  }
  for (const b of blocks || []) {
    const t = twin.get(b.id);
    let d = b.department ? bySource(b.department) : null, from = b.department ? 'department in the plan audit' : '';
    if (!d && t && t.dept) { d = bySource(t.dept); from = 'department from the requirements index'; }
    const parts = ['Drawing block verified', num(b.sqft) ? fmt(b.sqft) + ' sq ft measured' : null, from || null].filter(Boolean);
    for (const g of gradesIn(b.name)) push({ kind: 'block', grade: g, lvl: b.lvl, label: b.name, parts, block: b, action: 'Show block' }, d, ['drawing block verified']);
  }
  for (const t of tender || []) {
    const d = byName(t.deptName);
    for (const e of t.reported || []) {
      if (!Number.isInteger(e?.level)) continue;
      const assigned = num(e.assignedCount), drawn = num(e.drawnCount), n = assigned ?? drawn;
      const parts = ['Tender schedule', e.kind === 'reported-drawn' ? (drawn != null ? 'reported drawn ' + fmt(drawn) : 'reported drawn') : 'assigned here · not reported drawn',
        assigned != null && e.kind === 'reported-drawn' && assigned !== drawn ? 'assigned ' + fmt(assigned) : null, t.source?.page ? 'p. ' + t.source.page : null].filter(Boolean);
      push({ kind: 'tender', grade: t.grade, lvl: e.level, label: n != null ? plural(n, gradeText(t.grade) + ' place', gradeText(t.grade) + ' places') : gradeText(t.grade) + ' places', parts, evidence: e, locations: t.locations || [], action: 'Show units' }, d, ['tender schedule']);
    }
  }
  return units;
}

export function filterUnits(units, { tokens = [], floor = '', dept = '', grade = '' } = {}) {
  return units.filter(u => (!grade || u.grade === grade) && (!floor || floor === (u.lvl == null ? 'none' : String(u.lvl))) &&
    (!dept || u.deptSource === dept) && tokens.every(t => u.search.includes(t)));
}

const nat = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const KIND = ['tender', 'block', 'index', 'role'];
const lvlCmp = (a, b) => (a == null) - (b == null) || a - b;     // floors in natural numeric order, basements first; "no floor" last
export const unitCmp = (a, b) => KIND.indexOf(a.kind) - KIND.indexOf(b.kind) || nat(a.label, b.label);
const deptCmp = (a, b) => (a.pseudo || 0) - (b.pseudo || 0) || nat(a.name, b.name);
const gradeCmp = (a, b) => gradeRank(a) - gradeRank(b) || nat(a, b);

const group = (list, f) => { const m = new Map(); for (const x of list) { const k = f(x); (m.get(k) || m.set(k, []).get(k)).push(x); } return m; };
const levelsOf = list => new Set(list.map(u => u.lvl));

// view 'dept':  Department (full name) → Grade → Level → units
// view 'grade': Grade → Level → Department (full name) → units          (each unit also names its department)
export function buildTree(units, view, floorName) {
  const lvlLabel = l => l == null ? 'No floor stated' : floorName(l);
  const levelNode = (list, prefix, grade) => ({ type: 'level', key: prefix + '|l' + (list[0].lvl ?? 'none'), lvl: list[0].lvl, label: lvlLabel(list[0].lvl), grade, count: list.length, units: list.slice().sort(unitCmp) });
  if (view === 'grade') {
    return [...group(units, u => u.grade)].sort((a, b) => gradeCmp(a[0], b[0])).map(([g, gl]) => {
      const key = 'g|' + g;
      const children = [...group(gl, u => u.lvl)].sort((a, b) => lvlCmp(a[0], b[0])).map(([, ll]) => {
        const n = levelNode(ll, key, g);
        n.groups = [...group(ll, u => u.deptKey)].map(([k, ul]) => ({ key: k, name: ul[0].deptName, pseudo: ul[0].pseudo, units: ul.slice().sort(unitCmp) })).sort(deptCmp);
        n.named = n.groups.some(x => !x.pseudo);
        n.sub = plural(n.count, 'unit') + ' · ' + plural(n.groups.length, 'group');
        return n;
      });
      const depts = new Set(gl.filter(u => !u.pseudo).map(u => u.deptKey));
      return { type: 'grade', key, label: gradeText(g), grade: g, count: gl.length, children, sub: plural(children.length, 'floor') + ' · ' + plural(depts.size, 'department') };
    });
  }
  return [...group(units, u => u.deptKey)].map(([dk, dl]) => {
    const key = 'd|' + dk;
    const children = [...group(dl, u => u.grade)].sort((a, b) => gradeCmp(a[0], b[0])).map(([g, gl]) => {
      const gkey = key + '|g' + g;
      const kids = [...group(gl, u => u.lvl)].sort((a, b) => lvlCmp(a[0], b[0])).map(([, ll]) => { const n = levelNode(ll, gkey, g); n.sub = plural(n.count, 'unit'); return n; });
      return { type: 'grade', key: gkey, label: gradeText(g), grade: g, count: gl.length, children: kids, sub: plural(kids.length, 'floor') + ' · ' + plural(gl.length, 'unit') };
    });
    return { type: 'dept', key, label: dl[0].deptName, name: dl[0].deptName, pseudo: dl[0].pseudo, count: dl.length, children, sub: plural(children.length, 'grade') + ' · ' + plural(levelsOf(dl).size, 'floor') };
  }).sort(deptCmp);
}
