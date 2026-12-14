import { assetUrl, fileSha, readModel, readRelease, validLevel } from './option3j-release.js';

const ISSUE = '3j-preview-b67901ccf9b2';
const MODEL_SHA = 'dc1169f56c8cb98c558a096ee2d05f23c930be8846297e55ccfe2d215c2149e6';
const RELEASE_DIR = 'releases/' + ISSUE;
const MAX_PLAN_BYTES = 3 * 1024 * 1024;
const WAIT_MS = 15000;
const floorName = l => 'LVL ' + l;
const sheet = l => 'LVL-' + l;
const node = (tag, text) => Object.assign(document.createElement(tag), { textContent: text || '' });

function requestedFloor() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const query = new URLSearchParams(location.search);
  const path = location.pathname.match(/\/3D\/floor\/(-?\d{1,2})\/?$/i);
  if (hash.has('x.issue') && hash.get('x.issue') !== ISSUE) {
    return { notice: 'This link is for a different drawing issue. Choose a floor to view this preview.' };
  }
  const raw = hash.get('f') ?? query.get('level') ?? path?.[1];
  if (raw == null || raw === '') return { level: 0 };
  if (!/^-?\d{1,2}$/.test(raw) || !validLevel(Number(raw))) {
    return { notice: 'This link does not name a valid floor. Choose a floor to view its plan.' };
  }
  return { level: Number(raw) };
}

function deadline(promise) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Timed out')), WAIT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

import {displayPlanLabels} from './b3d-3j-plan-labels.js';

function imageData(bytes) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reader.onabort = reject;
    reader.readAsDataURL(new Blob([bytes], { type: 'image/svg+xml' }));
  });
}

