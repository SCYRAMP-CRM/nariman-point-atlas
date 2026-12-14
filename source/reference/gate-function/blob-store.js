'use strict';
/*
 * Atlas gate - private Vercel Blob feature-flag store (CommonJS).
 *
 *   const { createBlobStore } = require('./blob-store.js');
 *   const store = createBlobStore({ token });          // token: explicit, never read from process.env here
 *   await store.read('3j');                            // -> { dp, area, fsi }   (booleans, authoritative)
 *   await store.patch('3j', 'dp', true);               // -> { dp, area, fsi }   (current flags after durable write)
 *   await store.readFlag('3j', 'dp');                  // -> boolean (ONE authoritative get; for the per-section gate)
 *
 * Design (see ../../BLOB.md):
 *  - One tiny private blob per option per key at a STABLE pathname
 *      <prefix>/<option>/<key>.json     e.g. atlas-gate/features/3j/dp.json
 *    A patch writes ONLY its own key's blob, so concurrent patches of different keys can never lose
 *    each other's update (no read-modify-write of a shared object).
 *  - Every read is authoritative: get(..., { access: 'private', useCache: false }) (adds ?cache=0, bypasses
 *    the CDN cache). Nothing is memoised in-process - no stale grants.
 *  - ONLY an unequivocally missing blob (SDK get() === null, i.e. HTTP 404, or BlobNotFoundError) means
 *    "new / off". Every other outcome - network error, timeout, 401/403/5xx, rate limit, suspended store,
 *    unexpected status, malformed or mismatching content - THROWS BlobStoreError. Never "off by accident".
 *  - The official @vercel/blob SDK is bundled in ./node_modules (see vendor-manifest.json). No install step.
 */
const fs = require('node:fs');
const path = require('node:path');

/** Option -> exact key allowlist. Only 3j exists in this release. */
const OPTIONS = Object.freeze({ '3j': Object.freeze(['dp', 'area', 'fsi', 'builtup']) });

/** get(..., { useCache: false }) is required; Atlas requires SDK >= 2.6.1 < 3 (bundled: see vendor-manifest.json). */
const MIN_SDK_VERSION = '2.6.1';
const DEFAULT_PREFIX = 'atlas-gate/features';
const DEFAULT_TIMEOUT_MS = 8000;
const CACHE_CONTROL_MAX_AGE_S = 60; // Vercel Blob minimum; reads bypass the cache anyway.
const MAX_BLOB_BYTES = 4096; // flag blobs are ~100 bytes; anything bigger is not ours
const SCHEMA_VERSION = 1;
const BUNDLED_SDK_DIR = path.join(__dirname, 'node_modules', '@vercel', 'blob');

const TOKEN_RE_REAL = /^vercel_blob_rw_[A-Za-z0-9]+_[\x21-\x7e]+$/; // enforced for the bundled (real) SDK
const TOKEN_RE_ANY = /^[\x21-\x7e]+$/; // printable ASCII, no whitespace (injected/mock SDK)
const PREFIX_RE = /^[a-z0-9][a-z0-9_-]*(\/[a-z0-9][a-z0-9_-]*)*$/;
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

class BlobStoreError extends Error {
  /**
   * code: INVALID_CONFIG | INVALID_OPTION | INVALID_KEY | INVALID_VALUE | UNSUPPORTED_SDK | STORE_FAULT | CORRUPT
   * INVALID_* = caller bug (map to 400); STORE_FAULT / CORRUPT = store problem (map to 5xx, never to success).
   */
  constructor(code, message, extra) {
    super(message);
    this.name = 'BlobStoreError';
    this.code = code;
    if (extra) Object.assign(this, extra);
  }
}

function cmpSemver(a, b) {
  const pa = String(a).split(/[-+]/)[0].split('.').map(Number);
  const pb = String(b).split(/[-+]/)[0].split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Load the SDK bundled next to this file (never a hoisted/global copy) and check its version. */
function loadBundledSdk() {
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(path.join(BUNDLED_SDK_DIR, 'package.json'), 'utf8'));
  } catch (e) {
    throw new BlobStoreError('UNSUPPORTED_SDK', 'bundled @vercel/blob SDK is missing from node_modules (re-vendor it)');
  }
  const v = pkg && pkg.name === '@vercel/blob' ? String(pkg.version) : '';
  if (!/^\d+\.\d+\.\d+/.test(v) || cmpSemver(v, MIN_SDK_VERSION) < 0 || cmpSemver(v, '3.0.0') >= 0) {
    throw new BlobStoreError(
      'UNSUPPORTED_SDK',
      `bundled @vercel/blob ${v || '(unknown)'} is outside the supported range >=${MIN_SDK_VERSION} <3.0.0`
    );
  }
  const sdk = require(BUNDLED_SDK_DIR);
  assertSdkShape(sdk);
  return { sdk, version: v };
}

