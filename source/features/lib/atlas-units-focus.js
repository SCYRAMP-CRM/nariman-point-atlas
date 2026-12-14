// Fallback for "Show units": highlights every listed outline on the floor, dims the rest, and shows the whole floor from outside
// (ISO view, like a floor click; it never zooms into the units). Does nothing while the 2D plan layer is showing (it frames the floor
// and lights the units itself) or when the 3D block-view module's 3D block view is present (B3D.atlasBlockView).
(function () {
  'use strict';
  let ticket = 0;
  // Street and site labels are drawn on top of everything (no depth test): while units are lit they would cover some of them, so they are hidden and come back on clear.
  const hiddenLabels = new Map();
  const labelRoot = () => { const B = window.B3D; try { return B && B.floors.get(0).group.parent; } catch (e) { return null; } };
  function hideLabels(on) {
    const root = labelRoot(); if (!root) return;
    if (on) root.traverse(o => { if (o.name && /^ctx-lbl-/.test(o.name) && !hiddenLabels.has(o)) { hiddenLabels.set(o, { v: o.visible, op: o.material && o.material.opacity }); o.visible = false; if (o.material) o.material.opacity = 0; } });
    else { for (const [o, s] of hiddenLabels) { o.visible = s.v; if (o.material && s.op != null) o.material.opacity = s.op; } hiddenLabels.clear(); }
    try { window.B3D.requestRender(); } catch (e) { /* none */ }
  }
  document.addEventListener('atlas:block-view', e => { const d = e.detail || {}; hideLabels(d.state === 'shown'); });
  document.addEventListener('atlas:requirement-clear', () => hideLabels(false));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (fn()) return true; } catch (e) { /* not ready */ } await sleep(100); } return false; };
  document.addEventListener('atlas:requirement-focus', ev => { const d = ev.detail || {}; if (d.mode === 'units') run(d); });
  document.addEventListener('atlas:requirement-clear', () => { ticket++; const B = window.B3D; try { B?.atlasFloorInfo?.clear(); } catch (e) { /* none */ } });

  async function run(d) {
    const B = window.B3D;
    if (!B || !B.ready || B.atlasBlockView || !Array.isArray(d.ids) || !d.ids.length) return;
    if (B.atlasPane && B.atlasPane.plan && B.atlasPane.state().mode === '2d') return;   // the plan layer shows and zooms the units
    const mine = ++ticket, floor = d.floor;
    if (B.selected !== floor) { try { B.selectAtlasFloor(floor); } catch (e) { return; } }
    const ok = await waitFor(() => B.atlasFloorInfo && B.atlasFloorInfo.state().floor === floor && B.atlasFloorInfo.state().blocks > 0, 20000);
    if (!ok || mine !== ticket || B.selected !== floor) return;
    const r = B.atlasFloorInfo.many(d.ids);
    document.documentElement.dataset.atlasUnits = String(r.count); if (r.count) hideLabels(true);
    // the camera frames the whole floor from outside (the same ISO view as a floor click); it never goes into the units, which are only lit.
    if (r.count && mine === ticket) { try { B.goView('iso', true); } catch (e) { /* view not ready */ } }
  }
})();
