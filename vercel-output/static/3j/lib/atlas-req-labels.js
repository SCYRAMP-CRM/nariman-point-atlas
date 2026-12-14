// Option 3J requirement drawer: pure label and identity rules. No DOM and no network, so Node can run it too.
// Nothing here edits a source record: it only decides what the drawer hides, how a label reads, and which floors
// share one stable tender identity.

const clean = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/* ------------------------------------------------------------------ floor-height schedule rows */
// Only the floor / floor-to-floor / floor-to-ceiling / clear-height schedule requirements. Building height, storeys,
// double-height spaces and ceiling finishes are different requirements and stay.
export const FLOOR_HEIGHT_IDS = Object.freeze(['height', 'site-floorToCeilingHeight', 'site-floorToFloorHeight', 'podium-r5-podium-floor-to-ceiling']);
const HEIGHT_IDS = new Set(FLOOR_HEIGHT_IDS);
const PREFIX = '(?:(?:typical|podium|basement|tower|standard) )?';
const HEIGHT_TITLE = new RegExp('^' + PREFIX + '(?:(?:floor|ceiling|slab) to (?:floor|ceiling|slab) (?:clear )?heights?|(?:floor|ceiling|clear(?: floor)?) heights?)$');
const idOf = r => [r.requirementId, r.reqId, r.requirement, r.req].find(x => typeof x === 'string') || '';

export function isFloorHeight(r) {
  if (!r || typeof r !== 'object') return false;
  const kind = r.kind || r.type;
  if (kind === 'floor' || kind === 'department') return false;       // floor and department metadata are distinct records
  if (HEIGHT_IDS.has(idOf(r))) return true;                           // stable tender identity first
  return kind === 'requirement' && HEIGHT_TITLE.test(clean(r.name || r.label || r.title || r.item));
}

/* ------------------------------------------------------------------ full department names */
// source  = the department text exactly as the signed index stores it (also the filter value)
// full    = the full name to show; codes = shorthand that stays searchable
// basis   = record: the signed department record lists the full form as an alias.
//           tender: the expansion appears verbatim in the tender catalog; Dept/Mgmt are the only words expanded.
// An entry is used only when the signed index still holds a department record that lists every code (and, for a
// record basis, the full form), so a changed release can never show a name this table cannot back.
export const DEPARTMENTS = Object.freeze([
  { source: 'Department of Regulation', full: 'Department of Regulation', codes: ['DOR', 'DoR'], basis: 'record' },
  { source: 'Dept of Supervision', full: 'Department of Supervision', codes: ['DOS', 'DoS'], basis: 'record' },
  { source: 'Dept of Statistics and Information Mgmt', full: 'Department of Statistics and Information Management', codes: ['DSIM'], basis: 'tender' },
  { source: 'Human Resource Management Dept', full: 'Human Resource Management Department', codes: ['HRMD'], basis: 'tender' },
  { source: 'Dept of Economic and Policy Research', full: 'Department of Economic and Policy Research', codes: ['DEPR'], basis: 'tender' },
  { source: 'Dept of Currency Management', full: 'Department of Currency Management', codes: ['DCM'], basis: 'tender' },
  { source: 'Dept of Payment and Settlement System', full: 'Department of Payment and Settlement System', codes: ['DPSS'], basis: 'tender' },
  { source: 'Financial Markets Operation Dept', full: 'Financial Markets Operations Department', codes: ['FMOD'], basis: 'record' },
  { source: 'Dept of Information Technology', full: 'Department of Information Technology', codes: ['DIT'], basis: 'tender' },
  { source: 'Financial Markets Regulation Dept', full: 'Financial Markets Regulation Department', codes: ['FMRD'], basis: 'tender' },
  { source: 'Legal Dept', full: 'Legal Department', codes: [], basis: 'record' },
  { source: 'International Dept', full: 'International Department', codes: ['Intl'], basis: 'record' },
  { source: 'FinTech Dept', full: 'FinTech Department', codes: ['FTD'], basis: 'tender' },
  { source: 'Reserve Bank Services Board', full: 'Reserve Bank Services Board', codes: ['RBSB'], basis: 'record' },
  { source: 'Consumer Education and Protection Dept', full: 'Consumer Education and Protection Department', codes: ['CEPD'], basis: 'tender' },
  { source: 'Financial Stability Department', full: 'Financial Stability Department', codes: ['FSD'], basis: 'record' },
  { source: 'Rajbhasha Vibhag', full: 'Rajbhasha Vibhag', codes: ['RV'], basis: 'record' },
  { source: 'Corporate Strategy and Budget Dept', full: 'Corporate Strategy and Budget Department', codes: ['CSBD'], basis: 'tender' },
  { source: 'Foreign Exchange Dept', full: 'Foreign Exchange Department', codes: ['FED'], basis: 'tender' },
  { source: 'Risk Monitoring Dept', full: 'Risk Monitoring Department', codes: ['RMD'], basis: 'tender' },
  { source: 'Secretarys department', full: "Secretary's Department", codes: [], basis: 'record', phrases: ["Secretary's Dept"] },
  { source: 'Dept of Government and Bank Accounts', full: 'Department of Government and Bank Accounts', codes: ['DGBA'], basis: 'tender' },
  { source: 'Enforcement Dept', full: 'Enforcement Department', codes: ['EFD'], basis: 'record' },
  { source: 'Financial Inclusion and Development Dept', full: 'Financial Inclusion and Development Department', codes: ['FIDD'], basis: 'tender' },
  { source: 'Monetary Policy Dept', full: 'Monetary Policy Department', codes: ['MPD'], basis: 'tender' },
  { source: 'Premises Dept', full: 'Premises Department', codes: ['PD'], basis: 'record' },
  { source: 'Internal Debt Management Dept', full: 'Internal Debt Management Department', codes: ['IDMD'], basis: 'tender' },
  { source: 'Inspection Dept', full: 'Inspection Department', codes: ['ID'], basis: 'record' },
  { source: 'Dept of Communication', full: 'Department of Communication', codes: ['DoC'], basis: 'tender' },
  { source: 'Dept of External Investments Operations', full: 'Department of External Investments Operations', codes: ['DEIO'], basis: 'tender' },
]);

