// Selected-requirement strip for the Option 3J drawer: a large label and one collapsible Floors control.
// One component serves Search Requirements and Total Requirements. It only lists floors and relays a pick; the
// existing pick path (floor select + exact verified footprint highlight) does the rest, so no camera angle or modal
// is touched here. Text is set with textContent only.

const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
// Small in-pane "Loading plan…" chip for the scene. Purely visual (aria-hidden): the spoken / live text is the status line
// of the strip or drawer, so nothing is announced twice. It never takes pointer events and is not a dialog.
export function mountPlanPill(host) {
  if (!host) return { show() {}, hide() {} };
  const pill = el('div', 'atlasPlanLoad'), text = el('span', 'atlasPlanLoadText');
  pill.id = 'j3PlanLoad'; pill.hidden = true; pill.setAttribute('aria-hidden', 'true');
  pill.append(el('span', 'atlasSpin'), text); host.append(pill);
  return { pill, show(t) { text.textContent = t; pill.hidden = false; }, hide() { pill.hidden = true; text.textContent = ''; } };
}

const chevron = () => {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg'), p = document.createElementNS(NS, 'path');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('width', '16'); s.setAttribute('height', '16');
  s.setAttribute('aria-hidden', 'true'); s.setAttribute('focusable', 'false'); s.setAttribute('class', 'atlasSelChevron');
  p.setAttribute('d', 'M3 6l5 5 5-5'); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '2'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round');
  s.append(p); return s;
};