function assertSdkShape(sdk) {
  if (!sdk || typeof sdk.get !== 'function' || typeof sdk.put !== 'function') {
    throw new BlobStoreError('INVALID_CONFIG', 'sdk must provide get() and put() functions');
  }
}

function isNotFound(sdk, err) {
  if (!err || typeof err !== 'object') return false;
  if (typeof sdk.BlobNotFoundError === 'function' && err instanceof sdk.BlobNotFoundError) return true;
  return err.constructor && err.constructor.name === 'BlobNotFoundError';
}

function createBlobStore(config) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new BlobStoreError('INVALID_CONFIG', 'createBlobStore({ token, ... }) requires a config object');
  }
  const allowed = new Set(['token', 'sdk', 'prefix', 'timeoutMs']);
  for (const k of Object.keys(config)) {
    if (!allowed.has(k)) throw new BlobStoreError('INVALID_CONFIG', `unknown config property: ${k}`);
  }

  const injected = config.sdk !== undefined;
  const token = config.token;
  const tokenRe = injected ? TOKEN_RE_ANY : TOKEN_RE_REAL;
  if (typeof token !== 'string' || token.length < 8 || token.length > 512 || !tokenRe.test(token)) {
    throw new BlobStoreError(
      'INVALID_CONFIG',
      injected
        ? 'token must be a non-empty printable string without whitespace'
        : 'token must be an explicit read-write Blob token (vercel_blob_rw_<storeId>_<secret>) without whitespace'
    );
  }

  const prefix = config.prefix === undefined ? DEFAULT_PREFIX : config.prefix;
  if (typeof prefix !== 'string' || prefix.length > 200 || !PREFIX_RE.test(prefix)) {
    throw new BlobStoreError('INVALID_CONFIG', 'prefix must be lowercase path segments like "atlas-gate/features"');
  }
  const timeoutMs = config.timeoutMs === undefined ? DEFAULT_TIMEOUT_MS : config.timeoutMs;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 60000) {
    throw new BlobStoreError('INVALID_CONFIG', 'timeoutMs must be an integer between 50 and 60000');
  }

  let sdk;
  let sdkVersion;
  if (injected) {
    assertSdkShape(config.sdk);
    sdk = config.sdk;
    sdkVersion = typeof sdk.version === 'string' ? sdk.version : 'injected';
  } else {
    const loaded = loadBundledSdk();
    sdk = loaded.sdk;
    sdkVersion = loaded.version;
  }

  const redact = (s) => String(s).split(token).join('[redacted-token]');

  function checkOption(option) {
    if (typeof option !== 'string' || !hasOwn(OPTIONS, option)) {
      throw new BlobStoreError('INVALID_OPTION', 'unknown option id');
    }
    return OPTIONS[option];
  }
  function checkKey(option, key) {
    const keys = checkOption(option);
    if (typeof key !== 'string' || !keys.includes(key)) {
      throw new BlobStoreError('INVALID_KEY', 'unknown key for option');
    }
  }
  const pathname = (option, key) => `${prefix}/${option}/${key}.json`;

  /** Run one SDK call under a hard deadline (AbortSignal + race). Never leaves an unhandled rejection. */
  async function guarded(op, fn) {
    const ac = new AbortController();
    let timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        ac.abort();
        reject(new BlobStoreError('STORE_FAULT', `blob store ${op} timed out after ${timeoutMs} ms`, { op, reason: 'timeout' }));
      }, timeoutMs);
    });
    const work = Promise.resolve().then(() => fn(ac.signal));
    work.catch(() => {});
    try {
      return await Promise.race([work, deadline]);
    } catch (err) {
      if (err instanceof BlobStoreError) throw err;
      const name = err && err.constructor && err.constructor.name ? err.constructor.name : 'Error';
      throw new BlobStoreError('STORE_FAULT', `blob store ${op} failed (${name}): ${redact(err && err.message)}`, {
        op,
        reason: 'sdk',
        sdkError: name,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async function readCapped(stream, op) {
    const chunks = [];
    let total = 0;
    const add = (c) => {
      const b = typeof c === 'string' ? Buffer.from(c, 'utf8') : Buffer.from(c.buffer, c.byteOffset, c.byteLength);
      total += b.length;
      if (total > MAX_BLOB_BYTES) throw new BlobStoreError('CORRUPT', `blob ${op} is larger than ${MAX_BLOB_BYTES} bytes`, { op });
      chunks.push(b);
    };
    if (stream && typeof stream[Symbol.asyncIterator] === 'function') {
      for await (const c of stream) add(c);
    } else if (stream && typeof stream.getReader === 'function') {
      const reader = stream.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          add(value);
        }
      } finally {
        try { await reader.cancel(); } catch (e) { /* already closed */ }
      }
    } else {
      throw new BlobStoreError('CORRUPT', `blob ${op} has no readable body`, { op });
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    } catch (e) {
      throw new BlobStoreError('CORRUPT', `blob ${op} is not valid UTF-8`, { op });
    }
  }

  function parseFlag(text, option, key, op) {
    let v;
    try {
      v = JSON.parse(text);
    } catch (e) {
      throw new BlobStoreError('CORRUPT', `blob ${op} is not valid JSON`, { op });
    }
    const okKeys = new Set(['v', 'option', 'key', 'enabled', 'updatedAt']);
    if (
      v === null || typeof v !== 'object' || Array.isArray(v) ||
      Object.keys(v).some((k) => !okKeys.has(k)) ||
      v.v !== SCHEMA_VERSION || v.option !== option || v.key !== key ||
      typeof v.enabled !== 'boolean' ||
      (hasOwn(v, 'updatedAt') && typeof v.updatedAt !== 'string')
    ) {
      throw new BlobStoreError('CORRUPT', `blob ${op} does not match the expected flag schema`, { op });
    }
    return v.enabled;
  }

  /** One authoritative read of one flag. missing => false; anything else wrong => throw. */
  function readOne(option, key) {
    const op = `get ${pathname(option, key)}`;
    return guarded(op, async (signal) => {
      let res;
      try {
        res = await sdk.get(pathname(option, key), { access: 'private', token, useCache: false, abortSignal: signal });
      } catch (err) {
        if (isNotFound(sdk, err)) return false;
        throw err;
      }
      if (res === null) return false; // SDK: HTTP 404 - the one and only "missing" signal
      if (!res || typeof res !== 'object' || res.statusCode !== 200) {
        throw new BlobStoreError('STORE_FAULT', `blob ${op} returned an unexpected status`, { op, reason: 'status' });
      }
      return parseFlag(await readCapped(res.stream, op), option, key, op);
    });
  }

  async function read(option) {
    const keys = checkOption(option);
    const values = await Promise.all(keys.map((k) => readOne(option, k)));
    const flags = {};
    keys.forEach((k, i) => { flags[k] = values[i]; });
    return flags;
  }

  /** Authoritative read of a single flag: one Blob operation instead of three. Same semantics as read(). */
  async function readFlag(option, key) {
    checkKey(option, key);
    return readOne(option, key);
  }

  async function patch(option, key, value) {
    checkKey(option, key);
    if (typeof value !== 'boolean') throw new BlobStoreError('INVALID_VALUE', 'value must be a literal boolean');
    const target = pathname(option, key);
    const body = JSON.stringify({ v: SCHEMA_VERSION, option, key, enabled: value, updatedAt: new Date().toISOString() });
    const op = `put ${target}`;
    const result = await guarded(op, (signal) =>
      sdk.put(target, body, {
        access: 'private',
        token,
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge: CACHE_CONTROL_MAX_AGE_S,
        abortSignal: signal,
      })
    );
    if (!result || typeof result !== 'object' || result.pathname !== target) {
      throw new BlobStoreError('STORE_FAULT', `blob ${op} did not confirm the write`, { op, reason: 'unconfirmed' });
    }
    try {
      return await read(option);
    } catch (err) {
      // The write was accepted but the confirming authoritative read failed: never report success.
      if (err instanceof BlobStoreError) err.writeAccepted = true;
      throw err;
    }
  }

  return Object.freeze({ read, readFlag, patch, pathname: (option, key) => (checkKey(option, key), pathname(option, key)), sdkVersion });
}

module.exports = { createBlobStore, BlobStoreError, loadBundledSdk, OPTIONS, MIN_SDK_VERSION, DEFAULT_PREFIX, MAX_BLOB_BYTES };
