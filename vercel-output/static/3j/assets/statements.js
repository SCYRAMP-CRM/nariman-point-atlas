/*!
 * Option 3J client statements: standalone autoinit sibling of the 3J viewer / landing HTML.
 * Link as a classic or module script next to statements.css; nothing else is required.
 *
 * Contains NO domain content, NO credentials and NO persistence (no storage, no cookies, no hash writes).
 * Everything a client sees comes from two public, same-origin, no-store GETs (admin/CONTRACT.md):
 *   GET /api/atlas/features?option=3j            -> exactly {dp,area,fsi}, literal booleans
 *   GET /api/atlas/section?option=3j&key=<key>   -> the private stock itself, only while that flag is on
 * Both URLs are constant, origin-rooted paths; they are never derived from the page URL or route.
 * Anything that is not an exact 200 with an exact shape is treated as "off" and clears what is on screen.
 * Section text is written with textContent only; no HTML is ever parsed and no image/overlay is ever created.
 *
 * Deep link (read only, never written): #st=dp|area|fsi (or #x.st=...). Test/diagnostic handle: window.J3Statements.
 */
(() => {
  'use strict';
  const W = window, D = document;
  if (W.J3Statements) return;

  /* ------------------------------------------------------------------ constants */
  const KEYS = ['dp', 'fsi', 'builtup', 'area'];
  const LABEL = { 'dp': 'DP Plan', 'fsi': 'FSI statement under 33(19)', 'builtup': 'Built-up statement', 'area': 'Construction area' };
  const DP_UNAVAILABLE = 'DP plan not available';
  const FEATURES_URL = '/api/atlas/features?option=3j';
  const sectionUrl = key => '/api/atlas/section?option=3j&key=' + key;
  const MAX_CHARS = 2000000;
  const FETCH_TIMEOUT = 12000;
  const COALESCE_MS = 400;
  const POLL_OPEN_MS = 15000;     // grant revalidation while a statement is on screen
  const POLL_IDLE_MS = 60000;     // and a slow check while the controls are shown but nothing is open
  const LIM = { title: 300, summary: 4000, heading: 300, para: 8000, paras: 300, blocks: 120,
    cols: 40, colText: 300, rows: 5000, cell: 3000, status: 40 };
  const SCRIPT_SRC = (D.currentScript && D.currentScript.src) || '';
  // Native, structural anchors the panel must never cover (no domain content): the page header, the stage toolbar
  // (2D/3D, camera tools and our own toggles), the Options toggle, the 2D tag, the landing header and the fallback controls.
  const RESERVE = ['.topbar', '#stage .views', '#pToggle', '#m2dTag', 'header.top', '.j3fb-controls'];
  const SMALL = '(max-width: 960px)';
  const MIN_PANEL = 200;

  /* ------------------------------------------------------------------ small helpers */
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const plain = v => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
    const p = Object.getPrototypeOf(v);
    return p === Object.prototype || p === null;
  };
  const str = (v, max, min = 0) => typeof v === 'string' && v.length >= min && v.length <= max;
  const off = () => ({ dp: false, fsi: false, builtup: false, area: false });
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  function el(tag, cls, text) {
    const n = D.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);   // text only, never parsed as markup
    return n;
  }
  const focusSoft = n => { try { if (n && n.isConnected) n.focus({ preventScroll: true }); } catch { /* ignore */ } };

  /* ------------------------------------------------------------------ validation (fail closed) */
  function parseFeatures(o) {
    if (!plain(o)) return null;
    const names = Object.keys(o);
    if (names.length !== KEYS.length) return null;
    const out = off();
    for (const k of KEYS) {
      if (!own(o, k) || typeof o[k] !== 'boolean') return null;
      out[k] = o[k];
    }
    return out;
  }

  const cellOk = v => (typeof v === 'string' && v.length <= LIM.cell) || (typeof v === 'number' && Number.isFinite(v));

  function parseSection(o, key) {
    if (!plain(o) || o.key !== key || !str(o.title, LIM.title, 1)) return null;
    if (!Array.isArray(o.blocks) || o.blocks.length > LIM.blocks) return null;
    if (own(o, 'summary') && !str(o.summary, LIM.summary)) return null;
    const out = { key, title: o.title, summary: own(o, 'summary') ? o.summary : '', status: '', blocks: [] };
    // Optional machine-readable fields are never rendered except a short status word; all others are ignored.
    if (own(o, 'status') && str(o.status, LIM.status, 1)) out.status = o.status;
    for (const b of o.blocks) {
      if (!plain(b) || !str(b.heading, LIM.heading, 1)) return null;
      const blk = { heading: b.heading, paragraphs: [], columns: null, rows: null };
      if (own(b, 'paragraphs')) {
        if (!Array.isArray(b.paragraphs) || b.paragraphs.length > LIM.paras || !b.paragraphs.every(p => str(p, LIM.para))) return null;
        blk.paragraphs = b.paragraphs.slice();
      }
      if (own(b, 'columns')) {
        if (!Array.isArray(b.columns) || !b.columns.length || b.columns.length > LIM.cols || !b.columns.every(c => str(c, LIM.colText))) return null;
        blk.columns = b.columns.slice();
      }
      if (own(b, 'rows')) {
        if (!Array.isArray(b.rows) || b.rows.length > LIM.rows) return null;
        const width = blk.columns ? blk.columns.length : (Array.isArray(b.rows[0]) ? b.rows[0].length : 0);
        for (const r of b.rows) {
          if (!Array.isArray(r) || !r.length || r.length > LIM.cols || r.length !== width || !r.every(cellOk)) return null;
        }
        blk.rows = b.rows.map(r => r.slice());
      }
      out.blocks.push(blk);
    }
    return out;
  }

  /* ------------------------------------------------------------------ network */
  async function fetchJson(url, ctl) {
    const timer = setTimeout(() => ctl.abort(), FETCH_TIMEOUT);
    try {
      const res = await fetch(url, {
        method: 'GET', cache: 'no-store', credentials: 'omit', mode: 'same-origin',
        redirect: 'error', referrerPolicy: 'no-referrer', headers: { Accept: 'application/json' }, signal: ctl.signal
      });
      if (res.status !== 200 || res.redirected) return { ok: false };
      if (Number(res.headers.get('content-length')) > MAX_CHARS) return { ok: false };
      const text = await res.text();
      if (text.length > MAX_CHARS) return { ok: false };
      return { ok: true, json: JSON.parse(text) };
    } finally { clearTimeout(timer); }
  }

  /* ------------------------------------------------------------------ state */
  let flags = off();
  let known = false;              // at least one valid answer applied
  let ctx = null;                 // current mount (viewer | fallback | landing)
  let view = 'normal';            // 'normal' | 'dp'  (viewer and fallback only)
  let openKey = null;             // key in the side panel
  let opener = null;
  let lastLink = null;
  let idSeq = 0;
  let pollTimer = 0;
  let syncQueued = false;
  let placeRaf = 0;
  let nat = null;                 // last seen native overlay state (body classes), to detect "a native panel just opened"
  const sec = {};
  for (const k of KEYS) sec[k] = { ctl: null, seq: 0, state: 'idle', data: null };

  /* ------------------------------------------------------------------ grants */
  let grantCtl = null, grantSeq = 0, grantPromise = null, grantStart = 0;
  function checkGrants(force) {
    const now = Date.now();
    // Coalesce only with a check that is still in flight (grantCtl is cleared when it settles); a settled answer is never reused.
    if (grantCtl && grantPromise && !force && now - grantStart < COALESCE_MS) return grantPromise;
    if (grantCtl) grantCtl.abort();
    const ctl = grantCtl = new AbortController();
    const seq = ++grantSeq;
    grantStart = now;
    const p = (async () => {
      let next = off();
      try {
        const r = await fetchJson(FEATURES_URL, ctl);
        if (r.ok) { const f = parseFeatures(r.json); if (f) next = f; }
      } catch { /* network failure, abort, bad JSON: fail closed */ }
      if (seq !== grantSeq) return grantPromise;      // superseded: hand back the newest answer
      grantCtl = null;
      applyFlags(next);
      return Object.assign({}, flags);
    })();
    grantPromise = p;
    return p;
  }

  function applyFlags(next) {
    const prev = flags;
    flags = Object.assign({}, next, { dp: false });
    known = true;
    const lost = KEYS.filter(k => prev[k] && !flags[k]);
    for (const k of lost) revoke(k);
    syncBar();
    if (lost.length) setLive('A statement is no longer available.');
    schedulePoll();
  }

  function revoke(k) {
    abortKey(k);
    if (openKey === k) closePanel(false);
    if (k === 'dp' && view === 'dp') setView('normal');
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    if (!ctx || D.visibilityState === 'hidden') return;
    pollTimer = setTimeout(async () => {
      syncMount();
      if (ctx) await checkGrants();
      else schedulePoll();
    }, (openKey || view === 'dp') ? POLL_OPEN_MS : POLL_IDLE_MS);
  }

  /* ------------------------------------------------------------------ sections */
  function abortKey(k) {
    const s = sec[k];
    s.seq++;
    if (s.ctl) s.ctl.abort();
    s.ctl = null; s.data = null; s.state = 'idle';
    if (!ctx) return;
    if (openKey === k || (ctx.panelKey === k)) { ctx.pbody.replaceChildren(); ctx.pstatus.textContent = ''; }
  }

  const wanted = k => (k === 'dp' && ctx && ctx.kind !== 'landing') ? view === 'dp' : openKey === k;

  async function loadSection(k) {
    if (k === 'dp') return;
    const s = sec[k];
    if (s.ctl) s.ctl.abort();
    const ctl = s.ctl = new AbortController();
    const seq = ++s.seq;
    s.state = 'loading'; s.data = null;
    paint(k);
    let data = null;
    try {
      const g = await checkGrants();                 // revalidate on every open
      if (seq !== s.seq) return;
      if (g && g[k]) {
        const r = await fetchJson(sectionUrl(k), ctl);
        if (r.ok) data = parseSection(r.json, k);
      }
    } catch { /* fail closed below */ }
    if (seq !== s.seq || !wanted(k)) return;         // closed, switched, revoked or superseded: apply nothing
    s.ctl = null;
    if (data) { s.data = data; s.state = 'ready'; } else { s.data = null; s.state = 'error'; }
    paint(k);
    if (data) setLive(LABEL[k] + ' loaded.');
  }

  /* ------------------------------------------------------------------ rendering (textContent only) */
  function buildTable(blk, headingId) {
    const wrap = el('div', 'j3st-tablewrap');
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-labelledby', headingId);
    const table = el('table', 'j3st-table');
    if (blk.columns) {
      const head = el('thead'), tr = el('tr');
      for (const c of blk.columns) { const th = el('th', null, c); th.scope = 'col'; tr.append(th); }
      head.append(tr); table.append(head);
    }
    const body = el('tbody');
    const foot = el('tfoot');
    blk.rows.forEach((row, i) => {
      const total = i === blk.rows.length - 1 && row[0] === 'Total';
      const tr = el('tr');
      row.forEach((v, j) => {
        const cell = el(total && j === 0 ? 'th' : 'td', (typeof v === 'number' || (j > 0 && typeof v === 'string' && /^-?[0-9][0-9,]*(\.[0-9]+)?( times)?$/.test(v))) ? 'j3st-num' : null, typeof v === 'number' ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v);
        if (total && j === 0) cell.scope = 'row';
        tr.append(cell);
      });
      (total ? foot : body).append(tr);
    });
    table.append(body);
    if (foot.childElementCount) table.append(foot);
    wrap.append(table);
    return wrap;
  }

  function renderInto(host, data) {
    const frag = D.createDocumentFragment();
    if (data.status) {
      const p = el('p', 'j3st-meta');
      p.append(el('span', 'j3st-sr', 'Status: '), el('span', 'j3st-badge', data.status));
      frag.append(p);
    }
    if (data.summary) frag.append(el('p', 'j3st-summary', data.summary));
    for (const blk of data.blocks) {
      const box = el('div', 'j3st-block');
      const id = 'j3st-h' + (++idSeq);
      const fold = /^How this is worked out$/.test(blk.heading), h = el(fold ? 'summary' : 'h3', null, blk.heading); h.id = id; const into = fold ? el('details', 'j3st-fold') : box; if (fold) box.append(into);
      into.append(h);
      for (const t of blk.paragraphs) into.append(el('p', null, t));
      if (blk.rows && blk.rows.length) box.append(buildTable(blk, id));
      frag.append(box);
    }
    host.replaceChildren(frag);
  }

  function paint(k) {
    if (!ctx) return;
    const s = sec[k];
    let host, status, title;
    if (k === 'dp' && ctx.kind !== 'landing') {
      if (view !== 'dp') return;
      host = ctx.coverBody; status = ctx.coverStatus; title = ctx.coverTitle;
    } else {
      if (openKey !== k) return;
      host = ctx.pbody; status = ctx.pstatus; title = ctx.ptitle;
    }
    if (s.state === 'ready' && s.data) {
      status.textContent = '';
      title.textContent = s.data.title;
      renderInto(host, s.data);
    } else {
      host.replaceChildren();
      title.textContent = LABEL[k];
      status.textContent = s.state === 'loading' ? 'Loading ' + LABEL[k] + '…'
        : s.state === 'error' ? LABEL[k] + ' is not available right now.' : '';
    }
  }

  /* ------------------------------------------------------------------ stage covering (reversible) */
  function sceneObjects() {
    const out = new Set();
    const B = W.B3D;
    const add = o => { if (o && typeof o.traverse === 'function') o.traverse(x => out.add(x)); };
    try {
      add(B && B.roads3j && B.roads3j.group);
      add(B && B.slabPlan3j && typeof B.slabPlan3j.activeObject === 'function' && B.slabPlan3j.activeObject());
      const scene = W.__dbg && W.__dbg.scene;
      if (scene && typeof scene.traverse === 'function') {
        scene.traverse(o => { if (/(^|[^a-z])(roads?|metro)([^a-z]|$)/i.test(String(o.name || ''))) add(o); });
      }
    } catch { /* best effort only: the opaque cover is the guarantee */ }
    return out;
  }

  function engage() {
    const c = ctx;
    if (!c || c.snap) return;
    const snap = c.snap = { inerts: [], masks: [] };
    D.documentElement.classList.add('j3st-dp');
    c.target.surface.classList.add('j3st-surface-dp');
    if (c.kind === 'viewer') {
      const stage = c.target.surface;
      const nodes = ['c', 'ovl', 'tip', 'compass', 'scalebar', 'm2dTag', 'cutBadge', 'pToggle'].map(id => D.getElementById(id));
      nodes.push(stage.querySelector('.hud'));
      for (const n of Array.from(c.target.bar.children)) if (n !== c.bar) nodes.push(n);
      for (const n of nodes) {
        // inert keeps the covered scene out of focus order, hit testing and the accessibility tree
        if (n && !n.hasAttribute('inert')) { n.setAttribute('inert', ''); snap.inerts.push(n); }
      }
      // Hide scene road / metro / plan-overlay objects without touching their own visibility or the roads toggle state.
      for (const o of sceneObjects()) {
        if (o.layers && typeof o.layers.mask === 'number') { snap.masks.push([o, o.layers.mask]); o.layers.mask = 0; }
      }
      if (snap.masks.length && W.B3D && typeof W.B3D.requestRender === 'function') W.B3D.requestRender();
      placeCover();
    }
  }

  function disengage() {
    const c = ctx;
    if (!c || !c.snap) return;
    const snap = c.snap;
    c.snap = null;
    for (const n of snap.inerts) n.removeAttribute('inert');
    for (const [o, m] of snap.masks) { try { o.layers.mask = m; } catch { /* ignore */ } }
    D.documentElement.classList.remove('j3st-dp');
    c.target.surface.classList.remove('j3st-surface-dp');
    if (snap.masks.length && W.B3D && typeof W.B3D.requestRender === 'function') W.B3D.requestRender();
  }

  function placeCover() {
    const c = ctx;
    if (!c || c.kind !== 'viewer') return;
    const v = c.target.bar;
    c.cover.style.setProperty('--j3st-top', Math.max(56, Math.ceil(v.offsetTop + v.offsetHeight + 14)) + 'px');
  }

  /* ------------------------------------------------------------------ docking, native overlays, focus helpers */
  const isSmall = () => !!(W.matchMedia && W.matchMedia(SMALL).matches);
  const nativeDrawerOpen = () => !!(D.body && D.body.classList.contains('atlasDrawerOpen'));

  // Dock the panel below every native control it could otherwise cover. Nothing is ever laid over the toolbar,
  // the header tools or the 2D/3D switch, so they stay clickable while a statement is open.
  function placePanel() {
    placeRaf = 0;
    const c = ctx;
    if (!c || c.panel.hidden) return;
    const root = D.documentElement;
    const vw = root.clientWidth || W.innerWidth, vh = W.innerHeight;
    const small = isSmall();
    const pw = c.panel.offsetWidth;
    const left = small ? 0 : Math.max(0, vw - 12 - pw), right = small ? vw : vw - 12;
    let low = 0;
    for (const sel of RESERVE) {
      for (const n of D.querySelectorAll(sel)) {
        const r = n.getBoundingClientRect();
        if (r.width > 0 && r.height > 0 && r.right > left && r.left < right && r.bottom > 0 && r.top < vh * 0.7) low = Math.max(low, r.bottom);
      }
    }
    let top = low > 0 ? Math.ceil(low) + 8 : 12;
    top = Math.max(12, Math.min(top, vh - Math.min(MIN_PANEL, Math.round(vh * 0.4))));
    c.panel.style.setProperty('--j3st-ptop', top + 'px');
    c.panel.style.setProperty('--j3st-pmax', Math.max(120, vh - top) + 'px');
  }
  function schedulePlace() {
    if (placeRaf || !ctx || !openKey) return;
    placeRaf = (W.requestAnimationFrame || (f => setTimeout(f, 16)))(placePanel);
  }
  function watchReserve(c) {
    if (c.rp || typeof ResizeObserver !== 'function') return;
    c.rp = new ResizeObserver(schedulePlace);
    for (const sel of RESERVE) for (const n of D.querySelectorAll(sel)) c.rp.observe(n);
    c.rp.observe(D.documentElement);
  }
  function unwatchReserve(c) { if (c && c.rp) { c.rp.disconnect(); c.rp = null; } }

  // A native requirement drawer and a statement are never open together: the later action wins, atomically.
  function closeNativeDrawer() {
    if (!nativeDrawerOpen()) return;
    const b = D.querySelector('#j3Directory [data-close]');
    if (b) b.click();
  }
  function nativeSnapshot() {
    const cl = D.body && D.body.classList;
    return cl ? { drawer: cl.contains('atlasDrawerOpen'), fl: cl.contains('fl-open'), fp: cl.contains('fp-open'), opts: !cl.contains('pclosed') } : null;
  }
  function onNativeChange() {
    const prev = nat, now = nat = nativeSnapshot();
    if (!now) return;
    schedulePlace();                                    // a native panel can shift the layout under an open statement
    if (!prev || !ctx || (!openKey && view !== 'dp')) return;
    // Fixed native overlays (floors, floor info, options) only exist below 961px; on desktop they are columns.
    const opened = (now.drawer && !prev.drawer) || (isSmall() && ((now.fl && !prev.fl) || (now.fp && !prev.fp) || (now.opts && !prev.opts)));
    if (!opened) return;
    if (openKey) closePanel(false);                     // false: never take focus back from the control the user just chose
    if (view === 'dp') setView('normal');
  }

  function firstBarButton(c) {
    for (const container of [c.nav, c.bar]) {
      if (!container?.isConnected) continue;
      for (const b of container.querySelectorAll('button:not([hidden])')) if (!b.closest('[hidden]')) return b;
    }
    return null;
  }
  function focusBar(c, pref) {
    const b = pref && pref.isConnected && !pref.closest('[hidden]') ? pref : firstBarButton(c);
    if (b) focusSoft(b);
  }
  // The one Close control lives in the panel header, or in the DP cover header while DP is the topmost layer.
  function placeClose() {
    const c = ctx;
    if (!c || !c.close) return;
    const host = (!openKey && view === 'dp' && c.chead) ? c.chead : c.phead;
    if (c.close.parentNode === host) return;
    const had = D.activeElement === c.close;
    host.append(c.close);
    if (had && !host.closest('[hidden]')) focusSoft(c.close);
  }
  function onClose() {
    if (!ctx) return;
    if (openKey) closePanel(true);
    else if (view === 'dp') { setView('normal'); focusSoft(ctx.btnNormal); }
  }

  /* ------------------------------------------------------------------ views and panels */
  function setView(next) {
    if (next === 'dp') setLive(DP_UNAVAILABLE);
  }

  function openPanel(k, from) {
    if (!ctx || !flags[k]) return;
    if (k === 'dp') return;
    if (openKey === k) return;
    closeNativeDrawer();
    if (openKey) { abortKey(openKey); }
    openKey = k;
    ctx.panelKey = k;
    opener = from || (ctx.bar.contains(D.activeElement) ? D.activeElement : null);
    ctx.panel.hidden = false;
    ctx.ptitle.textContent = LABEL[k];
    ctx.pbody.replaceChildren();
    placeClose();
    placePanel();
    watchReserve(ctx);
    syncBar();
    focusSoft(ctx.ptitle);
    loadSection(k);
    schedulePoll();
  }

  // user === true: the person closed it (Close, Escape, toggle) -> restore focus if it was in our UI or nowhere.
  // user === false: closed by a revoke, reset or a native panel opening -> restore only if focus was inside our panel,
  // so a freshly chosen native control keeps its focus.
  function closePanel(user = true) {
    if (!ctx || !openKey) return;
    const c = ctx, k = openKey, a = D.activeElement;
    const inside = !!(a && c.owns(a));
    const free = !a || a === D.body || a === D.documentElement;
    openKey = null;
    c.panelKey = null;
    abortKey(k);
    c.panel.hidden = true;
    c.pbody.replaceChildren();
    c.pstatus.textContent = '';
    c.ptitle.textContent = '';
    unwatchReserve(c);
    const back = opener; opener = null;
    placeClose();
    syncBar();
    if (inside || (user && free)) {
      if (back && back.isConnected && !back.closest('[hidden]')) focusSoft(back);
      else focusBar(c);
    }
    schedulePoll();
  }

  function resetToNormal() {
    if (view === 'dp') setView('normal');
    if (openKey) closePanel(false);
  }

  function hardReset() {
    if (ctx) { resetToNormal(); }
    for (const k of KEYS) abortKey(k);
  }

  function setLive(msg) {
    if (!ctx) return;
    ctx.live.textContent = '';
    setTimeout(() => { if (ctx) ctx.live.textContent = msg; }, 30);
  }

  /* ------------------------------------------------------------------ toolbar */
  function syncBar() {
    const c = ctx;
    if (!c) return;
    const any = KEYS.some(k => flags[k]);
    const hadFocus = c.bar.contains(D.activeElement) || c.nav.contains(D.activeElement);
    c.bar.hidden = !any && !c.seg;
    c.nav.hidden = !(flags.fsi || flags.builtup || flags.area); rowHint(c);
    const press = (b, on) => { b.setAttribute('aria-pressed', String(on)); };
    if (c.seg) {
      c.seg.hidden = false;
      press(c.btnNormal, view === 'normal');
      press(c.btnDp, false);
    }
    for (const k of ['dp', 'fsi', 'builtup', 'area']) {
      const b = c.btns[k];
      if (!b) continue;
      b.hidden = !flags[k];
      b.setAttribute('aria-expanded', String(openKey === k));
    }
    if (hadFocus && (D.activeElement === D.body || !D.activeElement || D.activeElement.closest('[hidden]'))) {
      const first = firstBarButton(c);
      if (first) focusSoft(first);
    }
  }

  /* ------------------------------------------------------------------ mounting */
  function findTarget() {
    const fb = D.getElementById('j3WebglFallback');
    const fbBar = fb && fb.querySelector('.j3fb-controls');
    if (fbBar) return { kind: 'fallback', bar: fbBar, surface: fb, plan: fb.querySelector('.j3fb-plan') };
    const stage = D.getElementById('stage');
    const views = stage && stage.querySelector('.views');
    if (views) return { kind: 'viewer', bar: views, surface: stage };
    const top = D.querySelector('header.top .wrap');
    if (top) return { kind: 'landing', bar: top, surface: null };
    return null;
  }

  function mkButton(label, attr, value) {
    const b = el('button', 'j3st-btn', label);
    b.type = 'button';
    b.setAttribute(attr, value);
    return b;
  }

  /* the top bar of a narrow window is one sideways-scrolling row while a statement is on (see statements.css); the fades say that it scrolls */
  function rowHint(c) {
    const tb = c && c.nav && c.nav.parentNode; if (!tb || tb.id !== 'j3Toolbar') return;
    tb.classList.toggle('j3st-onerow', !c.nav.hidden);
    const upd = () => { const on = tb.classList.contains('j3st-onerow'), max = tb.scrollWidth - tb.clientWidth; tb.classList.toggle('j3st-more-r', on && tb.scrollLeft < max - 14); tb.classList.toggle('j3st-more-l', on && tb.scrollLeft > 2); };
    if (!tb.dataset.j3stRow) { tb.dataset.j3stRow = '1'; tb.addEventListener('scroll', upd, { passive: true }); W.addEventListener('resize', upd); }
    upd();
  }
  function placeStatements(c) {
    const floors = c.kind === 'viewer' && D.querySelector('#j3Toolbar > #b3jFloors');
    if (!floors) return;
    if (c.nav.nextElementSibling !== floors) floors.before(c.nav);
    for (const k of ['fsi', 'builtup', 'area']) {
      const b = c.btns[k];
      if (b.parentNode !== c.nav) { b.classList.add('btn'); c.nav.append(b); } rowHint(c);
    }
  }
  function mount(t) {
    const c = { kind: t.kind, target: t, snap: null, panelKey: null, btns: {} };
    const bar = c.bar = el('div', 'j3st-bar');
    c.nav = el('div', 'j3st-bar j3st-statementnav');
    c.nav.hidden = true;
    c.nav.setAttribute('role', 'group');
    c.nav.setAttribute('aria-label', 'Area and FSI statements');
    bar.id = 'j3st-bar';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Statements');
    bar.dataset.j3st = 'bar';
    bar.hidden = true;

    const withStage = t.kind !== 'landing';
    if (withStage) {
      const seg = c.seg = el('div', 'j3st-seg');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', 'Plan view');
      seg.hidden = true;
      c.btnNormal = mkButton('Normal View', 'data-j3st-view', 'normal');
      c.btnDp = mkButton(LABEL.dp, 'data-j3st-view', 'dp');
      c.btnNormal.setAttribute('aria-pressed', 'true');
      c.btnDp.setAttribute('aria-pressed', 'false');
      c.btnDp.disabled = true;
      c.btnDp.title = DP_UNAVAILABLE;
      const note = el('span', 'j3st-dp-availability', DP_UNAVAILABLE);
      note.id = 'j3st-dp-availability';
      c.btnDp.setAttribute('aria-describedby', note.id);
      seg.append(c.btnNormal, c.btnDp, note);
      bar.append(seg);
    }
    for (const k of ['fsi', 'builtup', 'area']) { c.btns[k] = mkButton(LABEL[k], 'data-j3st-open', k); if (t.kind !== 'viewer') bar.append(c.btns[k]); }   /* on the viewer the buttons are never put inside the stage's button row: they wait (detached) for the top bar and move straight into it, so the stage never grows tall before the first camera fit */
    for (const k of Object.keys(c.btns)) {
      c.btns[k].setAttribute('aria-haspopup', 'dialog');
      c.btns[k].setAttribute('aria-expanded', 'false');
      c.btns[k].setAttribute('aria-controls', 'j3st-panel');
      c.btns[k].hidden = true;
    }

    // side panel (Area / FSI, and DP on landing pages)
    const panel = c.panel = el('section', 'j3st-panel');
    panel.id = 'j3st-panel';
    panel.hidden = true;
    panel.tabIndex = -1;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'false');
    panel.setAttribute('aria-labelledby', 'j3st-panel-title');
    panel.dataset.j3st = 'panel';
    const head = c.phead = el('div', 'j3st-phead');
    c.ptitle = el('h2', 'j3st-title');
    c.ptitle.id = 'j3st-panel-title';
    c.ptitle.tabIndex = -1;
    // The only Close control in the page. It sits in the panel header, and moves into the DP cover header while DP is on top.
    const close = c.close = el('button', 'j3st-btn j3st-close', 'Close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close statement');
    close.dataset.j3stClose = '1';
    close.addEventListener('click', onClose);
    head.append(c.ptitle, close);
    c.pstatus = el('p', 'j3st-status');
    c.pstatus.setAttribute('role', 'status');
    c.pbody = el('div', 'j3st-pbody');
    panel.append(head, c.pstatus, c.pbody);
    c.live = el('div', 'j3st-live j3st-sr');
    c.live.setAttribute('role', 'status');
    c.live.setAttribute('aria-live', 'polite');
    D.body.append(panel, c.live);

    // An unverified DP source never mounts a cover or a panel.

    t.bar.append(bar);
    placeStatements(c);
    c.alive = () => bar.isConnected && panel.isConnected && t.bar.isConnected && (!c.cover || c.cover.isConnected);
    c.owns = n => !!n && n.nodeType === 1 && (bar.contains(n) || c.nav.contains(n) || panel.contains(n) || (c.cover ? c.cover.contains(n) : false));

    bar.addEventListener('click', onBarClick);
    c.nav.addEventListener('click', onBarClick);
    return c;
  }

  // Restore the scene exactly as found, drop all content, then remove our nodes.
  function unmount(c) {
    if (!c) return;
    try { if (ctx === c) hardReset(); } catch { /* ignore */ }
    ctx = null;
    clearTimeout(pollTimer);
    view = 'normal'; openKey = null; opener = null;
    for (const k of KEYS) abortKey(k);
    if (c.ro) c.ro.disconnect();
    unwatchReserve(c);
    for (const n of [c.bar, c.nav, c.panel, c.cover, c.live]) if (n && n.parentNode) n.remove();
  }

  function syncMount() {
    if (ctx && ctx.alive()) { placeStatements(ctx); return; }
    if (ctx) unmount(ctx);
    const t = findTarget();
    if (!t || !D.body) return;
    ctx = mount(t);
    syncBar();
    checkGrants(true).then(() => { if (ctx) handleLink(); });
    schedulePoll();
  }

  function queueSync() {
    if (syncQueued) return;
    syncQueued = true;
    Promise.resolve().then(() => { syncQueued = false; syncMount(); });
  }

  /* ------------------------------------------------------------------ events */
  function onBarClick(e) {
    const b = e.target && e.target.closest && e.target.closest('button');
    if (!b || !ctx) return;
    if (b.dataset.j3stView) {
      if (b.dataset.j3stView === 'dp') {
        if (view !== 'dp') { setView('dp'); }
      } else setView('normal');
      return;
    }
    const k = b.dataset.j3stOpen;
    if (!KEYS.includes(k)) return;
    if (openKey === k) closePanel(true);
    else openPanel(k, b);
  }

  const SHORTCUT = /^(?:ArrowUp|ArrowDown|[a-zA-Z0-9?])$/;
  const modalOpen = () => !!D.querySelector('#pvModal.open,#aiModal.open,#rsModal.open');
  const typing = t => !!(t && t.closest && t.closest('input,select,textarea,[contenteditable=""],[contenteditable="true"]'));

  W.addEventListener('keydown', e => {
    if (!ctx || modalOpen()) return;                       // a viewer modal owns the keyboard
    const t = e.target;
    const mine = ctx.owns(t);
    if (e.key === 'Escape') {
      if (e.defaultPrevented || e.isComposing || (!openKey && view !== 'dp')) return;
      // another overlay (native requirement drawer, a dialog, a text field) owns this Escape when focus is inside it
      if (!mine && t && t.closest && t.closest('#j3Directory,dialog,[role="dialog"],[role="alertdialog"],input,select,textarea,[contenteditable=""],[contenteditable="true"]')) return;
      e.preventDefault(); e.stopPropagation();
      if (openKey) closePanel(true);                   // the panel sits above the DP cover: it goes first
      else { setView('normal'); if (mine) focusSoft(ctx.btnNormal); }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || typing(t)) return;
    // Keep the viewer's single-key shortcuts (floor up/down, I, D, P, T, F, A, M, O, R, 1-9) away from the
    // hidden scene while it is covered, and away from scrolling inside our own panel.
    if (SHORTCUT.test(e.key) && (mine || view === 'dp')) e.stopPropagation();
  }, true);

  D.addEventListener('click', e => {
    if (!ctx) return;
    const t = e.target;
    if (t && t.closest && t.closest('#bReset,#b3jReset,#b3jResetFromPlan')) resetToNormal();
  }, true);

  function linkKey() {
    try {
      const h = new URLSearchParams(location.hash.replace(/^#/, ''));
      const v = h.get('st') !== null ? h.get('st') : h.get('x.st');
      return KEYS.includes(v) ? v : null;
    } catch { return null; }
  }

  function activate(k) {
    if (k === 'dp') { setLive(DP_UNAVAILABLE); return; }
    if (ctx && flags[k]) openPanel(k, null);
  }

  function handleLink() {
    const k = linkKey();
    if (!k) { lastLink = null; return; }
    if (k === lastLink) return;
    lastLink = k;
    activate(k);
  }

  W.addEventListener('hashchange', () => {
    if (!ctx) return;
    const k = linkKey();
    if (k) checkGrants().then(() => activate(k));      // a new navigation to a deep link: re-check, then open
  });

  const revalidate = () => { if (ctx) { syncMount(); if (ctx) checkGrants(); } };
  W.addEventListener('focus', revalidate);
  W.addEventListener('online', revalidate);
  D.addEventListener('visibilitychange', () => {
    if (D.visibilityState === 'visible') { revalidate(); schedulePoll(); } else clearTimeout(pollTimer);
  });
  // Private text must not sit in a back/forward-cache snapshot.
  W.addEventListener('pagehide', () => { hardReset(); });
  W.addEventListener('pageshow', e => { if (e.persisted) revalidate(); });

  const onGeom = () => { if (ctx && openKey) schedulePlace(); };
  W.addEventListener('resize', onGeom);
  W.addEventListener('orientationchange', onGeom);
  W.addEventListener('scroll', onGeom, { passive: true });
  if (W.visualViewport) { W.visualViewport.addEventListener('resize', onGeom); }

  /* ------------------------------------------------------------------ boot */
  async function cssReady() {
    const ok = () => getComputedStyle(D.documentElement).getPropertyValue('--j3st-css').trim() === '1';
    if (ok()) return true;
    if (SCRIPT_SRC && !D.querySelector('link[rel~="stylesheet"][href*="statements.css"]')) {
      const l = D.createElement('link');
      l.rel = 'stylesheet';
      l.href = new URL('statements.css', SCRIPT_SRC).href;   // sibling of this script, not of the page route
      l.dataset.j3st = 'css';
      D.head.append(l);
    }
    for (let i = 0; i < 60; i++) { await sleep(100); if (ok()) return true; }
    return false;                                               // no stylesheet, no controls
  }

  async function init() {
    if (!(await cssReady())) return;
    const mo = new MutationObserver(queueSync);
    mo.observe(D.documentElement, { childList: true });
    const topbar = D.querySelector('.topbar');
    if (topbar) mo.observe(topbar, { childList: true });
    if (D.body) mo.observe(D.body, { childList: true });        // catches the fallback's body.replaceChildren(main)
    if (D.body) {
      nat = nativeSnapshot();
      new MutationObserver(onNativeChange).observe(D.body, { attributes: true, attributeFilter: ['class'] });
    }
    syncMount();
  }

  W.J3Statements = Object.freeze({
    version: 2,
    state: () => ({
      kind: ctx ? ctx.kind : null, known, flags: Object.assign({}, flags), view, open: openKey,
      sections: { dp: sec.dp.state, fsi: sec.fsi.state, builtup: sec.builtup.state, area: sec.area.state }
    }),
    open: k => { if (KEYS.includes(k)) activate(k); },
    close: () => { resetToNormal(); },
    setView: v => { if (v === 'dp') setView('dp'); else setView('normal'); },
    refresh: () => checkGrants(true).then(f => f && Object.assign({}, f))
  });

  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', init, { once: true });
  else init();
})();
