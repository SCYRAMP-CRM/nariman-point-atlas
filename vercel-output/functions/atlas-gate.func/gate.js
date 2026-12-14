'use strict';

/*
 * Atlas 3J gate: server-side access gate for the private "3j" feature stocks and the
 * operator feature flags. Stock Node only (>= 22), CommonJS, no dependencies.
 *
 * Contract: ../../CONTRACT.md   Route/doc handoff: ../../ROUTES-HANDOFF.md
 *
 *   GET   /api/atlas/features?option=3j              public  -> {"dp":bool,"area":bool,"fsi":bool,"builtup":bool}
 *   GET   /api/atlas/section?option=3j&key=dp        public ONLY while the flag is on -> the private stock JSON
 *   GET   /api/atlas/admin/features?option=3j        Bearer  -> flags from authoritative storage
 *   PATCH /api/atlas/admin/features?option=3j        Bearer + {"dp":true} (exactly one key, literal boolean)
 *   GET|HEAD /3j-admin[/]                            307 -> /3j/admin (never copies the query)
 *
 * Two entry points:
 *   createHandler({ store, adminToken, dataRoot })   local adaptors; no environment access of any kind
 *   createProductionHandler({ env, dataRoot })       Vercel; reads the EXPLICIT env object per request,
 *                                                    never the ambient process environment, never a fallback store
 *
 * Every response (including every error) is no-store, with no CORS and no cookies.
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const OPTION = '3j';
const FLAG_KEYS = Object.freeze(['dp', 'area', 'fsi', 'builtup']);
const FUNCTION_PATH = '/atlas-gate'; // where Vercel serves atlas-gate.func
const MARKER_KEY = '__route'; // set ONLY by the fixed rewrites in route-merge.json
const ADMIN_CANONICAL_PATH = '/3j/admin';
const ALIAS_REDIRECT_STATUS = 307;

const LIMITS = Object.freeze({
  urlChars: 1024, // whole request target
  bodyBytes: 512, // PATCH body; the legal body is ~12 bytes
  stockBytes: 4 * 1024 * 1024, // stays under the 4.5 MB Vercel function response cap
  authHeaderChars: 600,
  storeTimeoutMs: 8000,
  bodyTimeoutMs: 5000,
  minTokenChars: 16,
  maxTokenChars: 256,
});

const BASE_HEADERS = Object.freeze({
  'Cache-Control': 'no-store, max-age=0',
  'CDN-Cache-Control': 'no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  'Surrogate-Control': 'no-store',
  Pragma: 'no-cache',
  Expires: '0',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
});

const JSON_TYPE = 'application/json; charset=utf-8';

// id -> route. `query` lists the exact parameter names (all required); null = query ignored.
const ROUTES = Object.freeze({
  features: Object.freeze({
    id: 'features',
    paths: Object.freeze(['/api/atlas/features']),
    methods: Object.freeze(['GET']),
    access: 'public',
    query: Object.freeze(['option']),
  }),
  section: Object.freeze({
    id: 'section',
    paths: Object.freeze(['/api/atlas/section']),
    methods: Object.freeze(['GET']),
    access: 'public',
    query: Object.freeze(['option', 'key']),
  }),
  'admin-features': Object.freeze({
    id: 'admin-features',
    paths: Object.freeze(['/api/atlas/admin/features']),
    methods: Object.freeze(['GET', 'PATCH']),
    access: 'admin',
    query: Object.freeze(['option']),
  }),
  alias: Object.freeze({
    id: 'alias',
    paths: Object.freeze(['/3j-admin', '/3j-admin/']),
    methods: Object.freeze(['GET', 'HEAD']),
    access: 'redirect',
    query: null,
  }),
  notfound: Object.freeze({
    id: 'notfound',
    paths: Object.freeze([]),
    methods: Object.freeze([]),
    access: 'none',
    query: null,
  }),
});

const PATH_TO_ROUTE = new Map();
for (const route of Object.values(ROUTES)) {
  for (const p of route.paths) PATH_TO_ROUTE.set(p, route);
}
const MARKER_IDS = new Set(Object.keys(ROUTES));

// Only these characters may appear in an accepted query string: no percent-encoding,
// no '+', no '.', no '/', so nothing can be smuggled past the exact allowlists below.
const QUERY_CHARS = /^[A-Za-z0-9_=&-]*$/;
// Admin secret and Bearer value: visible ASCII, no spaces (same rule as dev.cjs: 16..256 printable chars).
const BEARER_RE = /^Bearer ([\x21-\x7e]+)$/i;
const ADMIN_TOKEN_RE = /^[\x21-\x7e]+$/;
const BLOB_TOKEN_RE = /^[\x21-\x7e]+$/;
// exactly one key out of the allowlist, a literal boolean, nothing else (also rejects duplicate keys)
const PATCH_BODY_RE =
  /^[ \t\r\n]*\{[ \t\r\n]*"(dp|area|fsi|builtup)"[ \t\r\n]*:[ \t\r\n]*(true|false)[ \t\r\n]*\}[ \t\r\n]*$/;
const JSON_CONTENT_TYPE_RE = /^application\/json(?:[ \t]*;[ \t]*charset=("?)utf-8\1)?$/i;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function errLabel(err) {
  // Never log err.message (it could echo a secret); a short code/name is enough to debug.
  const raw = err && (typeof err.code === 'string' ? err.code : err.name);
  return typeof raw === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(raw) ? raw : 'Error';
}

function isValidAdminToken(token) {
  return (
    typeof token === 'string' &&
    token.length >= LIMITS.minTokenChars &&
    token.length <= LIMITS.maxTokenChars &&
    ADMIN_TOKEN_RE.test(token)
  );
}

function isValidBlobToken(token) {
  return typeof token === 'string' && token.length <= 1024 && BLOB_TOKEN_RE.test(token);
}

function isStore(store) {
  return !!store && typeof store.read === 'function' && typeof store.patch === 'function';
}

// Exactly four own boolean flags (dp, area, fsi, builtup), nothing else. Returns a fresh, ordered object or null.
function normalizeFlags(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const keys = Object.keys(value);
  if (keys.length !== FLAG_KEYS.length) return null;
  for (const k of FLAG_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(value, k) || typeof value[k] !== 'boolean') return null;
  }
  return { dp: value.dp, area: value.area, fsi: value.fsi, builtup: value.builtup };
}

function withTimeout(fn, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    let pending;
    try {
      pending = Promise.resolve(fn());
    } catch (err) {
      clearTimeout(timer);
      reject(err);
      return;
    }
    pending.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

// All raw values of a header (Node folds duplicate Authorization headers into one, so look at rawHeaders).
function headerValues(req, lowerName) {
  if (Array.isArray(req.rawHeaders)) {
    const out = [];
    for (let i = 0; i + 1 < req.rawHeaders.length; i += 2) {
      if (String(req.rawHeaders[i]).toLowerCase() === lowerName) out.push(String(req.rawHeaders[i + 1]));
    }
    return out;
  }
  const v = req.headers && req.headers[lowerName];
  if (v === undefined) return [];
  return Array.isArray(v) ? v.map(String) : [String(v)];
}

// ---------------------------------------------------------------------------
// Responses
// ---------------------------------------------------------------------------

function stripStaleHeaders(res) {
  if (typeof res.getHeaderNames !== 'function' || typeof res.removeHeader !== 'function') return;
  for (const name of res.getHeaderNames()) {
    const n = String(name).toLowerCase();
    if (
      n.startsWith('access-control-') ||
      n.startsWith('content-') ||
      n === 'set-cookie' ||
      n === 'etag' ||
      n === 'last-modified' ||
      n === 'location' ||
      n === 'cache-control' ||
      n === 'expires'
    ) {
      res.removeHeader(name);
    }
  }
}

function send(res, status, body, extra, closeConnection) {
  if (res.headersSent) {
    try {
      res.end();
    } catch (_) {
      /* ignore */
    }
    return;
  }
  stripStaleHeaders(res);
  const buf = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
  // BASE_HEADERS win over anything the caller passes: no-store can never be overridden.
  const headers = Object.assign({}, extra || {}, BASE_HEADERS);
  headers['Content-Length'] = String(buf ? buf.length : 0);
  if (closeConnection) headers.Connection = 'close'; // an unread/oversize body must not keep the socket alive
  res.writeHead(status, headers);
  res.end(buf || undefined);
}