export function mountSelectedRequirement({ host, onFloor, onLayout = () => {} }) {
  const root = el('section', 'atlasSel'); root.id = 'j3SelReq'; root.hidden = true;
  root.setAttribute('aria-label', 'Selected requirement');
  const bar = el('div', 'atlasSelBar'), copy = el('div', 'atlasSelCopy');
  const kicker = el('span', 'atlasSelKicker', 'Selected requirement'), name = el('strong', 'atlasSelName'), meta = el('small', 'atlasSelMeta');
  name.id = 'j3SelName';
  copy.append(kicker, name, meta);
  const toggle = el('button', 'btn atlasSelToggle'); toggle.type = 'button'; toggle.id = 'j3SelToggle';
  toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-controls', 'j3SelFloors');
  const tText = el('span', 'atlasSelToggleText'), tLabel = el('span', 'atlasSelToggleLabel', 'Floors'), tCount = el('small', 'atlasSelCount');
  tText.append(tLabel, tCount); toggle.append(tText, chevron());
  const clear = el('button', 'btn atlasSelClear', 'Clear'); clear.type = 'button'; clear.setAttribute('aria-label', 'Clear selected requirement');
  const status = el('p', 'atlasSelStatus'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  const panel = el('div', 'atlasSelFloors'); panel.id = 'j3SelFloors'; panel.hidden = true;
  panel.setAttribute('role', 'group'); panel.setAttribute('aria-labelledby', 'j3SelName');
  // DOM order = focus order: Floors control, its list (absolutely positioned, so it can sit here), then Clear.
  bar.append(copy, toggle, panel, clear);
  root.append(bar, status);
  host.append(root);

  let open = false, current = null, picked = null, statusLevel = null, floorLabel = String;

  function setStatus(text, level, kind) {
    const k = text ? kind : '';
    status.replaceChildren(...(k === 'loading' ? [el('span', 'atlasSpin')] : []), document.createTextNode(text || ''));
    if (k) status.dataset.state = k; else delete status.dataset.state;
    if (k === 'loading') root.setAttribute('aria-busy', 'true'); else root.removeAttribute('aria-busy');
    statusLevel = text && level != null ? level : null;
  }
  const layout = () => { try { onLayout(); } catch { /* layout hint only */ } };
  function setOpen(on, restore) {
    if (on && toggle.disabled) return;
    open = !!on; panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); root.classList.toggle('atlasSelOpen', open);
    if (!open && restore) toggle.focus({ preventScroll: true });
    layout();
  }
  toggle.addEventListener('click', () => setOpen(!open));
  clear.addEventListener('click', () => { api.clear(); document.dispatchEvent(new CustomEvent('atlas:requirement-clear', { detail: { floor: null, source: 'search' } })); });
  root.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !open) return;
    e.preventDefault(); e.stopPropagation(); setOpen(false, true);      // closes this list first, never the drawer under it
  });
  document.addEventListener('pointerdown', e => { if (open && !root.contains(e.target)) setOpen(false, false); }, true);

  function group(title, note, list, verified) {
    const box = el('div', 'atlasSelGroup' + (verified ? ' atlasSelVerified' : ' atlasSelPending'));
    const h = el('h3', null, title); h.append(el('span', 'atlasSelN', String(list.length)));
    box.append(h);
    if (note) box.append(el('p', 'atlasSelNote', note));
    if (!list.length) return box;
    const ul = el('ul', 'atlasSelList');
    for (const f of list) {
      // several outlines for one requirement on a floor: one action lights them all, each outline below keeps its own
      if (verified && f.rows.length > 1) {
        const li = el('li'), b = el('button', 'atlasSelFloor atlasSelUnits'); b.type = 'button';
        b.dataset.floor = String(f.lvl); b.dataset.state = 'verified'; b.dataset.units = String(f.rows.length);
        b.append(el('strong', null, floorLabel(f.lvl)), el('small', null, 'All ' + f.rows.length + ' outlines on this floor'), el('span', 'atlasSelShow', 'Show units'));
        b.addEventListener('click', () => { picked = f.rows[0].id; setOpen(false, true); onFloor({ row: Object.assign({}, f.rows[0], { showOnPlan: true, unitIds: f.rows.map(r => r.id), expected: f.rows.length }), verified, button: b }); });
        li.append(b); ul.append(li);
      }
      for (const row of f.rows.slice(0, verified ? f.rows.length : 1)) {
      const li = el('li'), b = el('button', 'atlasSelFloor'); b.type = 'button';
      b.dataset.floor = String(f.lvl); b.dataset.rowId = row.id; b.dataset.state = verified ? 'verified' : 'pending';
      b.append(el('strong', null, floorLabel(f.lvl)));
      const bits = verified ? ['Drawing footprint verified', row.label || row.name]
        : ['Not yet verified', f.rows.length > 1 ? f.rows.length + ' allocations' : null];
      b.append(el('small', null, bits.filter(Boolean).join(' · ')));
      b.append(el('span', 'atlasSelShow', verified ? 'Show on plan' : 'Show floor'));     // every outline has its own action
      if (picked === row.id) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => { picked = row.id; setOpen(false, true); onFloor({ row: Object.assign({}, row, { showOnPlan: true }), verified, button: b }); });
      li.append(b); ul.append(li);
      }
    }
    box.append(ul);
    return box;
  }

  const api = {
    root, toggle,
    show({ name: text, dept, level }) {
      current = text; picked = null;
      name.textContent = text; name.title = text; meta.textContent = dept || ''; meta.hidden = !dept;
      setStatus('', null);
      panel.replaceChildren(); setOpen(false, false);
      tLabel.textContent = 'Floors'; tCount.textContent = 'checking…'; toggle.disabled = true;
      root.hidden = false; layout();
    },
    setFloors(occ, label) {
      floorLabel = label || String;
      const v = occ.verifiedFloors.length, o = occ.otherFloors.length;
      const parts = [];
      if (!occ.verifiedKnown) parts.push('verification unavailable');
      else { parts.push(v + ' verified'); if (o) parts.push(o + ' not yet verified'); }
      tCount.textContent = (v + o) ? parts.join(' · ') : 'no floor placement';
      toggle.disabled = !(v + o);
      const frag = document.createDocumentFragment();
      if (occ.verifiedKnown) frag.append(group('Verified on', v ? null : 'No floor has a verified drawing footprint for this requirement yet.', occ.verifiedFloors, true));
      if (o) frag.append(group(occ.verifiedKnown ? 'Allocated, not yet verified' : 'Allocated floors',
        occ.verifiedKnown ? 'Placed in the tender allocation. No matching drawing footprint is verified on these floors yet.' : 'The drawing audit could not be read, so none of these floors is shown as verified.', occ.otherFloors, false));
      if (occ.buildingWide) frag.append(el('p', 'atlasSelNote', 'Also listed as building-wide (' + occ.buildingWide + '). It has no floor placement.'));
      frag.append(el('p', 'atlasSelFine', 'Verified means a drawing footprint is matched to this item in the audit. It does not show that the tender area or requirement is met.'));
      panel.setAttribute('aria-label', 'Floors for ' + (current || 'this requirement'));
      panel.replaceChildren(frag); layout();
    },
    // The line always says which floor it is about, so it can be dropped when the floor is changed elsewhere.
    // kind: 'ok' (default) | 'loading' (spinner, aria-busy on the strip) | 'unavailable' (badge). Text is the same line a reader hears.
    status(text, level, kind = 'ok') { setStatus(text, level, kind); layout(); },
    syncFloor(level) {
      if (statusLevel != null && level !== statusLevel) { setStatus('', null); picked = null; }
      for (const b of panel.querySelectorAll('.atlasSelFloor')) {
        if (picked === b.dataset.rowId && String(level) === b.dataset.floor) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
      }
    },
    clear() { current = null; picked = null; setStatus('', null); setOpen(false, false); panel.replaceChildren(); root.hidden = true; layout(); },
    state: () => ({ visible: !root.hidden, name: name.textContent, open, picked, count: tCount.textContent, status: status.textContent }),
  };
  return api;
}
