/*
 * Option 3J admin - operator page.
 *
 * Rules this file keeps (tests/ui.test.cjs checks them):
 *  - The token lives in one closure variable. Never in storage, cookies, the URL after opening the private link, the DOM after
 *    submit, a log line, or an error message. Sign-out and every auth failure drop it.
 *  - The only network call is  GET/PATCH /api/atlas/admin/features?option=3j  with a Bearer header.
 *    The private section endpoint is never requested: this page never holds private bytes.
 *  - Anything other than a 200 JSON object with exactly the booleans dp, area, fsi is a failure.
 *    On failure the flags are cleared and every switch is disabled (fail closed).
 *  - A PATCH sends exactly one property. One mutation at a time. Enabling asks for confirmation.
 *  - Text is written with textContent only; no HTML is ever built from data.
 */
(function () {
  'use strict';

  const OPTION = '3j';
  const KEYS = ['dp', 'fsi', 'builtup', 'area'];
  const LABELS = { 'dp': 'DP Plan', 'fsi': 'FSI statement under 33(19)', 'builtup': 'Built-up statement', 'area': 'Construction area' };
  const ENDPOINT = '/api/atlas/admin/features?option=' + OPTION;
  const TIMEOUT_MS = 10000;
  const MAX_RESPONSE_CHARS = 1024;

  const REQUIRED_IDS = ['atlas-admin', 'signin', 'token', 'unlock', 'signin-msg', 'panel', 'refresh', 'signout', 'status', 'verified']
    .concat(...KEYS.map((k) => ['sw-' + k, 'state-' + k, 'confirm-' + k, 'confirm-' + k + '-yes', 'confirm-' + k + '-no']));

  function failure(kind) {
    return { atlasFailure: true, kind };
  }

  /* Exactly the three booleans, nothing else. Returns a fresh object or null. */
  function validFlags(value) {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
    const own = Object.keys(value);
    if (own.length !== KEYS.length) return null;
    for (const k of KEYS) {
      if (!Object.prototype.hasOwnProperty.call(value, k) || typeof value[k] !== 'boolean') return null;
    }
    return { dp: value.dp, fsi: value.fsi, builtup: value.builtup, area: value.area };
  }

  function validateToken(raw) {
    const token = String(raw).trim();
    if (token.length === 0) return { error: 'Enter the admin token.' };
    if (token.length > 512 || !/^[\x21-\x7e]+$/.test(token)) return { error: 'That token has unsupported characters.' };
    return { token };
  }

  const FAILURE_TEXT = {
    auth: 'The token was not accepted.',
    network: 'Could not reach the service.',
    server: 'The service is unavailable or returned an error.',
    invalid: 'The service returned an unexpected response.',
  };

  function createAdmin(env) {
    const doc = env.document;
    const doFetch = env.fetch;
    const AbortCtl = env.AbortController;
    const setTimer = env.setTimeout;
    const clearTimer = env.clearTimeout;
    const now = env.now || (() => new Date());

    const $ = (id) => {
      const el = doc.getElementById(id);
      if (!el) throw new Error('missing element #' + id);
      return el;
    };
    const el = {};
    for (const id of REQUIRED_IDS) el[id] = $(id);

    const state = {
      phase: 'locked', // locked | unlocking | ready | busy | unavailable
      flags: null, // {dp, area, fsi} or null (unknown)
      token: null,
      epoch: 0, // bumps on sign-out and sign-in: late responses from older sessions are ignored
      pendingConfirm: null,
      busyKey: null,
      controller: null,
    };

    function setText(node, text, kind) {
      node.textContent = text;
      node.setAttribute('data-kind', kind || '');
    }

    function focus(node) {
      if (node && typeof node.focus === 'function') node.focus();
    }

    function render() {
      const p = state.phase;
      doc.body.setAttribute('data-state', p);
      const inSignin = p === 'locked' || p === 'unlocking';
      el.signin.hidden = !inSignin;
      el.panel.hidden = inSignin;
      el.token.disabled = p === 'unlocking';
      el.unlock.disabled = p === 'unlocking';
      el.unlock.textContent = p === 'unlocking' ? 'Checking…' : 'Unlock';
      el.refresh.disabled = !(p === 'ready' || p === 'unavailable');
      el.signout.disabled = inSignin;

      for (const k of KEYS) {
        const known = state.flags !== null && typeof state.flags[k] === 'boolean';
        const on = known && state.flags[k] === true;
        el['sw-' + k].setAttribute('aria-checked', on ? 'true' : 'false');
        el['sw-' + k].disabled = !(p === 'ready' && known);
        el['state-' + k].textContent = known ? (on ? 'Enabled · public' : 'Disabled') : 'Unknown';
        el['state-' + k].setAttribute('data-value', known ? (on ? 'on' : 'off') : 'unknown');
        el['state-' + k].setAttribute('data-pending', state.busyKey === k ? 'true' : 'false');
        el['confirm-' + k].hidden = state.pendingConfirm !== k || p !== 'ready';
      }
    }

    function setPhase(phase) {
      state.phase = phase;
      render();
    }

    function stamp() {
      el.verified.textContent = 'Read from the server at ' + now().toLocaleTimeString() + '.';
    }

    function dropController(controller) {
      if (state.controller === controller) state.controller = null;
    }

    /* One request, one verdict: resolves to validated flags or rejects with failure(kind). */
    function request(method, patchBody) {
      const token = state.token;
      if (!token) return Promise.reject(failure('auth'));
      const controller = new AbortCtl();
      state.controller = controller;
      const timer = setTimer(() => controller.abort(), TIMEOUT_MS);
      const headers = { Authorization: 'Bearer ' + token, Accept: 'application/json' };
      const init = {
        method,
        headers,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        mode: 'same-origin',
        signal: controller.signal,
      };
      if (patchBody) {
        headers['Content-Type'] = 'application/json';
        init.body = JSON.stringify(patchBody);
      }
      let sent;
      try {
        sent = Promise.resolve(doFetch(ENDPOINT, init));
      } catch (e) {
        sent = Promise.reject(e);
      }
      return sent
        .then((res) => {
          if (res.status === 401 || res.status === 403) throw failure('auth');
          if (res.status !== 200) throw failure('server');
          const type = (res.headers && res.headers.get && res.headers.get('content-type')) || '';
          if (!/^application\/json(\s*;|$)/i.test(type)) throw failure('invalid');
          return res.text();
        })
        .then((text) => {
          if (typeof text !== 'string' || text.length > MAX_RESPONSE_CHARS) throw failure('invalid');
          let parsed;
          try {
            parsed = JSON.parse(text);
          } catch (e) {
            throw failure('invalid');
          }
          const flags = validFlags(parsed);
          if (!flags) throw failure('invalid');
          return flags;
        })
        .catch((e) => {
          throw e && e.atlasFailure ? e : failure('network');
        })
        .finally(() => {
          clearTimer(timer);
          dropController(controller);
        });
    }

    function signOut(message, kind) {
      state.epoch += 1;
      if (state.controller) {
        try {
          state.controller.abort();
        } catch (e) {
          /* already settled */
        }
        state.controller = null;
      }
      state.token = null;
      state.flags = null;
      state.pendingConfirm = null;
      state.busyKey = null;
      el.token.value = '';
      setText(el.status, '', '');
      el.verified.textContent = '';
      setText(el['signin-msg'], message || '', kind || '');
      setPhase('locked');
      focus(el.token);
    }

    function onUnlock() {
      if (state.phase !== 'locked') return;
      const checked = validateToken(el.token.value);
      el.token.value = ''; // the DOM never keeps the token
      if (checked.error) {
        setText(el['signin-msg'], checked.error, 'error');
        return;
      }
      state.token = checked.token;
      state.epoch += 1;
      const epoch = state.epoch;
      setText(el['signin-msg'], 'Checking with the server…', '');
      setPhase('unlocking');
      request('GET').then(
        (flags) => {
          if (epoch !== state.epoch) return;
          state.flags = flags;
          setText(el['signin-msg'], '', '');
          setText(el.status, 'Signed in.', 'ok');
          stamp();
          setPhase('ready');
        },
        (e) => {
          if (epoch !== state.epoch) return;
          signOut(FAILURE_TEXT[e.kind] + ' Nothing was unlocked.', 'error');
        },
      );
    }

    /* A read of the authoritative flags. Failure clears them and disables every switch. */
    function reload(okMessage, okKind, failLead) {
      const epoch = state.epoch;
      state.pendingConfirm = null;
      state.busyKey = null;
      setText(el.status, 'Reading from the server…', '');
      setPhase('busy');
      request('GET').then(
        (flags) => {
          if (epoch !== state.epoch) return;
          state.flags = flags;
          setText(el.status, okMessage, okKind);
          stamp();
          setPhase('ready');
        },
        (e) => {
          if (epoch !== state.epoch) return;
          fail(e, failLead || 'Could not read the current state.');
        },
      );
    }

    function fail(e, lead) {
      if (e.kind === 'auth') {
        signOut('Signed out: ' + FAILURE_TEXT.auth, 'error');
        return;
      }
      state.flags = null;
      state.pendingConfirm = null;
      state.busyKey = null;
      el.verified.textContent = '';
      setText(el.status, lead + ' ' + FAILURE_TEXT[e.kind] + ' Switches are disabled; use Refresh to try again.', 'error');
      setPhase('unavailable');
    }

    function save(key, value) {
      const epoch = state.epoch;
      state.pendingConfirm = null;
      state.busyKey = key;
      setText(el.status, 'Saving ' + LABELS[key] + '…', '');
      setPhase('busy');
      const body = {};
      body[key] = value;
      request('PATCH', body).then(
        (flags) => {
          if (epoch !== state.epoch) return;
          if (flags[key] !== value) {
            // Wrong answer to a write: do not trust it, read the truth.
            state.flags = null;
            state.busyKey = null;
            render();
            reload('The update was not confirmed. Showing the stored state.', 'error', 'The update was not confirmed and the state could not be read.');
            return;
          }
          state.flags = flags;
          state.busyKey = null;
          setText(el.status, LABELS[key] + ' is now ' + (value ? 'enabled' : 'disabled') + '.', 'ok');
          stamp();
          setPhase('ready');
          focus(el['sw-' + key]);
        },
        (e) => {
          if (epoch !== state.epoch) return;
          if (e.kind === 'auth') {
            fail(e);
            return;
          }
          // The write may or may not have happened: forget what we showed, then read the truth.
          state.flags = null;
          state.busyKey = null;
          render();
          reload('The update failed (' + FAILURE_TEXT[e.kind].toLowerCase().replace(/\.$/, '') + '). Showing the stored state.', 'error', 'The update failed and the state could not be read.');
        },
      );
    }

    function onToggle(key) {
      if (state.phase !== 'ready' || state.flags === null) return;
      if (state.flags[key] === true) {
        save(key, false); // turning off needs no confirmation
        return;
      }
      if (state.pendingConfirm === key) {
        state.pendingConfirm = null;
        render();
        return;
      }
      state.pendingConfirm = key;
      setText(el.status, 'Confirm to enable ' + LABELS[key] + '.', '');
      render();
      focus(el['confirm-' + key + '-no']); // safe default: Cancel
    }

    function onConfirm(key, yes) {
      if (state.phase !== 'ready' || state.pendingConfirm !== key) return;
      if (yes) {
        save(key, true);
        return;
      }
      state.pendingConfirm = null;
      setText(el.status, '', '');
      render();
      focus(el['sw-' + key]);
    }

    function start() {
      el.unlock.addEventListener('click', onUnlock);
      el.token.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          if (typeof ev.preventDefault === 'function') ev.preventDefault();
          onUnlock();
        }
      });
      el.signout.addEventListener('click', () => signOut('Signed out.', ''));
      el.refresh.addEventListener('click', () => {
        if (state.phase === 'ready' || state.phase === 'unavailable') reload('Up to date.', 'ok');
      });
      for (const k of KEYS) {
        el['sw-' + k].addEventListener('click', () => onToggle(k));
        el['confirm-' + k + '-yes'].addEventListener('click', () => onConfirm(k, true));
        el['confirm-' + k + '-no'].addEventListener('click', () => onConfirm(k, false));
      }
      el.token.value = '';
      setPhase('locked');
      // Fragment is deliberately not sent to the server, logs or Referer. Discard it before requests.
      if (env.location && env.history) {
        const key = new URLSearchParams(env.location.hash.slice(1)).get('key');
        if (key !== null) env.history.replaceState(null, '', env.location.pathname + env.location.search);
        if (typeof key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(key)) {
          el.token.value = key;
          onUnlock();
        }
      }
    }

    /* What tests may look at. Never contains the token. */
    function snapshot() {
      return {
        phase: state.phase,
        flags: state.flags ? { dp: state.flags.dp, fsi: state.flags.fsi, builtup: state.flags.builtup, area: state.flags.area } : null,
        pendingConfirm: state.pendingConfirm,
        busyKey: state.busyKey,
        tokenHeld: state.token !== null,
      };
    }

    return { start, signOut, snapshot };
  }

  if (typeof module === 'object' && module !== null && module.exports) {
    module.exports = { createAdmin, validFlags, validateToken, REQUIRED_IDS, ENDPOINT, KEYS };
  } else if (typeof document !== 'undefined' && document.getElementById('atlas-admin')) {
    createAdmin({
      document,
      fetch: window.fetch.bind(window),
      AbortController: window.AbortController,
      setTimeout: window.setTimeout.bind(window),
      clearTimeout: window.clearTimeout.bind(window),
      location: window.location,
      history: window.history,
    }).start();
  }
})();