function sendJson(res, status, value, extra) {
  send(res, status, JSON.stringify(value), Object.assign({ 'Content-Type': JSON_TYPE }, extra));
}

function sendError(res, status, code, extra, closeConnection) {
  send(res, status, JSON.stringify({ error: code }), Object.assign({ 'Content-Type': JSON_TYPE }, extra), closeConnection);
}

// ---------------------------------------------------------------------------
// Request target -> route (works behind the Vercel rewrites AND for the original URI)
// ---------------------------------------------------------------------------

function extractMarker(rawQuery) {
  let count = 0;
  let value = '';
  if (rawQuery !== '') {
    for (const seg of rawQuery.split('&')) {
      if (seg === MARKER_KEY) {
        count += 1;
        value = '';
      } else if (seg.startsWith(MARKER_KEY + '=')) {
        count += 1;
        value = seg.slice(MARKER_KEY.length + 1);
      }
    }
  }
  return { count, value };
}

// -> { route, rawQuery } | { status, code }
function resolveTarget(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) return { status: 400, code: 'bad_request' };
  if (rawUrl.length > LIMITS.urlChars) return { status: 414, code: 'uri_too_long' };
  if (rawUrl[0] !== '/') return { status: 400, code: 'bad_request' }; // absolute-form / authority-form
  const q = rawUrl.indexOf('?');
  const pathname = q === -1 ? rawUrl : rawUrl.slice(0, q);
  const rawQuery = q === -1 ? '' : rawUrl.slice(q + 1);
  const marker = extractMarker(rawQuery);
  if (marker.count > 1) return { status: 400, code: 'bad_request' }; // duplicate marker

  let route = PATH_TO_ROUTE.get(pathname);
  if (route) {
    // Original URI seen. A marker, if present, must agree with the path.
    if (marker.count === 1 && marker.value !== route.id) return { status: 400, code: 'bad_request' };
  } else if (pathname === FUNCTION_PATH) {
    // Rewritten URI: dispatch strictly from the allowlisted marker; anything else is a 404.
    route = marker.count === 1 && MARKER_IDS.has(marker.value) ? ROUTES[marker.value] : ROUTES.notfound;
  } else {
    route = ROUTES.notfound;
  }
  return { route, rawQuery };
}

