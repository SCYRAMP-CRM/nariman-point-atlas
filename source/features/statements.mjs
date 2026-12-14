// The three statements of the 3J page: FSI statement under 33(19) (first), Built-up statement, Construction area.
// They use the existing statements module and the existing admin on/off page of the 3J page, with one more flag (builtup). Local work copy only for now.
//   keys: dp (DP Plan, unchanged), fsi, builtup, area      labels in the top bar, in this order: FSI statement under 33(19) | Built-up statement | Construction area
import fs from 'node:fs';
import path from 'node:path';

const LABELS = { dp: 'DP Plan', fsi: 'FSI statement under 33(19)', builtup: 'Built-up statement', area: 'Construction area' };
// [file under static/3j, from, to, expected count]: anchored; a moved anchor FAILS the build
export const STATEMENT_PATCHES = [
  ['assets/statements.js', "const KEYS = ['dp', 'area', 'fsi'];", "const KEYS = ['dp', 'fsi', 'builtup', 'area'];", 1],
  ['assets/statements.js', "const LABEL = { dp: 'DP Plan', area: 'Area Statement', fsi: 'FSI Statement' };", `const LABEL = ${JSON.stringify(LABELS).replace(/"/g, "'").replace(/:/g, ': ').replace(/,/g, ', ').replace(/{/g, '{ ').replace(/}/g, ' }')};`, 1],
  ['assets/statements.js', "const off = () => ({ dp: false, area: false, fsi: false });", "const off = () => ({ dp: false, fsi: false, builtup: false, area: false });", 1],
  ['assets/statements.js', "c.nav.hidden = !(flags.area || flags.fsi);", "c.nav.hidden = !(flags.fsi || flags.builtup || flags.area); rowHint(c);", 1],
  ['assets/statements.js', "  function placeStatements(c) {", "  /* the top bar of a narrow window is one sideways-scrolling row while a statement is on (see statements.css); the fades say that it scrolls */\n  function rowHint(c) {\n    const tb = c && c.nav && c.nav.parentNode; if (!tb || tb.id !== 'j3Toolbar') return;\n    tb.classList.toggle('j3st-onerow', !c.nav.hidden);\n    const upd = () => { const on = tb.classList.contains('j3st-onerow'), max = tb.scrollWidth - tb.clientWidth; tb.classList.toggle('j3st-more-r', on && tb.scrollLeft < max - 14); tb.classList.toggle('j3st-more-l', on && tb.scrollLeft > 2); };\n    if (!tb.dataset.j3stRow) { tb.dataset.j3stRow = '1'; tb.addEventListener('scroll', upd, { passive: true }); W.addEventListener('resize', upd); }\n    upd();\n  }\n  function placeStatements(c) {", 1],
  ['assets/statements.js', "      if (b.parentNode !== c.nav) { b.classList.add('btn'); c.nav.append(b); }", "      if (b.parentNode !== c.nav) { b.classList.add('btn'); c.nav.append(b); } rowHint(c);", 1],
  ['assets/statements.js', "for (const k of ['dp', 'area', 'fsi']) {", "for (const k of ['dp', 'fsi', 'builtup', 'area']) {", 1],
  ['assets/statements.js', "for (const k of ['area', 'fsi']) { c.btns[k] = mkButton(LABEL[k], 'data-j3st-open', k); bar.append(c.btns[k]); }", "for (const k of ['fsi', 'builtup', 'area']) { c.btns[k] = mkButton(LABEL[k], 'data-j3st-open', k); if (t.kind !== 'viewer') bar.append(c.btns[k]); }   /* on the viewer the buttons are never put inside the stage's button row: they wait (detached) for the top bar and move straight into it, so the stage never grows tall before the first camera fit */", 1],
  ['assets/statements.js', "for (const k of ['area', 'fsi']) {", "for (const k of ['fsi', 'builtup', 'area']) {", 1],   // (the loop that places the buttons in the top bar; the line above was patched first, so this one is unique now)
  ['assets/statements.js', "sections: { dp: sec.dp.state, area: sec.area.state, fsi: sec.fsi.state }", "sections: { dp: sec.dp.state, fsi: sec.fsi.state, builtup: sec.builtup.state, area: sec.area.state }", 1],
  // a block headed "How this is worked out" folds away (closed until a tap): the page text keeps the figures visible and the clauses behind a tap
  ['assets/statements.js', "const h = el('h3', null, blk.heading); h.id = id;", "const fold = /^How this is worked out$/.test(blk.heading), h = el(fold ? 'summary' : 'h3', null, blk.heading); h.id = id; const into = fold ? el('details', 'j3st-fold') : box; if (fold) box.append(into);", 1],
  ['assets/statements.js', 'box.append(h);', 'into.append(h);', 1],
  ['assets/statements.js', "for (const t of blk.paragraphs) box.append(el('p', null, t));", "for (const t of blk.paragraphs) into.append(el('p', null, t));", 1],
  // numbers in the tables read as numbers people read: thousands separators, two decimals, never split over two lines
  ['assets/statements.js', "const cell = el(total && j === 0 ? 'th' : 'td', typeof v === 'number' ? 'j3st-num' : null, v);", "const cell = el(total && j === 0 ? 'th' : 'td', (typeof v === 'number' || (j > 0 && typeof v === 'string' && /^-?[0-9][0-9,]*(\\.[0-9]+)?( times)?$/.test(v))) ? 'j3st-num' : null, typeof v === 'number' ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v);", 1],
  ['assets/statements.css', '.j3st-table td.j3st-num { text-align: right; font-variant-numeric: tabular-nums; }', '.j3st-table td.j3st-num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }\n/* phone (the standard two-row top bar, up to 650 px): with a statement on, Search / Total / the statements / Floors are ONE row that scrolls sideways, so the top bar keeps exactly the height it has without the statements and the 3D stage stays where it was (camera framing untouched). The status line (All floors / Preview) stays put; a fade at the edge shows that the row scrolls. */\n@media (max-width: 650px) {\n  #j3Toolbar.j3st-onerow { display: grid; grid-auto-flow: column; grid-auto-columns: max-content; grid-template-rows: auto auto; justify-content: start; align-content: start; column-gap: 5px; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; }\n  #j3Toolbar.j3st-onerow::-webkit-scrollbar { display: none; }\n  #j3Toolbar.j3st-onerow > .j3status { grid-row: 1; grid-column: 1 / span 6; position: sticky; left: 0; width: calc(100vw - 24px); box-sizing: border-box; }\n  #j3Toolbar.j3st-onerow > .btn, #j3Toolbar.j3st-onerow > .j3st-statementnav > .btn { grid-row: 2; white-space: nowrap; }\n  #j3Toolbar.j3st-onerow > .j3st-statementnav { display: contents !important; }\n  #j3Toolbar.j3st-onerow > #b3jFloors { order: 0; }\n  #j3Toolbar.j3st-onerow.j3st-more-r { -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 34px), transparent); }\n  #j3Toolbar.j3st-onerow.j3st-more-l { -webkit-mask-image: linear-gradient(to left, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(to left, #000 calc(100% - 34px), transparent); }\n  #j3Toolbar.j3st-onerow.j3st-more-l.j3st-more-r { -webkit-mask-image: linear-gradient(to right, transparent, #000 34px, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(to right, transparent, #000 34px, #000 calc(100% - 34px), transparent); }\n  #j3Toolbar.j3st-onerow .btn:focus-visible { outline-offset: -3px; }\n}\n/* tablet / narrow desktop windows (the top bar is one line): the same one scrolling line, so the bar and the stage keep their place */\n@media (min-width: 651px) and (max-width: 1240px) {\n  #j3Toolbar.j3st-onerow { display: flex !important; flex-wrap: nowrap !important; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; overscroll-behavior-x: contain; }\n  #j3Toolbar.j3st-onerow::-webkit-scrollbar { display: none; }\n  #j3Toolbar.j3st-onerow > *, #j3Toolbar.j3st-onerow > .j3st-statementnav > * { flex: none !important; white-space: nowrap; }\n  #j3Toolbar.j3st-onerow > .j3st-statementnav { display: contents !important; }\n  #j3Toolbar.j3st-onerow.j3st-more-r { -webkit-mask-image: linear-gradient(to right, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(to right, #000 calc(100% - 34px), transparent); }\n  #j3Toolbar.j3st-onerow.j3st-more-l { -webkit-mask-image: linear-gradient(to left, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(to left, #000 calc(100% - 34px), transparent); }\n  #j3Toolbar.j3st-onerow.j3st-more-l.j3st-more-r { -webkit-mask-image: linear-gradient(to right, transparent, #000 34px, #000 calc(100% - 34px), transparent); mask-image: linear-gradient(to right, transparent, #000 34px, #000 calc(100% - 34px), transparent); }\n  #j3Toolbar.j3st-onerow .btn:focus-visible { outline-offset: -3px; }\n}', 1],
  ['admin/admin.js', "const KEYS = ['dp', 'area', 'fsi'];", "const KEYS = ['dp', 'fsi', 'builtup', 'area'];", 1],
  ['admin/admin.js', "const LABELS = { dp: 'DP', area: 'Area', fsi: 'FSI' };", `const LABELS = ${JSON.stringify(LABELS).replace(/"/g, "'").replace(/:/g, ': ').replace(/,/g, ', ').replace(/{/g, '{ ').replace(/}/g, ' }')};`, 1],
  ['admin/admin.js', "return { dp: value.dp, area: value.area, fsi: value.fsi };", "return { dp: value.dp, fsi: value.fsi, builtup: value.builtup, area: value.area };", 1],
  ['admin/admin.js', "flags: state.flags ? { dp: state.flags.dp, area: state.flags.area, fsi: state.flags.fsi } : null,", "flags: state.flags ? { dp: state.flags.dp, fsi: state.flags.fsi, builtup: state.flags.builtup, area: state.flags.area } : null,", 1],
];

