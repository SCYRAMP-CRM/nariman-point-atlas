// Show units never zooms into the object: a requirement click frames the whole FLOOR from outside, the same framing as a
// floor click (3D: ISO of the whole floor, 2D: the floor-fit scale), and the units are only highlighted. There is no Close-up option any more.
// What stays here: the "Clear highlight" button beside the requirement actions, and the bookkeeping of what is lit.
// Contract: every atlas:requirement-focus carries detail.zoom = 'overview' (the only value); window.__atlasZoom is always 'overview'.
(function () {
  'use strict';
  window.__atlasZoom = 'overview';
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  let last = null;   // the focus that is on screen now
  window.__atlasUnitsLit = 0;   // how many units are lit now (the status lines say so instead of "no footprint")
  const syncClear = () => { for (const c of document.querySelectorAll('.atlasZoomClear')) c.disabled = !last; };
  document.addEventListener('atlas:requirement-focus', e => {
    const d = e.detail; if (!d) return;
    d.zoom = 'overview';
    last = { floor: d.floor, ids: d.ids, source: d.source, mode: d.mode };
    window.__atlasUnitsLit = Array.isArray(d.ids) ? d.ids.length : 0; syncClear();
  }, true);
  document.addEventListener('atlas:requirement-clear', () => { last = null; window.__atlasUnitsLit = 0; syncClear(); }, true);
  document.addEventListener('atlas:block-view', e => {   // the 3D block-view module's block view: what is really drawn now
    const d = e.detail || {};
    if (d.state === 'shown') window.__atlasUnitsLit = Math.max(0, (d.ids || []).length - (d.missing || []).length);
    else if (['cleared', 'floor', 'building', 'floor-only', 'invalid', 'unavailable'].includes(d.state)) { window.__atlasUnitsLit = 0; if (d.state !== 'floor-only') last = null; }
    syncClear();
  }, true);
  function clearHighlight() {
    const floor = last ? last.floor : null; last = null; window.__atlasUnitsLit = 0; syncClear();
    document.dispatchEvent(new CustomEvent('atlas:requirement-clear', { bubbles: true, detail: { floor, source: 'search' } }));
    try { window.B3D?.atlasFloorInfo?.clear(); } catch (e) { /* none */ }
    try { window.B3D?.atlasPane?.plan?.clearRequirement({ floor, source: 'search', silent: true }); } catch (e) { /* none */ }
  }
  function make() {
    const wrap = el('div', 'atlasZoomSwitch'); wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', 'Highlighted units');
    const clr = el('button', 'btn atlasZoomClear', 'Clear highlight'); clr.type = 'button'; clr.disabled = !last; clr.title = 'Remove the highlight of the units';
    clr.addEventListener('click', ev => { ev.stopPropagation(); clearHighlight(); });
    wrap.append(clr); return wrap;
  }
  // where it shows: beside the requirement actions (Search drawer, selected requirement, Total Requirements), on the plan toolbar and in the units chip over the 3D stage (always in view, also on a phone)
  const HOSTS = [['.atlasRequirementDrawer .atlasBrowse', 'append'], ['#j3SelReq .atlasSelBar', 'after'], ['.atlasTotalTools', 'append'], ['.atlasTotalDetailTitle', 'append'], ['.atlasPlanTools', 'append'], ['.atlasBlockChip', 'append']];
  function mount() {
    for (const [sel, how] of HOSTS) for (const h of document.querySelectorAll(sel)) {
      const has = how === 'after' ? (h.nextElementSibling && h.nextElementSibling.classList.contains('atlasZoomSwitch')) : h.querySelector(':scope > .atlasZoomSwitch');
      if (has) continue;
      const sw = make(); if (sel === '.atlasPlanTools') sw.classList.add('atlasZoomOnPlan');
      if (how === 'after') h.after(sw); else h.append(sw);
    }
  }
  let timer = 0; const later = () => { clearTimeout(timer); timer = setTimeout(mount, 80); };
  new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
  mount();
})();
