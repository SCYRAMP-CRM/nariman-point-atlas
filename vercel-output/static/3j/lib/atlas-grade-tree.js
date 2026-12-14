// Search → Grades hierarchy: tools (View by Grade / View by Department + grade filter) and the disclosure tree.
// The drawer (lib/b3d-3j-directory.js) calls render() instead of its flat list while "Grades" is the active Search tab and a
// hierarchy view is chosen. Every unit is selected through the drawer's one existing pick path (activate), so the selected-
// requirement strip, "Loading plan…", the camera freeze and the plan highlight behave exactly as for a flat result.
// Expanding a disclosure only shows or hides its own panel: no re-render, no scroll jump, no pick. Show floor is its own button.
import { validateTenderTotals } from './atlas-tender-total-data.js';
import { readVerifiedAtlasEntries } from './atlas-verified-pack.js';
import { assetUrl, fileSha, isSha, publicText, readModel } from './option3j-release.js';
import { departmentTable } from './atlas-req-labels.js';
import { category } from './atlas-requirements-ui.js';
import { buildTree, buildUnits, filterUnits, gradeText, GRADE_ORDER } from './atlas-grade-model.js';

const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null && txt !== '') e.textContent = txt; return e; };
const VIEWS = [['grade', 'View by Grade'], ['dept', 'View by Department']];
const KNOWN = new Set();   // ids of every audited outline on every floor
const plural = (n, one, many = one + 's') => new Intl.NumberFormat('en-IN').format(n) + ' ' + (n === 1 ? one : many);

// Read-only supporting data, all bound to this release. Either may be missing: the tree then lists what it has and says so.
async function loadExtras(release) {
  const model = await readModel(release);
  const blocksP = (async () => {
    const out = []; let failed = 0, next = 0; const levels = Array.from({ length: 63 }, (_, i) => i - 3);
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (;;) {
        const lvl = levels[next++]; if (lvl === undefined) return;
        try {
          for (const e of await readVerifiedAtlasEntries(release, model, lvl)) { KNOWN.add(e.id);
            const name = publicText(e.name);
            if (name && category({ name }) === 0) out.push({ id: e.id, lvl, name, department: publicText(e.department), sqft: Number(e.drawingSqFt) });
          }
        } catch { failed++; }
      }
    }));
    if (failed === levels.length) throw Error('audit unavailable');
    return { list: out, failed };
  })();
  const tenderP = (async () => {
    const pin = document.querySelector('script[data-atlas-total]')?.dataset.totalSha256 || '';
    if (!isSha(pin)) throw Error('no schedule installed');
    const r = await fetch(assetUrl('data/3j-tender-totals.json'), { cache: 'no-store', redirect: 'error', credentials: 'same-origin', signal: AbortSignal.timeout(9000) });
    if (!r.ok) throw Error('schedule unavailable');
    const bytes = await r.arrayBuffer();
    if (bytes.byteLength < 10 || bytes.byteLength > 3 * 1024 * 1024 || await fileSha(bytes) !== pin) throw Error('schedule pin mismatch');
    const checked = validateTenderTotals(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)), release, model);
    return checked.schedules.filter(s => s.type === 'grades').flatMap(s => s.rows.filter(x => x.dept && x.grade && x.reported.length)
      .map(x => ({ deptName: x.dept.name, grade: x.grade, reported: x.reported, locations: x.locations, source: x.source, schedule: s.title })));
  })();
  const [b, t] = await Promise.allSettled([blocksP, tenderP]);
  return { blocks: b.status === 'fulfilled' ? b.value.list : null, blocksFailed: b.status === 'fulfilled' ? b.value.failed : 0, tender: t.status === 'fulfilled' ? t.value : null };
}

