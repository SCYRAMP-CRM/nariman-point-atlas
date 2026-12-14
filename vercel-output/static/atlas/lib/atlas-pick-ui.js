import { occurrences } from './atlas-req-labels.js';
import { mountSelectedRequirement, mountPlanPill } from './atlas-selected-req.js';

export function mountPickUi({ drawer: d, strip, stage, onLayout, onPick, getRows, loadMembership, floorName, setActiveRow = () => {} }) {
  let stripUi = null, pill = null, selected = null, verified = null, pickSerial = 0, busy = null, pendingButton = null, ui = null;
  const membership = () => verified ||= Promise.resolve().then(loadMembership).catch(() => { verified = null; return null; });

  const endBusy = ticket => {
    if (!busy || (ticket != null && busy.ticket !== ticket)) return false;
    const { button, note, text } = busy; busy = null;
    if (button) { button.removeAttribute('aria-busy'); delete button.dataset.loading; }
    if (note && note.textContent === text) note.textContent = '';
    pill?.hide(); return true;
  };
  const tracked = row => {
    const mine = ++pickSerial, at = floorName(row.lvl), note = d.querySelector('.atlasPickStatus'), text = at + ' · Loading plan…';
    endBusy();
    busy = { ticket: mine, level: row.lvl, button: pendingButton, note, text }; pendingButton = null;
    if (busy.button) { busy.button.setAttribute('aria-busy', 'true'); busy.button.dataset.loading = '1'; }
    if (note) note.textContent = text;
    stripUi?.status(text, row.lvl, 'loading'); pill?.show(text);
    const settle = (msg, kind) => { if (mine !== pickSerial) return; endBusy(mine); stripUi?.status(at + ' · ' + msg, row.lvl, kind); };
    return Promise.resolve(onPick(row)).then(match => {
      if (match === null) { if (mine === pickSerial) { endBusy(mine); stripUi?.status('', null); } return match; }   // superseded outside the drawer (floor changed)
      settle(match ? 'Verified drawing footprint highlighted.' : window.__atlasUnitsLit ? window.__atlasUnitsLit + (window.__atlasUnitsLit === 1 ? ' unit' : ' units') + ' highlighted.' : 'No verified drawing footprint for this result.', match || window.__atlasUnitsLit ? 'ok' : 'unavailable');
      return match;
    }, err => { settle('Plan not available. The drawing footprint could not be verified.', 'unavailable'); throw err; });
  };
  const pickRow = (row, button) => { pendingButton = button || null; ui.choose(row, button, floorName(row.lvl)); };

  function select(row) {
    if (!stripUi) return;
    if (!row || row.kind === 'floor') { selected = null; stripUi.clear(); d.classList.remove('atlasSelActive'); return; }
    selected = row; d.classList.add('atlasSelActive');   // the strip's status line is then the one live line (the drawer's copy is hidden, not announced twice)
    stripUi.show({ name: row.label, dept: row.deptLabel, level: row.lvl });
    membership().then(vm => { if (selected === row) stripUi.setFloors(occurrences(getRows(), row, vm), floorName); });
  }

  stripUi = strip ? mountSelectedRequirement({ host: strip, onLayout, onFloor: ({ row, button }) => { setActiveRow(row.id + ':' + row.lvl); pickRow(row, button); } }) : null;
  pill = stage ? mountPlanPill(stage) : null;

  return {
    tracked,                                     // pass to decorateDrawer(d, onCategory, tracked)
    attach(drawerUi) { ui = drawerUi; },         // the object decorateDrawer returned (needs .choose)
    activate(row, button) { setActiveRow(row.id + ':' + row.lvl); select(row); pickRow(row, button); },
    syncFloor(level) { if (busy && level !== busy.level) { pickSerial++; endBusy(); } stripUi?.syncFloor(level); },
    state: () => ({ busy: !!busy, selected: !!selected }),
  };
}