const row = (k, title) => `      <li class="row" data-key="${k}">
        <div class="row-main">
          <div class="row-text">
            <span id="label-${k}" class="row-title">${title}</span>
            <span id="state-${k}" class="row-state" data-value="unknown">Unknown</span>
          </div>
          <button id="sw-${k}" type="button" class="switch" role="switch" aria-checked="false" aria-labelledby="label-${k} state-${k}" disabled></button>
        </div>
        <div id="confirm-${k}" class="confirm" role="group" aria-label="Confirm enabling ${title}" hidden>
          <p>Show <strong>${title}</strong> to everyone who opens the page? It becomes readable at once. Turning it off later cannot recall a copy someone already saved.</p>
          <div class="actions">
            <button id="confirm-${k}-yes" type="button" class="btn btn-primary">Show ${title}</button>
            <button id="confirm-${k}-no" type="button" class="btn">Cancel</button>
          </div>
        </div>
      </li>`;
export const adminRows = () => `<ul class="rows">\n${['dp', 'fsi', 'builtup', 'area'].map(k => row(k, LABELS[k])).join('\n')}\n    </ul>`;

// applies the patches to a 3J static tree and installs the stocks into the function folder of the same output; returns [[relative path, what]]
export function applyStatements({ out, root }) {
  const S3 = path.join(out, 'static', '3j'), touched = [];
  for (const [file, from, to, expect] of STATEMENT_PATCHES) {
    const f = path.join(S3, file); if (!fs.existsSync(f)) throw new Error('Statements patch target missing: ' + file);
    const t = fs.readFileSync(f, 'utf8'), n = t.split(from).length - 1;
    if (n !== expect) throw new Error(`Statements patch in ${file} found ${n}x, expected ${expect}: ${from.slice(0, 90)}`);
    fs.writeFileSync(f, t.split(from).join(to)); touched.push(['static/3j/' + file, 'statements: four flags, new labels and order']);
  }
  const page = path.join(S3, 'admin/index.html'), html = fs.readFileSync(page, 'utf8'), m = html.match(/<ul class="rows">[\s\S]*?<\/ul>/g);
  if (!m || m.length !== 1) throw new Error('admin/index.html: the switch list was not found exactly once');
  fs.writeFileSync(page, html.replace(m[0], () => adminRows())); touched.push(['static/3j/admin/index.html', 'statements: one switch for each of the four statements']);
  const stocks = path.join(root, 'statements', 'stocks'), dest = path.join(out, 'functions/atlas-gate.func/data/3j');
  for (const k of ['fsi', 'builtup', 'area']) {
    const src = path.join(stocks, k + '.json'); if (!fs.existsSync(src)) throw new Error('Statement stock missing: ' + src + ' (run tools/build-statements.mjs)');
    fs.mkdirSync(dest, { recursive: true }); fs.copyFileSync(src, path.join(dest, k + '.json')); touched.push(['functions/atlas-gate.func/data/3j/' + k + '.json', 'statement stock (' + LABELS[k] + ')']);
  }
  return touched;
}

