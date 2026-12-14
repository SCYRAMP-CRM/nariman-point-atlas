// ZOOM LOCK: drops/locked-zoom/LOCK.json holds the sha256 of every file that makes the zoom / camera behaviour. A build fails if a served file or a source differs.
// The lock can only be changed deliberately: node tools/zoom-lock.mjs --update "<who approved it, when>" <run>. (The locked copies themselves are not part of the public package.)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
export const lockDir = root => path.join(root, 'drops', 'locked-zoom');
export const loadLock = root => fs.existsSync(path.join(lockDir(root), 'LOCK.json')) ? JSON.parse(fs.readFileSync(path.join(lockDir(root), 'LOCK.json'), 'utf8')) : { files: {} };   // no lock file yet = nothing locked
const HOW = 'the zoom lock (drops/locked-zoom) holds it; it changes only by a deliberate --update';
export const COMMENT_CLEANUP = [];   // [file, from, to]: comment-only rewording of served locked files (none in the public sources)
export function expectedLocked(root, f, cleaned) {
  let t = fs.readFileSync(path.join(lockDir(root), f), 'utf8');
  if (cleaned) for (const [file, from, to] of COMMENT_CLEANUP) if (file === f) { if (t.split(from).length !== 2) throw new Error('comment cleanup anchor missing in ' + f + ': ' + from); t = t.replace(from, () => to); }
  return Buffer.from(t, 'utf8');
}
export function checkServed(root, static3j, { cleaned = false } = {}) {
  const lock = loadLock(root), problems = [];
  for (const [f, want] of Object.entries(lock.files)) {
    const p = path.join(static3j, f);
    if (!fs.existsSync(p)) { problems.push(`ZOOM LOCK: ${f} is missing from the build (${HOW})`); continue; }
    if (sha(fs.readFileSync(p)) !== (cleaned ? sha(expectedLocked(root, f, true)) : want)) problems.push(`ZOOM LOCK: ${f} differs from the locked file${cleaned ? ' (after the comment-only cleanup)' : ''} (${HOW})`);
  }
  return problems;
}
export function checkSources(root) {
  const lock = loadLock(root), problems = [];
  for (const [f, want] of Object.entries(lock.files)) for (const d of ['drops/cad', 'drops/grid', 'features']) {
    const p = path.join(root, d, f); if (fs.existsSync(p) && sha(fs.readFileSync(p)) !== want) problems.push(`ZOOM LOCK: ${d}/${f} differs from the locked file (${HOW})`);
  }
  return problems;
}
export function updateLock(root, static3j, word) {
  if (!word || word.length < 12) throw new Error('A new lock needs a note on who approved it and when, for example: --update "owner, date: new zoom accepted"');
  const lock = loadLock(root), old = { ...lock.files };
  for (const f of Object.keys(lock.files)) { const b = fs.readFileSync(path.join(static3j, f)); lock.files[f] = sha(b); const dst = path.join(lockDir(root), f); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.writeFileSync(dst, b); }
  lock.history = [...(lock.history || []), { at: new Date().toISOString(), word, changed: Object.keys(lock.files).filter(f => old[f] !== lock.files[f]) }];
  fs.writeFileSync(path.join(lockDir(root), 'LOCK.json'), JSON.stringify(lock, null, 1) + '\n');
}
