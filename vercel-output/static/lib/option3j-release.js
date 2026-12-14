// Public projection only. One release per static bundle; the page cannot pick a release from the URL.
const DIR = new URL('../', import.meta.url);
const STABLE_ID = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,159}$/;
const FILE = /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_.-]+$/;
export const validLevel = n => Number.isInteger(n) && n >= -3 && n <= 59;
export const validId = id => typeof id === 'string' && STABLE_ID.test(id);
export const safePath = (p, ext) => typeof p === 'string' && FILE.test(p) && !p.split('/').some(s => s === '.' || s === '..') && p.toLowerCase().endsWith('.' + ext);
export const assetUrl = p => new URL(p, DIR);
export const tidy = (s, n=180) => typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0,n) : '';
const INTERNAL = /\b(?:option\s*(?:3[ghik]|[124]\b)|shubham|aars?h|cad fixer|cad web|space planner|grid builder|floor checklist|ledger|burn.?down)\b|\.(?:json|svg|dwg|md)\b|https?:\/\/|[a-z]:\\/i;
export const publicText = (s, fallback='', n=180) => { s=tidy(s,n); return s && !INTERNAL.test(s) ? s : fallback; };
export const isSha = h => typeof h==='string' && /^[a-f0-9]{64}$/.test(h);
export async function fileSha(bytes) {
  if (!globalThis.crypto?.subtle) throw new Error('Cannot verify the release on this connection');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)), x=>x.toString(16).padStart(2,'0')).join('');
}
let releasePromise;
const indexCache = new WeakMap(), modelCache = new WeakMap();
async function get(p,sha) {
  const r = await fetch(assetUrl(p), {cache:'no-cache',credentials:'same-origin', mode:'same-origin',redirect:'error'});
  if (!r.ok) throw new Error('Asset unavailable');
  if (!sha) return r.json();
  const b=await r.arrayBuffer();
  if (await fileSha(b) !== sha) throw new Error('Asset does not match its release');
  return JSON.parse(new TextDecoder().decode(b));
}
export function readRelease() {
  return releasePromise ||= get('data/3j-release.json').then(r => {
    if (!r || r.schema!=='3j-release/1' || !validId(r.id) || !['preview','reviewed'].includes(r.mode)
        || r.label!=='Option 3J' || !safePath(r.model, 'json') || !safePath(r.index,'json') || !isSha(r.modelSha256) || !isSha(r.indexSha256)
        || !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.html)?$/.test(r.viewer)) throw new Error('Invalid release');
    return Object.freeze(r);
  }).catch(err=>{releasePromise=null;throw err;});
}
function cached(map,release,load) {
  if (!map.has(release)) map.set(release, load().catch(e=>{map.delete(release);throw e;}));
  return map.get(release);
}
const ring = r => Array.isArray(r) && r.length>=3 && r.length<=5000 && r.every(p=>Array.isArray(p) && p.length===2 && p.every(n=>Number.isFinite(n)&&Math.abs(n)<1e7));
export function readModel(release) {
  return cached(modelCache,release,async()=>{
    const m=await get(release.model,release.modelSha256);
    if (m?.schema!=='3j-model/1' || m.releaseId!==release.id || m.levels?.length!==63 || !m.levels.every((l,i)=>{
      const f=m.floors?.[l];return l===i-3 && f && safePath(f.file,'svg') && isSha(f.sha256)
        && validId(f.version) && Number.isFinite(f.areaSqm) && Number.isFinite(f.elevM) && Array.isArray(f.rings)
        && f.rings.every(ring) && (!f.podiumRing || ring(f.podiumRing)) && (l!==-3 || (!f.rings.length && ring(f.podiumRing)))
        && safePath(f.sidecar,'json') && isSha(f.sidecarSha256);
    })) throw new Error('Invalid floor model');
    return m;
  });
}
export function readIndex(release) {
  return cached(indexCache,release,async()=>{
    const j=await get(release.index,release.indexSha256);
    if (j?.schema!=='3j-search/1' || j.releaseId!==release.id || !Array.isArray(j.rows)) throw new Error('Invalid requirements for this release');
    return j;
  });
}
export async function readSidecar(release,floor,lvl) {
  const j=await get(floor.sidecar,floor.sidecarSha256);
  if (j?.schema!=='3j-outlines/1' || j.releaseId!==release.id || j.floor!==lvl || j.planSha256!==floor.sha256 || !Array.isArray(j.entries)) throw new Error('Unmatched outline index');
  return j.entries;
}
export const releaseNote = r => r.mode==='preview' ? 'Preview drawings · for reference' : 'Reviewed drawings';
