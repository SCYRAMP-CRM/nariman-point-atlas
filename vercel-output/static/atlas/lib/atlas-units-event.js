export function announceUnits(floor, ids, source) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string' && x))];
  if (!Number.isInteger(floor) || !list.length) return false;
  window.__atlasUnitsBusy = Date.now() + 9000;   // the floor-click camera stays out of the way while the units are framed
  document.dispatchEvent(new CustomEvent('atlas:requirement-focus', { bubbles: true, detail: { floor, ids: list, source: source || 'search', mode: 'units', zoom: 'overview' } }));
  return true;
}

export function showUnits(floor, ids, source, expected) {
  const B = window.B3D, pane = B && B.atlasPane;
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string' && x))];
  if (!list.length) return false;
  if (pane && pane.pickUnits && pane.state().mode === '2d') { void pane.pickUnits(floor, list, { source, expected: expected || list.length }); return true; }
  return announceUnits(floor, list, source);
}
