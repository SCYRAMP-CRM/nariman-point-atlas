'use strict';
/*
 * Local emulation of the Vercel Build Output API v3 `config.json` routing, enough to exercise a
 * candidate's EXACT route order. It is NOT Vercel's router: every point where behavior had to be
 * assumed is listed in ASSUMPTIONS and is also recorded per decision (`assumed`).
 *
 *   createRouter(config, { staticFiles:Set<string>, functions:Set<string>, queryMerge })
 *     .route({ method, pathname, rawQuery }) -> decision
 *
 * decision.kind: 'static' | 'function' | 'status' | 'notfound' | 'external' | 'unsupported'
 * decision.trace: every route that matched, in order: { index, src, dest?, status?, continue }
 * decision.headers: accumulated route headers (later routes override earlier), as {name: value}
 *
 * Nothing here touches the network or the disk: callers supply the static/function indexes.
 */

const REDIRECT = new Set([301, 302, 303, 307, 308]);
const KNOWN_PHASES = new Set(['filesystem', 'rewrite', 'resource', 'hit', 'miss', 'error']);

const ASSUMPTIONS = Object.freeze({
  anchoring: 'src is matched against the whole pathname (implicitly anchored), query string excluded, raw (not percent-decoded)',
  caseSensitivity: 'src is case-insensitive unless the route sets caseSensitive:true; static file names are matched case-sensitively (Linux)',
  terminalMatch: 'a matching route without continue:true ends routing; its dest is then looked up as an exact static file or function (miss -> 404) unless check:true',
  headers: 'headers of every matched route accumulate (later wins); a function response may override them',
  queryMerge: 'original and dest query strings are merged; duplicate keys resolved by the queryMerge policy (dest-wins by default)',
  dirIndex: 'a pathname ending in "/" falls back to <path>index.html in the filesystem phase',
  phases: 'only routes before handle:filesystem, after it, and handle:rewrite are evaluated; other handle phases are reported as unsupported',
});

function substitute(template, match) {
  return String(template).replace(/\$(\d+|[A-Za-z_][A-Za-z0-9_]*)/g, (whole, name) => {
    if (/^\d+$/.test(name)) return match[Number(name)] === undefined ? '' : match[Number(name)];
    const g = match.groups && match.groups[name];
    return g === undefined ? '' : g;
  });
}

function splitQuery(s) {
  const i = s.indexOf('?');
  return i < 0 ? { path: s, query: '' } : { path: s.slice(0, i), query: s.slice(i + 1) };
}

function keyOf(seg) {
  const i = seg.indexOf('=');
  return i < 0 ? seg : seg.slice(0, i);
}

function mergeQuery(origQuery, destQuery, policy) {
  const orig = origQuery === '' ? [] : origQuery.split('&');
  const dest = destQuery === '' ? [] : destQuery.split('&');
  if (policy === 'append') return orig.concat(dest).join('&');
  if (policy === 'orig-wins') {
    const have = new Set(orig.map(keyOf));
    return orig.concat(dest.filter((s) => !have.has(keyOf(s)))).join('&');
  }
  const destKeys = new Set(dest.map(keyOf)); // 'dest-wins'
  return orig.filter((s) => !destKeys.has(keyOf(s))).concat(dest).join('&');
}

function compile(config) {
  const lists = { pre: [], after: [], rewrite: [] };
  const unsupported = [];
  const warnings = [];
  const routes = Array.isArray(config && config.routes) ? config.routes : [];
  let phase = 'pre';
  let filesystemIndex = -1;
  routes.forEach((r, index) => {
    if (!r || typeof r !== 'object') {
      unsupported.push({ index, why: 'route is not an object' });
      return;
    }
    if (r.handle !== undefined) {
      if (r.handle === 'filesystem') {
        if (filesystemIndex < 0) filesystemIndex = index;
        phase = 'after';
      } else if (r.handle === 'rewrite') {
        phase = 'rewrite';
      } else if (KNOWN_PHASES.has(r.handle)) {
        phase = 'ignored:' + r.handle;
        unsupported.push({ index, why: 'handle:' + r.handle + ' phase is not emulated' });
      } else {
        phase = 'ignored:' + r.handle;
        unsupported.push({ index, why: 'unknown handle ' + JSON.stringify(r.handle) });
      }
      return;
    }
    if (phase.startsWith('ignored:')) {
      unsupported.push({ index, why: 'route inside ' + phase + ' is not evaluated' });
      return;
    }
    if (typeof r.src !== 'string') {
      unsupported.push({ index, why: 'route has no src' });
      return;
    }
    for (const field of ['has', 'missing', 'locale', 'middlewarePath', 'middlewareRawSrc', 'transforms', 'mitigate']) {
      if (r[field] !== undefined) unsupported.push({ index, why: 'route field "' + field + '" is not emulated' });
    }
    let regex;
    try {
      regex = new RegExp('^(?:' + r.src + ')$', r.caseSensitive === true ? '' : 'i');
    } catch (err) {
      unsupported.push({ index, why: 'src is not a JavaScript-compatible regular expression: ' + err.message });
      return;
    }
    const methods = Array.isArray(r.methods) ? new Set(r.methods.map((m) => String(m).toUpperCase())) : null;
    lists[phase].push({ index, raw: r, regex, methods });
  });
  return { lists, unsupported, warnings, filesystemIndex, routeCount: routes.length };
}