// Strict parse of the query for routes with parameters. Returns the params or null.
function validateQuery(route, rawQuery) {
  if (!QUERY_CHARS.test(rawQuery)) return null;
  const allowed = new Set(route.query);
  allowed.add(MARKER_KEY);
  const out = Object.create(null);
  if (rawQuery !== '') {
    for (const seg of rawQuery.split('&')) {
      const eq = seg.indexOf('=');
      if (eq <= 0 || eq !== seg.lastIndexOf('=') || eq === seg.length - 1) return null;
      const k = seg.slice(0, eq);
      const v = seg.slice(eq + 1);
      if (!allowed.has(k) || k in out) return null; // unexpected key or duplicate
      out[k] = v;
    }
  }
  delete out[MARKER_KEY];
  for (const k of route.query) if (!(k in out)) return null;
  if (out.option !== OPTION) return null;
  if (route.query.includes('key') && !FLAG_KEYS.includes(out.key)) return null;
  return out;
}

function hasRequestBody(req) {
  for (const v of headerValues(req, 'content-length')) if (v.trim() !== '0') return true;
  return headerValues(req, 'transfer-encoding').length > 0;
}

// ---------------------------------------------------------------------------
// Store access (read / patch return exactly three booleans, or the call counts as unavailable)
// ---------------------------------------------------------------------------

async function readFlags(ctx) {
  // Fail closed on BOTH halves of the configuration. With no valid admin secret nobody could ever turn a
  // flag off again, so a previously enabled stock must not keep being served (public features reads all-off,
  // public section reads 404), exactly like an unavailable store.
  if (!ctx.store || !ctx.adminDigest) return null;
  try {
    const flags = normalizeFlags(await withTimeout(() => ctx.store.read(OPTION), ctx.storeTimeoutMs));
    if (!flags) ctx.logger.error('[atlas-gate] store.read returned an invalid shape');
    return flags;
  } catch (err) {
    ctx.logger.error('[atlas-gate] store.read failed:', errLabel(err));
    return null;
  }
}