// Two- and three-letter codes that are also ordinary words or initials are never rewritten inside a title.
// They still work as search terms.
const NEVER_IN_TITLE = new Set(['ID', 'PD', 'RV', 'Intl']);
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phraseRe = p => new RegExp('(^|[^A-Za-z0-9])' + esc(p).replace(/\\?'/g, "['’]").replace(/\s+/g, '\\s+') + "(?![A-Za-z0-9'’])", 'i');

export function departmentTable(rows) {
  const recs = (Array.isArray(rows) ? rows : []).filter(r => r && r.kind === 'department');
  const entries = [], skipped = [];
  for (const e of DEPARTMENTS) {
    const rec = recs.find(r => r.department === e.source || r.title === e.source);
    const aliases = rec && Array.isArray(rec.aliases) ? rec.aliases : [];
    const ok = rec && e.codes.every(c => aliases.includes(c)) && (e.basis !== 'record' || e.full === e.source || aliases.includes(e.full));
    (ok ? entries : skipped).push(e);
  }
  const bySource = new Map(entries.map(e => [e.source, e]));
  const byCode = new Map();
  for (const e of entries) for (const c of e.codes) if (!NEVER_IN_TITLE.has(c)) byCode.set(c, e);
  const codeRe = byCode.size ? new RegExp('(^|[^A-Za-z0-9])(' + [...byCode.keys()].sort((a, b) => b.length - a.length).map(esc).join('|') + ")(?![A-Za-z0-9'’])", 'g') : null;
  const phrases = entries.flatMap(e => [e.source, ...(e.phrases || [])].filter(p => clean(p) !== clean(e.full)).map(p => ({ e, re: phraseRe(p), n: p.length })))
    .sort((a, b) => b.n - a.n);
  return {
    entries, skipped,
    known: source => bySource.has(source),
    full: source => (bySource.get(source) || {}).full || source || '',
    codes: source => (bySource.get(source) || { codes: [] }).codes.slice(),
    // Search keeps the stored wording, the full name and every shorthand for the department.
    terms: source => { const e = bySource.get(source); return e ? [e.source, e.full, ...e.codes] : []; },
    // A code is rewritten only as a whole token, only for the row's own department (or a row with none), and never
    // when the title already spells the department out. Other text is never touched.
    title(text, source) {
      let t = String(text || ''); if (!t) return t;
      const upper = !/[a-z]/.test(t), put = f => upper ? f.toUpperCase() : f, own = e => !source || e.source === source;
      const spelled = e => clean(t).includes(clean(e.full));
      for (const p of phrases) if (own(p.e) && !spelled(p.e)) t = t.replace(p.re, (m, pre) => pre + put(p.e.full));
      if (codeRe) { const seen = t; t = t.replace(codeRe, (m, pre, code) => { const e = byCode.get(code); return e && own(e) && !clean(seen).includes(clean(e.full)) ? pre + put(e.full) : m; }); }
      return t;
    },
  };
}

/* ------------------------------------------------------------------ same requirement across floors */
// rows: normalized drawer rows ({id, kind, lvl, req, ...}); sel: the picked row;
// verified: Map(level -> Set(row id)) taken from the audit's verifiedIds, or null when the audit could not be read.
// Identity is the stable tender id only. A row without one is never matched to another by name.
export function occurrences(rows, sel, verified) {
  const same = sel.req ? rows.filter(r => r.req === sel.req && r.kind !== 'floor') : [sel];
  const byLvl = new Map(); let wide = 0;
  for (const r of same) {
    if (r.lvl == null) { wide++; continue; }
    if (!byLvl.has(r.lvl)) byLvl.set(r.lvl, []);
    byLvl.get(r.lvl).push(r);
  }
  const verifiedFloors = [], otherFloors = [];
  for (const [lvl, list] of byLvl) {
    const ok = verified ? list.filter(r => verified.get(lvl) && verified.get(lvl).has(r.id)) : [];
    if (ok.length) verifiedFloors.push({ lvl, rows: ok, others: list.length - ok.length });
    else otherFloors.push({ lvl, rows: list });
  }
  const down = (a, b) => b.lvl - a.lvl;
  return { identity: sel.req || null, verifiedKnown: !!verified, verifiedFloors: verifiedFloors.sort(down), otherFloors: otherFloors.sort(down), buildingWide: wide, total: same.length };
}