function createRouter(config, env) {
  const compiled = compile(config);
  const staticFiles = env.staticFiles;
  const functions = env.functions;
  const policy = env.queryMerge || 'dest-wins';

  function lookupFilesystem(pathname, assumed) {
    let rel;
    try {
      rel = pathname.startsWith('/') ? pathname.slice(1) : pathname;
      rel = rel.split('/').map((s) => decodeURIComponent(s)).join('/');
    } catch (_) {
      return null;
    }
    if (rel.includes('\\') || rel.includes('\0')) return null;
    if (staticFiles.has(rel)) return { type: 'static', file: rel };
    if (rel === '' || rel.endsWith('/')) {
      if (staticFiles.has(rel + 'index.html')) {
        assumed.add('dirIndex');
        return { type: 'static', file: rel + 'index.html' };
      }
    }
    if (functions.has('/' + rel)) return { type: 'function', fn: '/' + rel };
    return null;
  }

  function applyHeaders(state, route, match) {
    const h = route.raw.headers;
    if (!h || typeof h !== 'object') return;
    for (const [name, value] of Object.entries(h)) {
      state.headers.set(name.toLowerCase(), { name, value: substitute(value, match) });
    }
  }

  function finalize(state, partial) {
    const headers = {};
    for (const { name, value } of state.headers.values()) headers[name] = value;
    return Object.assign({ headers, trace: state.trace, assumed: [...state.assumed], pathname: state.pathname, rawQuery: state.query }, partial);
  }

  function serveFromFilesystem(state, found) {
    if (found.type === 'static') return finalize(state, { kind: 'static', file: found.file });
    return finalize(state, { kind: 'function', fn: found.fn });
  }

  // Runs one list of routes. Returns a decision, or null to fall through to the next phase.
  function runList(list, state, method) {
    for (const route of list) {
      if (route.methods && !route.methods.has(method)) continue;
      const match = route.regex.exec(state.pathname);
      if (!match) continue;
      const r = route.raw;
      const entry = { index: route.index, src: r.src };
      if (r.dest !== undefined) entry.dest = r.dest;
      if (r.status !== undefined) entry.status = r.status;
      entry.continue = r.continue === true;
      state.trace.push(entry);
      applyHeaders(state, route, match);

      if (typeof r.dest === 'string') {
        const dest = substitute(r.dest, match);
        if (/^[a-z][a-z0-9+.-]*:/i.test(dest) || dest.startsWith('//')) {
          return finalize(state, { kind: 'external', dest: '(external destination blocked)' });
        }
        if (r.status !== undefined && REDIRECT.has(r.status)) {
          const { path: p, query: q } = splitQuery(dest);
          return finalize(state, { kind: 'status', status: r.status, location: p + (q ? '?' + q : '') });
        }
        const parts = splitQuery(dest);
        state.pathname = parts.path;
        state.query = mergeQuery(state.query, parts.query, policy);
        state.rewritten = true;
      } else if (r.status !== undefined && r.continue !== true) {
        if (REDIRECT.has(r.status)) {
          const loc = state.headers.get('location');
          return finalize(state, { kind: 'status', status: r.status, location: loc ? loc.value : undefined });
        }
        return finalize(state, { kind: 'status', status: r.status });
      }

      if (r.continue === true) continue;
      const found = lookupFilesystem(state.pathname, state.assumed);
      if (found) return serveFromFilesystem(state, found);
      if (r.check === true) continue;
      return finalize(state, { kind: 'notfound' }); // terminal match whose dest is not in the filesystem
    }
    return null;
  }

  function route({ method, pathname, rawQuery }) {
    const m = String(method || 'GET').toUpperCase();
    const state = {
      pathname,
      query: rawQuery || '',
      headers: new Map(),
      trace: [],
      assumed: new Set(),
      rewritten: false,
    };
    const first = runList(compiled.lists.pre, state, m);
    if (first) return first;
    const found = lookupFilesystem(state.pathname, state.assumed);
    if (found) return serveFromFilesystem(state, found);
    const second = runList(compiled.lists.after, state, m);
    if (second) return second;
    const third = runList(compiled.lists.rewrite, state, m);
    if (third) return third;
    return finalize(state, { kind: 'notfound' });
  }

  return {
    route,
    unsupported: compiled.unsupported,
    filesystemIndex: compiled.filesystemIndex,
    routeCount: compiled.routeCount,
    policy,
  };
}

module.exports = { createRouter, ASSUMPTIONS, mergeQuery, substitute };