export function showFallback(reason) {
  const initial = requestedFloor();
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('../assets/3j-webgl-fallback.css', import.meta.url).href;
  document.head.append(css);

  const main = node('main');
  main.id = 'j3WebglFallback';
  const heading = node('h1', 'Nariman Point Atlas · 2D floor plans');
  heading.tabIndex = -1;
  const why = node('p', reason === 'renderer-init'
    ? '3D is unavailable because the WebGL renderer could not initialize. Use the 2D floor plans below.'
    : '3D is unavailable because this browser could not provide WebGL 2. Use the 2D floor plans below.');
  why.id = 'j3FallbackReason';
  heading.setAttribute('aria-describedby', why.id);
  const controls = node('div');
  controls.className = 'j3fb-controls';
  const picker = node('div');
  const label = node('label', 'Floor');
  const select = node('select');
  select.id = 'j3FallbackFloor';
  label.htmlFor = select.id;
  select.disabled = true;
  const placeholder = node('option', 'Choose a floor');
  placeholder.value = '';
  placeholder.disabled = true;
  select.append(placeholder);
  picker.append(label, select);
  const pdf = node('a');
  pdf.hidden = true;
  controls.append(picker, pdf);

  const note = node('p', 'Preview drawings for reference. Requirements and compliance are unknown in this 2D view.');
  const status = node('p', 'Verifying the Option 3J preview…');
  status.id = 'j3FallbackStatus';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-atomic', 'true');
  const plan = node('div');
  plan.className = 'j3fb-plan';

  const info = node('section');
  info.hidden = true;
  const infoHeading = node('h2', 'Floor Info');
  infoHeading.id = 'j3FallbackFloorInfo';
  info.setAttribute('aria-labelledby', infoHeading.id);
  const infoHint = node('p', '2D room list only. Rooms are not highlighted on the plan.');
  const infoStatus = node('p');
  infoStatus.setAttribute('role', 'status');
  infoStatus.setAttribute('aria-atomic', 'true');
  const infoList = node('div');
  info.append(infoHeading, infoHint, infoStatus, infoList);

  main.append(heading, why, controls, note, status, plan, info);
  document.title = 'Nariman Point Atlas · 2D floor plans';
  // Remove nonfunctional viewer controls from both tab order and accessibility tree.
  document.body.replaceChildren(main);
  heading.focus();

  let active;
  async function loadPlan(model, level) {
    active?.abort();
    const job = active = new AbortController();
    plan.replaceChildren();
    pdf.hidden = true;
    pdf.removeAttribute('href');
    if (!validLevel(level)) return;
    const floor = model.floors[level];
    const name = floorName(level);
    pdf.href = assetUrl(RELEASE_DIR + '/pdf/3J/' + sheet(level) + '.pdf').href;
    pdf.textContent = 'Open ' + name + ' PDF';
    pdf.hidden = false;
    status.textContent = 'Verifying the ' + name + ' drawing…';

    const timer = setTimeout(() => job.abort(), WAIT_MS);
    const image = new Image();
    image.alt = 'Option 3J floor plan drawing for ' + name;
    image.decoding = 'async';
    try {
      const response = await fetch(assetUrl(floor.file), {
        cache: 'no-cache', credentials: 'same-origin', mode: 'same-origin',
        redirect: 'error', signal: job.signal
      });
      if (!response.ok) throw new Error('Drawing unavailable');
      const size = Number(response.headers.get('content-length'));
      if (size > MAX_PLAN_BYTES) throw new Error('Drawing too large');
      const bytes = await response.arrayBuffer();
      if (!bytes.byteLength || bytes.byteLength > MAX_PLAN_BYTES ||
          await fileSha(bytes) !== floor.sha256) throw new Error('Drawing did not verify');
      if (active !== job || job.signal.aborted) return;
      // Use the verified bytes themselves, never a second unverified image request or inline SVG.
      image.src = await imageData(displayPlanLabels(bytes,floor));
      await image.decode();
      if (active !== job || job.signal.aborted) return;
      plan.append(image);
      status.textContent = name + ' drawing verified and displayed.';
    } catch {
      if (active === job) status.textContent = 'Could not load or verify the ' + name +
        ' drawing. No other drawing was substituted. You can try its PDF or pick another floor.';
    } finally {
      clearTimeout(timer);
      if (active === job && job.signal.aborted) {
        status.textContent = 'The ' + name + ' drawing took too long. You can try its PDF or pick another floor.';
      }
    }
  }

  let infoRequest;
  async function loadFloorInfo(release, model, level) {
    const request = infoRequest = {};
    const name = floorName(level);
    const host = node('div');
    infoList.replaceChildren();
    info.hidden = false;
    infoStatus.textContent = 'Verifying rooms for ' + name + '…';
    try {
      // A missing shared module must not prevent the 2D plan/PDF fallback.
      const loaded = await deadline(import('./b3d-atlas-floor-info.js').then(async ({
        loadVerifiedFloor, renderVerifiedList
      }) => {
        if (infoRequest !== request) return null;
        const result = await loadVerifiedFloor(release, model, level);
        return { renderVerifiedList, result };
      }));
      // Do not show late results from a previously selected floor.
      if (infoRequest !== request) return;
      const { renderVerifiedList, result } = loaded;
      if (!Array.isArray(result?.rows)) throw new Error('Room list did not verify');
      const count = result.rows.length;
      if (!count) {
        infoStatus.textContent = 'No verified rooms are listed for ' + name + '.';
        return;
      }
      infoList.append(host);
      renderVerifiedList(host, result);
      infoStatus.textContent = count + ' verified ' + (count === 1 ? 'room' : 'rooms') + ' for ' + name + '.';
    } catch {
      if (infoRequest !== request) return;
      infoList.replaceChildren();
      infoStatus.textContent = 'Could not load or verify Floor Info for ' + name + '. No room list is shown.';
    } finally {
      if (infoRequest === request) infoRequest = null;
    }
  }

  async function loadModel() {
    const release = await readRelease();
    if (release.id !== ISSUE || release.mode !== 'preview' || release.model !== 'data/3j-model.json' ||
        release.modelSha256 !== MODEL_SHA) throw new Error('Wrong drawing issue');
    const model = await readModel(release);
    for (const level of model.levels) {
      if (model.floors[level].file !== RELEASE_DIR + '/plans/' + sheet(level) + '.svg') {
        throw new Error('Wrong drawing path');
      }
    }
    return { release, model };
  }

  void deadline(loadModel()).then(({ release, model }) => {
    for (const level of model.levels) {
      const option = node('option', floorName(level));
      option.value = String(level);
      select.append(option);
    }
    const openFloor = level => {
      if (!validLevel(level) || !model.levels.includes(level)) return;
      void loadPlan(model, level);
      void loadFloorInfo(release, model, level);
    };
    select.disabled = false;
    select.addEventListener('change', () => {
      if (select.value !== '') openFloor(Number(select.value));
    });
    if (initial.notice) {
      status.textContent = initial.notice;
    } else {
      select.value = String(initial.level);
      openFloor(initial.level);
    }
  }).catch(() => {
    status.textContent = 'The Option 3J preview model could not be loaded or verified. No plan or PDF is shown. Reload to try again.';
  });
}