async function patchFlag(ctx, key, value) {
  try {
    const flags = normalizeFlags(await withTimeout(() => ctx.store.patch(OPTION, key, value), ctx.storeTimeoutMs));
    if (!flags) {
      ctx.logger.error('[atlas-gate] store.patch returned an invalid shape');
      return null;
    }
    if (flags[key] !== value) {
      // The store claims success but does not show the change: never report that as success.
      ctx.logger.error('[atlas-gate] store.patch result does not reflect the write');
      return null;
    }
    return flags;
  } catch (err) {
    ctx.logger.error('[atlas-gate] store.patch failed:', errLabel(err));
    return null;
  }
}

// Private stock: dataRoot/3j/<key>.json, a plain file (no symlinks), valid JSON object/array, size-capped.
async function readStock(ctx, key) {
  if (!ctx.dataRoot) return null;
  const dir = path.join(ctx.dataRoot, OPTION);
  const file = path.join(dir, key + '.json'); // key is from a 3-value allowlist
  try {
    const dirStat = await fs.promises.lstat(dir);
    if (!dirStat.isDirectory()) return null;
    const fileStat = await fs.promises.lstat(file);
    if (!fileStat.isFile() || fileStat.size === 0 || fileStat.size > LIMITS.stockBytes) return null;
    const buf = await fs.promises.readFile(file);
    if (buf.length === 0 || buf.length > LIMITS.stockBytes) return null;
    let text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const parsed = JSON.parse(text);
    if (parsed === null || typeof parsed !== 'object') return null;
    return buf; // the file's own bytes, unwrapped
  } catch (err) {
    if (!(err && err.code === 'ENOENT')) ctx.logger.error('[atlas-gate] stock unreadable:', errLabel(err));
    return null;
  }
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

function bearerMatches(req, adminDigest) {
  const values = headerValues(req, 'authorization');
  if (values.length !== 1) return false; // none, or duplicated
  const value = values[0];
  if (value.length > LIMITS.authHeaderChars) return false;
  const m = BEARER_RE.exec(value);
  if (!m) return false;
  const given = crypto.createHash('sha256').update(m[1], 'utf8').digest();
  return crypto.timingSafeEqual(given, adminDigest);
}

// ---------------------------------------------------------------------------
// PATCH body
// ---------------------------------------------------------------------------

function readBody(req, limit, timeoutMs) {
  return new Promise((resolve) => {
    const lengths = headerValues(req, 'content-length');
    if (lengths.length > 1) return resolve({ status: 400, code: 'bad_request' });
    if (lengths.length === 1) {
      if (!/^\d{1,9}$/.test(lengths[0])) return resolve({ status: 400, code: 'bad_request' });
      if (Number(lengths[0]) > limit) return resolve({ status: 413, code: 'payload_too_large', close: true });
    }
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('close', onClose);
      resolve(result);
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > limit) finish({ status: 413, code: 'payload_too_large', close: true });
      else chunks.push(chunk);
    };
    const onEnd = () => finish({ buf: Buffer.concat(chunks) });
    const onError = () => finish({ status: 400, code: 'bad_request', close: true });
    const onClose = () =>
      finish(req.complete ? { buf: Buffer.concat(chunks) } : { status: 400, code: 'bad_request', close: true });
    const timer = setTimeout(() => finish({ status: 408, code: 'request_timeout', close: true }), timeoutMs);
    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('close', onClose);
  });
}

function parsePatchBody(buf) {
  let text;
  try {
    // ignoreBOM: keep a leading BOM in the text so the strict pattern below rejects it
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buf);
  } catch (_) {
    return null;
  }
  const m = PATCH_BODY_RE.exec(text);
  return m ? { key: m[1], value: m[2] === 'true' } : null;
}

// ---------------------------------------------------------------------------
// The handler
// ---------------------------------------------------------------------------

