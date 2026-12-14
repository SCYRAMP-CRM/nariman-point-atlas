// Clicking any floor (Floors list, 3D, plan, keyboard up/down) opens the floor info panel and shows that floor in ISO.
// The panel can still be closed by hand; it stays closed until the next floor click.
// Event for the 3D camera module: atlas:floor-focus { floor, handled }  (set detail.handled = true, or define B3D.atlasBlockView,
// when your module moves the camera; otherwise the ISO view of the selected floor is used).
(function () {
  'use strict';
  const ready = fn => { const t = setInterval(() => { const B = window.B3D; if (B && B.ready && B.sidebar2 && B.goView) { clearInterval(t); fn(B); } }, 100); };
  ready(B => {
    const busy = () => (window.__atlasUnitsBusy || 0) > Date.now();
    let reqPick = 0;   // a requirement pick (Search / Total Requirements) is not a floor click: it keeps its own view and the units stay visible
    const origPick = B.selectAtlasFloor.bind(B);
    B.selectAtlasFloor = lvl => { reqPick = Date.now() + 800; document.body.classList.remove('atlasFloorOver'); return origPick(lvl); };
    // phone: the floor info is a bottom sheet that starts at 40 % of the height (the model stays visible); the handle taps or drags it to full height
    const panel = document.getElementById('fpanel');
    if (panel && !panel.querySelector('.atlasSheetHandle')) {
      const h = document.createElement('button'); h.type = 'button'; h.className = 'atlasSheetHandle'; h.setAttribute('aria-expanded', 'false'); h.setAttribute('aria-label', 'Expand floor information');
      const setFull = on => { document.body.classList.toggle('atlasSheetFull', on); h.setAttribute('aria-expanded', String(on)); h.setAttribute('aria-label', on ? 'Shrink floor information' : 'Expand floor information'); };
      h.addEventListener('click', () => setFull(!document.body.classList.contains('atlasSheetFull')));
      let y0 = null; h.addEventListener('pointerdown', e => { y0 = e.clientY; try { h.setPointerCapture(e.pointerId); } catch (x) { /* none */ } });
      h.addEventListener('pointerup', e => { if (y0 == null) return; const dy = e.clientY - y0; y0 = null; if (dy < -30) setFull(true); else if (dy > 30) { if (document.body.classList.contains('atlasSheetFull')) setFull(false); else document.getElementById('fpClose')?.click(); } });
      panel.prepend(h);
      B.on('select', () => setFull(false));
    }
    const openInfo = () => {
      if (B.selected == null) return;
      try { if (!B.sidebar2.isOpen()) B.sidebar2.open(); B.sidebar2.setTitle(); } catch (e) { /* panel not available */ }
      document.body.classList.toggle('atlasFloorOver', document.body.classList.contains('atlasDrawerOpen'));   // a drawer hides the panel: show it over the stage
    };
    const iso = lvl => {
      const detail = { floor: lvl, handled: false };
      document.dispatchEvent(new CustomEvent('atlas:floor-focus', { bubbles: true, detail }));
      if (detail.handled || B.atlasBlockView || busy()) return;
      try { if (B.isTopView2D && B.isTopView2D()) return; B.goView('iso', true); } catch (e) { /* view not ready */ }
    };
    B.on('select', ({ lvl }) => {
      window.__atlasFloorChange = lvl == null ? null : { floor: lvl, t: Date.now() };   // the floor that was just clicked (the ISO view of the whole floor)
      if (lvl == null) { document.body.classList.remove('atlasFloorOver'); if (!busy()) try { B.goView('iso', false); } catch (e) { /* view not ready */ } return; }   // all floors: the whole building again
      if (Date.now() < reqPick) return;
      openInfo(); iso(lvl);
    });
    // a click on the floor that is already selected does not change the selection: reopen the panel if it was closed by hand
    const again = () => setTimeout(() => { if (B.selected != null) openInfo(); }, 0);
    document.getElementById('flist')?.addEventListener('click', e => { if (e.target.closest('.fr') && !e.target.closest('[data-ms]')) { again(); setTimeout(() => { if (B.selected != null) iso(B.selected); }, 0); } });   // the same floor again: the ISO view again
    let down = null; const stage = document.getElementById('stage');
    stage?.addEventListener('pointerdown', e => { down = { x: e.clientX, y: e.clientY }; }, true);
    stage?.addEventListener('pointerup', e => { if (down && Math.abs(e.clientX - down.x) < 5 && Math.abs(e.clientY - down.y) < 5 && e.target.closest('canvas')) again(); down = null; }, true);
  });
})();