export function mountGradeTree({ host: R, count: T, after, release, getRows, floorName, activate, isActive, onChange }) {
  let view = 'grade', grade = '', extras = null, extrasState = 'idle', cache = null, seq = 0, active = false;
  const open = new Map(), viewScroll = new Map(), floorRows = new Map();
  const tools = el('div', 'atlasGradeTools'); tools.hidden = true;
  const seg = el('div', 'atlasSeg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Grades view');
  // One compact control for the grade filter keeps the results area tall (the drawer is a fixed 42% of the phone height).
  const gradeBox = el('label', 'atlasGradeSel'), gradeSel = el('select'); gradeSel.dataset.gradeSelect = ''; gradeSel.setAttribute('aria-label', 'Filter by grade');
  gradeBox.append(el('span', '', 'Grade'), gradeSel);
  gradeSel.addEventListener('change', () => { grade = gradeSel.value; onChange(true); });
  for (const [v, t] of VIEWS) {
    const b = el('button', 'btn'); b.type = 'button'; b.dataset.gradeView = v; b.setAttribute('aria-label', t);
    if (t.startsWith('View by ')) { b.append(el('span', 'atlasViewPrefix', 'View by '), t.slice(8)); } else b.textContent = t;   // phones drop the "View by " prefix
    b.addEventListener('click', () => { if (v === view) return; viewScroll.set(view, R.scrollTop); view = v; onChange(false); R.scrollTop = viewScroll.get(view) || 0; });
    seg.append(b);
  }
  tools.append(seg, gradeBox); after.after(tools);
  let chipSig = '';
  const drawerEl = R.closest('.atlasRequirementDrawer');
  const mark = () => drawerEl?.classList.toggle('atlasGradeTreeOn', active && view !== 'list');

  function ensure() {
    if (extrasState !== 'idle') return;
    extrasState = 'loading';
    loadExtras(release).then(x => { extras = x; extrasState = 'done'; }, () => { extras = { blocks: null, tender: null, blocksFailed: 0 }; extrasState = 'done'; })
      .finally(() => { if (active && view !== 'list') onChange(false); });
  }
  function units() {
    const rows = getRows();
    if (cache && cache.rows === rows && cache.extras === extras) return cache;
    const depts = departmentTable(rows.map(r => r.r));
    cache = { rows, extras, depts, units: buildUnits({ rows, depts, blocks: extras?.blocks || null, tender: extras?.tender || null, floorName }) };
    return cache;
  }
  const floorRow = lvl => floorRows.get(lvl) || (floorRows.set(lvl, getRows().find(r => r.kind === 'floor' && r.lvl === lvl) ||
    { id: 'floor-' + lvl, name: floorName(lvl), label: floorName(lvl), dept: '', deptLabel: '', lvl, kind: 'floor', search: '', r: {} }), floorRows.get(lvl));
  // The outlines a tender row stands for on its floor: the audited drawing blocks of the same grade there that belong to its
  // department; blocks whose department the drawing does not state are matched by grade and floor.
  // via 'catalog' = the row's own verified (credited) footprints; via 'blocks' = drawn blocks matched by grade and department
  const unitInfo = u => {
    if (u.kind !== 'tender' || u.lvl == null) return { ids: [], via: '' };
    // the catalog first: the verified footprint locations of this row on this floor (audited ids only); block matching is the fallback
    const cat = [...new Set((u.locations || []).filter(l => l.kind === 'footprint' && l.level === u.lvl && KNOWN.has(l.id)).map(l => l.id))];
    if (cat.length) return { ids: cat, via: 'catalog' };
    const same = units().units.filter(x => x.kind === 'block' && x.lvl === u.lvl && x.grade === u.grade);
    const own = same.filter(x => x.deptSource === u.deptSource && !x.pseudo);
    return { ids: [...new Set((own.length ? own : same.filter(x => x.pseudo)).map(x => x.block.id))], via: 'blocks' };
  };
  const unitIds = u => unitInfo(u).ids;
  // how many places the tender wants on this floor (assigned, else reported drawn); undefined when the row states none
  const requiredOn = u => Number.isInteger(u.evidence?.assignedCount) ? u.evidence.assignedCount : (Number.isInteger(u.evidence?.drawnCount) ? u.evidence.drawnCount : undefined);
  const target = u => u.kind === 'tender' ? (u.lvl == null ? null : floorRow(u.lvl))
    : u.kind === 'block' ? { id: u.block.id, name: u.label, label: u.label, dept: u.deptSource, deptLabel: u.pseudo ? '' : u.deptName, lvl: u.lvl, kind: 'room', search: '', r: {} }
    : u.lvl == null ? null : u.row;

  function syncTools() {
    for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.gradeView === view));
    const have = new Set(units().units.map(u => u.grade));
    const list = [...GRADE_ORDER.slice(0, 6), ...[...have].filter(g => !GRADE_ORDER.slice(0, 6).includes(g))];
    const sig = list.join(',');
    if (sig !== chipSig) { chipSig = sig; gradeSel.replaceChildren(new Option('All grades', ''), ...list.map(g => new Option(gradeText(g), g))); }
    gradeSel.value = grade;
  }

  function unitItem(u) {
    const li = el('li', 'atlasUnitItem'), copy = el('span');
    // In View by Grade every unit also names its full department (the group heading above it says it once more for scanning).
    copy.append(el('strong', '', u.label), el('small', '', [...u.parts, view === 'grade' && !u.pseudo ? u.deptName : null].filter(Boolean).join(' · ')));
    const t = target(u);
    if (!t) { const d = el('div', 'atlasUnit atlasUnitFixed'); d.append(copy, el('small', '', 'No floor stated')); li.append(d); return li; }
    const b = el('button', 'atlasResult atlasUnit'); b.type = 'button'; b.dataset.unitKind = u.kind; b.dataset.floor = String(u.lvl); b.dataset.grade = u.grade;
    if (u.kind !== 'tender') { b.dataset.atlasRow = t.id + ':' + t.lvl; if (isActive(b.dataset.atlasRow)) b.setAttribute('aria-current', 'true'); }
    // the label is never invented: a tender row says "Show units" only when it has outlines on that floor, else "Show floor"
    const info = unitInfo(u), nOutlines = info.ids.length, need = requiredOn(u); b.dataset.outlines = String(nOutlines);
    // fewer outlines than places: the row says how many it has (credited = the 3L catalog's verified outlines); never a bare "Show units"
    if (u.kind === 'tender' && nOutlines && Number.isInteger(need) && nOutlines < need) {
      b.dataset.required = String(need);
      copy.append(el('small', 'atlasUnitCredit', nOutlines + ' of ' + need + (info.via === 'catalog' ? ' credited' : ' have a drawing outline')));
    }
    b.append(copy, el('span', 'j3open', u.kind === 'tender' && !nOutlines ? 'Show floor' : u.action));
    b.addEventListener('click', () => activate(Object.assign({}, t, { showOnPlan: true }, u.kind === 'tender' ? { unitIds: info.ids, expected: need } : null), b));
    li.append(b); return li;
  }
  const unitList = list => { const ul = el('ul', 'atlasUnits'); for (const u of list) ul.append(unitItem(u)); return ul; };
  const defaultOpen = (depth, filtered, floorFiltered, tops) => floorFiltered ? true : filtered && depth === 0 && tops <= 6;
  let nodeSeq = 0;

  function levelBody(n) {
    const body = document.createDocumentFragment();
    if (view === 'grade') {
      if (!n.named) body.append(el('p', 'atlasTreeNote', 'No department placement is documented for ' + gradeText(n.grade) + ' on ' + n.label + '. The documented role group is listed separately.'));
      for (const g of n.groups) {
        const h = el('h5', 'atlasDeptGroup' + (g.pseudo ? ' atlasPseudo' : ''), g.name); body.append(h, unitList(g.units));
      }
    } else body.append(unitList(n.units));
    return body;
  }
  function node(n, depth, ctx) {
    const wrap = el('div', 'atlasNode'); wrap.dataset.depth = String(depth); wrap.dataset.nodeKey = n.key; wrap.dataset.nodeType = n.type;
    const head = el('div', 'atlasNodeHead' + (n.type === 'level' ? ' atlasLevelHead' : ''));
    const h = el('h' + Math.min(3 + depth, 6), 'atlasNodeTitle'), id = 'atlasNode' + (++nodeSeq);
    const t = el('button', 'atlasToggle'); t.type = 'button'; t.setAttribute('aria-controls', id);
    const text = el('span', 'atlasToggleText'); text.append(el('strong', '', n.label), el('small', '', n.sub + (n.type === 'dept' || n.type === 'grade' ? '' : '')));
    t.append(el('span', 'atlasCaret'), text); t.firstChild.setAttribute('aria-hidden', 'true');
    h.append(t); head.append(h);
    if (n.type === 'level' && n.lvl != null) {
      const s = el('button', 'btn atlasShowFloor', 'Show floor'); s.type = 'button'; s.dataset.floor = String(n.lvl);
      s.setAttribute('aria-label', 'Show ' + n.label + ' (floor only)');
      s.addEventListener('click', () => activate(Object.assign({}, floorRow(n.lvl), { showOnPlan: true }), s)); head.append(s);
    }
    const body = el('div', 'atlasNodeBody'); body.id = id;
    let built = false;
    const isOpen = () => open.has(n.key) ? open.get(n.key) : defaultOpen(depth, ctx.filtered, ctx.floorFiltered, ctx.tops);
    const sync = () => {
      const on = isOpen(); t.setAttribute('aria-expanded', String(on)); body.hidden = !on; wrap.dataset.open = on ? '1' : '0';
      if (on && !built) {
        built = true;
        if (n.type === 'level') body.append(levelBody(n)); else for (const c of n.children) body.append(node(c, depth + 1, ctx));
      }
    };
    t.addEventListener('click', () => { open.set(n.key, !isOpen()); sync(); });
    wrap.append(head, body); sync(); return wrap;
  }

  function render({ tokens, floor, dept }) {
    active = true; mark(); ensure(); syncTools();
    const { units: all } = units();
    const list = filterUnits(all, { tokens, floor, dept, grade });
    const tree = buildTree(list, view, floorName);
    const ctx = { filtered: !!(tokens.length || floor || dept || grade), floorFiltered: !!floor, tops: tree.length };
    const focused = document.activeElement && R.contains(document.activeElement) ? { key: document.activeElement.closest('[data-node-key]')?.dataset.nodeKey, show: document.activeElement.classList.contains('atlasShowFloor') } : null;
    const top = R.scrollTop, frag = document.createDocumentFragment(), wrap = el('div', 'atlasTree'); wrap.dataset.view = view;
    for (const n of tree) wrap.append(node(n, 0, ctx));
    if (!tree.length) wrap.append(el('p', 'atlasTreeNote', extrasState === 'loading' ? 'Loading audited blocks and tender floors…' : 'No grade placements match. Try another search, grade or filter.'));
    frag.append(wrap); R.replaceChildren(frag); R.scrollTop = top;
    if (focused?.key) for (const n of R.querySelectorAll('[data-node-key]')) if (n.dataset.nodeKey === focused.key) { (focused.show ? n.querySelector('.atlasShowFloor') : n.querySelector('.atlasToggle'))?.focus({ preventScroll: true }); break; }
    const floors = new Set(list.map(u => u.lvl)).size;
    const notes = [extrasState === 'loading' ? 'Loading audited blocks and tender floors…' : null,
      extrasState === 'done' && extras && !extras.tender ? 'Tender floors unavailable.' : null,
      extrasState === 'done' && extras && !extras.blocks ? 'Audited blocks unavailable.' : null,
      extrasState === 'done' && extras?.blocksFailed ? plural(extras.blocksFailed, 'floor') + ' of the audit could not be read.' : null].filter(Boolean);
    T.textContent = (list.length ? plural(list.length, 'unit') + ' on ' + plural(floors, 'floor') : 'No results. Try another search or clear a filter.') + (notes.length ? ' · ' + notes.join(' ') : '');
    seq++;
  }
  return {
    get view() { return view; },
    sync(on) { active = on; tools.hidden = !on; if (on) syncTools(); mark(); },
    render, state: () => ({ view, grade, extras: extrasState, open: [...open] }),
  };
}