async function handle(ctx, req, res) {
  const method = typeof req.method === 'string' ? req.method : '';
  const target = resolveTarget(req.url);
  if (!target.route) return sendError(res, target.status, target.code);
  const { route, rawQuery } = target;

  if (route.id === 'notfound') return sendError(res, 404, 'not_found');

  if (!route.methods.includes(method)) {
    return sendError(res, 405, 'method_not_allowed', { Allow: route.methods.join(', ') });
  }

  // /3j-admin -> /3j/admin. Needs no environment, never looks at (or copies) the query.
  if (route.id === 'alias') {
    return send(res, ALIAS_REDIRECT_STATUS, null, { Location: ADMIN_CANONICAL_PATH });
  }

  if (route.access === 'admin') {
    // Fail closed first: with no usable secret nothing is ever accepted, not even an empty/"undefined" Bearer.
    if (!ctx.adminDigest) return sendError(res, 503, 'admin_unavailable');
    if (!bearerMatches(req, ctx.adminDigest)) {
      return sendError(res, 401, 'unauthorized', { 'WWW-Authenticate': 'Bearer realm="atlas-3j-admin"' });
    }
  }

  const params = validateQuery(route, rawQuery);
  if (!params) return sendError(res, 400, 'bad_request');

  if (route.id === 'features') {
    if (hasRequestBody(req)) return sendError(res, 400, 'bad_request');
    const flags = (await readFlags(ctx)) || { dp: false, area: false, fsi: false, builtup: false }; // unavailable store = all off
    return sendJson(res, 200, flags);
  }

  if (route.id === 'section') {
    if (hasRequestBody(req)) return sendError(res, 400, 'bad_request');
    const flags = await readFlags(ctx);
    if (!flags || flags[params.key] !== true) return sendError(res, 404, 'not_found');
    const bytes = await readStock(ctx, params.key);
    if (!bytes) return sendError(res, 404, 'not_found');
    return send(res, 200, bytes, { 'Content-Type': JSON_TYPE });
  }

  // route.id === 'admin-features' (authenticated)
  if (!ctx.store) return sendError(res, 503, 'store_unavailable');

  if (method === 'GET') {
    if (hasRequestBody(req)) return sendError(res, 400, 'bad_request');
    const flags = await readFlags(ctx);
    if (!flags) return sendError(res, 503, 'store_unavailable');
    return sendJson(res, 200, flags);
  }

  // PATCH
  const types = headerValues(req, 'content-type');
  if (types.length !== 1 || !JSON_CONTENT_TYPE_RE.test(types[0].trim())) {
    return sendError(res, 415, 'unsupported_media_type');
  }
  const body = await readBody(req, LIMITS.bodyBytes, ctx.bodyTimeoutMs);
  if (!body.buf) return sendError(res, body.status, body.code, null, !!body.close);
  const change = parsePatchBody(body.buf);
  if (!change) return sendError(res, 400, 'bad_request');
  const updated = await patchFlag(ctx, change.key, change.value);
  if (!updated) return sendError(res, 503, 'store_unavailable');
  return sendJson(res, 200, updated);
}

/**
 * Local adaptors. No environment access.
 *   store      { read(option) -> 3 flags, patch(option, key, bool) -> 3 flags }
 *   adminToken Bearer secret: 16..256 visible ASCII characters, no spaces
 *   dataRoot   directory holding 3j/<key>.json
 * A missing/invalid store, token or dataRoot fails closed. An invalid or missing adminToken disables the
 * WHOLE gate (public flags read all-off, sections 404, admin 503), not just the admin routes.
 */
function createHandler(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const ctx = {
    store: isStore(opts.store) ? opts.store : null,
    adminDigest: isValidAdminToken(opts.adminToken)
      ? crypto.createHash('sha256').update(opts.adminToken, 'utf8').digest()
      : null,
    dataRoot: typeof opts.dataRoot === 'string' && opts.dataRoot.length > 0 ? opts.dataRoot : null,
    logger: opts.logger && typeof opts.logger.error === 'function' ? opts.logger : console,
    storeTimeoutMs:
      Number.isInteger(opts.storeTimeoutMs) && opts.storeTimeoutMs > 0 ? opts.storeTimeoutMs : LIMITS.storeTimeoutMs,
    bodyTimeoutMs:
      Number.isInteger(opts.bodyTimeoutMs) && opts.bodyTimeoutMs > 0 ? opts.bodyTimeoutMs : LIMITS.bodyTimeoutMs,
  };
  return function atlasGate(req, res) {
    return handle(ctx, req, res).catch((err) => {
      ctx.logger.error('[atlas-gate] unhandled:', errLabel(err));
      if (!res.headersSent) sendError(res, 500, 'internal_error');
      else {
        try {
          res.destroy();
        } catch (_) {
          /* ignore */
        }
      }
    });
  };
}

