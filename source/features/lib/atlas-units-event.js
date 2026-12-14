// One place that announces "show these units on this floor". Search, Total Requirements and the plan call it; the
// plan zoom (the plan-zoom module) and the 3D block view (the 3D block-view module) listen to the event; atlas-units-focus.js is the fallback.
// detail: { floor, ids: [outline ids of the row on that floor], source: 'search' | 'total' | 'plan', mode: 'units', zoom: 'overview' }   (no Close-up; the whole floor is framed, the units are only highlighted)
export function announceUnits(floor, ids, source) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string' && x))];
  if (!Number.isInteger(floor) || !list.length) return false;
  window.__atlasUnitsBusy = Date.now() + 9000;   // the floor-click camera stays out of the way while the units are framed
  document.dispatchEvent(new CustomEvent('atlas:requirement-focus', { bubbles: true, detail: { floor, ids: list, source: source || 'search', mode: 'units', zoom: 'overview' } }));
  return true;
}

// What a "Show units" button calls. The current view decides: 2D plan showing -> the plan layer (the plan-zoom module) zooms and
// highlights; 3D showing -> the event (the 3D block-view module's block view, or the fallback in atlas-units-focus.js) highlights and frames.
export function showUnits(floor, ids, source, expected) {
  const B = window.B3D, pane = B && B.atlasPane;
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string' && x))];
  if (!list.length) return false;
  if (pane && pane.pickUnits && pane.state().mode === '2d') { void pane.pickUnits(floor, list, { source, expected: expected || list.length }); return true; }
  return announceUnits(floor, list, source);
}