// DEPLOY ONLY (tools/build-app.mjs --statements): the gate function takes the fourth key "builtup" besides dp, area, fsi.
// The flag store is one tiny blob per key (blob-store.js): a key that was never written reads as OFF, so "builtup" is OFF until it is switched on in /3j/admin.
// Nothing else of the function changes (access rules, limits, headers, the three older keys). Returns [[relative path, what]].
export const GATE_PATCHES = [
  ['gate.js', "const FLAG_KEYS = Object.freeze(['dp', 'area', 'fsi']);", "const FLAG_KEYS = Object.freeze(['dp', 'area', 'fsi', 'builtup']);", 1],
  ['gate.js', '/^[ \\t\\r\\n]*\\{[ \\t\\r\\n]*"(dp|area|fsi)"[ \\t\\r\\n]*:', '/^[ \\t\\r\\n]*\\{[ \\t\\r\\n]*"(dp|area|fsi|builtup)"[ \\t\\r\\n]*:', 1],
  ['gate.js', 'return { dp: value.dp, area: value.area, fsi: value.fsi };', 'return { dp: value.dp, area: value.area, fsi: value.fsi, builtup: value.builtup };', 1],
  ['gate.js', '|| { dp: false, area: false, fsi: false };', '|| { dp: false, area: false, fsi: false, builtup: false };', 1],
  ['gate.js', '// Exactly three own boolean flags, nothing else.', '// Exactly four own boolean flags (dp, area, fsi, builtup), nothing else.', 1],
  ['gate.js', '-> {"dp":bool,"area":bool,"fsi":bool}', '-> {"dp":bool,"area":bool,"fsi":bool,"builtup":bool}', 1],
  ['blob-store.js', "Object.freeze({ '3j': Object.freeze(['dp', 'area', 'fsi']) })", "Object.freeze({ '3j': Object.freeze(['dp', 'area', 'fsi', 'builtup']) })", 1],
];
export function applyGate({ out }) {
  const dir = path.join(out, 'functions/atlas-gate.func'), touched = [];
  for (const [file, from, to, expect] of GATE_PATCHES) {
    const f = path.join(dir, file); if (!fs.existsSync(f)) throw new Error('Gate patch target missing: ' + file);
    const t = fs.readFileSync(f, 'utf8'), n = t.split(from).length - 1;
    if (n !== expect) throw new Error(`Gate patch in ${file} found ${n}x, expected ${expect}: ${from.slice(0, 90)}`);
    fs.writeFileSync(f, t.split(from).join(to));
    const key = 'functions/atlas-gate.func/' + file; if (!touched.some(x => x[0] === key)) touched.push([key, 'gate function: the fourth flag key "builtup" (a never-written key reads OFF); nothing else changed']);
  }
  return touched;
}
