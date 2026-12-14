// Checks tools/lib/sha256-shim.js against Node's own SHA-256 on many inputs (lengths 0..300, large and random).
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';
const code = fs.readFileSync(new URL('./lib/sha256-shim.js', import.meta.url), 'utf8');
const ctx = { crypto: { getRandomValues() {} }, Promise, DataView, Uint8Array, Uint32Array, ArrayBuffer, Math, String, Error, Object };
vm.createContext(ctx); vm.runInContext(code, ctx);
const subtle = vm.runInContext('crypto.subtle', ctx);
let n = 0, bad = 0;
const check = async buf => {
  const want = crypto.createHash('sha256').update(buf).digest('hex');
  for (const view of [buf, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)]) {
    const got = Buffer.from(new Uint8Array(await subtle.digest('SHA-256', view))).toString('hex');
    n++; if (got !== want) { bad++; if (bad < 4) console.log('MISMATCH len', buf.length); }
  }
};
for (let i = 0; i <= 300; i++) await check(crypto.randomBytes(i));
for (const len of [1000, 65535, 65536, 1_000_000, 8_000_000]) await check(crypto.randomBytes(len));
await check(Buffer.from('abc'));
console.log(`${n} digests compared with Node's SHA-256, ${bad} different`);
const t = Date.now(); await check(crypto.randomBytes(8_000_000)); console.log('8 MB in ' + (Date.now() - t) + ' ms (both digests)');
process.exit(bad ? 1 : 0);