// ---------------------------------------------------------------------------
// Production wiring (Vercel). The environment is an EXPLICIT argument, read per request.
// The Blob store is injected (once per cold start) iff ALL of these hold:
//   ATLAS_FEATURE_STORE === 'blob', BLOB_READ_WRITE_TOKEN set, ATLAS_ADMIN_TOKEN_3J valid.
// Anything else -> no store, no admin secret, everything fails closed. There is no fallback.
// ---------------------------------------------------------------------------

function readProductionEnv(env) {
  if (!env || typeof env !== 'object') return null;
  if (env.ATLAS_FEATURE_STORE !== 'blob') return null;
  if (!isValidBlobToken(env.BLOB_READ_WRITE_TOKEN)) return null;
  if (!isValidAdminToken(env.ATLAS_ADMIN_TOKEN_3J)) return null;
  return { blobToken: env.BLOB_READ_WRITE_TOKEN, adminToken: env.ATLAS_ADMIN_TOKEN_3J };
}

function defaultLoadBlobStore() {
  return require('./blob-store.js'); // CJS, supplied by the Blob-store owner: exports createBlobStore({ token })
}

function createProductionHandler(options) {
  const opts = options && typeof options === 'object' ? options : {};
  const logger = opts.logger && typeof opts.logger.error === 'function' ? opts.logger : console;
  const loadBlobStore = typeof opts.loadBlobStore === 'function' ? opts.loadBlobStore : defaultLoadBlobStore;
  const shared = { logger, storeTimeoutMs: opts.storeTimeoutMs, bodyTimeoutMs: opts.bodyTimeoutMs };
  const failClosed = createHandler(Object.assign({ store: null, adminToken: null, dataRoot: null }, shared));
  const cache = { blob: null, admin: null, promise: null };

  async function build(cfg) {
    const mod = await loadBlobStore();
    if (!mod || typeof mod.createBlobStore !== 'function') throw new Error('no createBlobStore');
    const store = await mod.createBlobStore({ token: cfg.blobToken });
    if (!isStore(store)) throw new Error('invalid store');
    return createHandler(Object.assign({ store, adminToken: cfg.adminToken, dataRoot: opts.dataRoot }, shared));
  }

  async function pick() {
    const cfg = readProductionEnv(opts.env); // the explicit `env` option only; the ambient environment is never consulted
    if (!cfg) return failClosed;
    if (!(cache.promise && cache.blob === cfg.blobToken && cache.admin === cfg.adminToken)) {
      cache.blob = cfg.blobToken;
      cache.admin = cfg.adminToken;
      const attempt = build(cfg).catch((err) => {
        logger.error('[atlas-gate] store init failed:', errLabel(err));
        if (cache.promise === attempt) cache.promise = null; // retry on the next request
        return failClosed;
      });
      cache.promise = attempt;
    }
    return cache.promise;
  }

  return async function atlasGateProduction(req, res) {
    let handler = failClosed;
    try {
      handler = await pick();
    } catch (err) {
      logger.error('[atlas-gate] init error:', errLabel(err));
    }
    return handler(req, res);
  };
}

module.exports = {
  createHandler,
  createProductionHandler,
  readProductionEnv,
  normalizeFlags,
  isValidAdminToken,
  resolveTarget,
  ROUTES,
  FLAG_KEYS,
  OPTION,
  LIMITS,
  FUNCTION_PATH,
  MARKER_KEY,
  ADMIN_CANONICAL_PATH,
  ALIAS_REDIRECT_STATUS,
  BASE_HEADERS,
};
