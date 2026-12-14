// Phone (<= 600 px): the units chip over the stage becomes a one-line pill at the TOP edge of the stage (count, Clear), outside the area
// where the units are framed. Wider screens keep the 3D block-view module's chip in the bottom HUD. The chip element is moved, never copied (the 3D block-view module keeps its reference).
(function () {
  'use strict';
  const mq = window.matchMedia ? window.matchMedia('(max-width: 600px)') : null;
  function place() {
    const stage = document.getElementById('stage'), chip = document.querySelector('.atlasBlockChip'), hud = stage && stage.querySelector('.hud');
    if (!stage || !chip || !hud) return;
    if (mq && mq.matches) { if (chip.parentElement !== stage) { stage.append(chip); chip.classList.add('atlasChipPill'); } }
    else if (chip.parentElement !== hud) { hud.prepend(chip); chip.classList.remove('atlasChipPill'); }
  }
  if (mq && mq.addEventListener) mq.addEventListener('change', place);
  new MutationObserver(place).observe(document.documentElement, { childList: true, subtree: true });
  place();
})();
