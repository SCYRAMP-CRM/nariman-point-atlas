// Minimal headless-browser driver over the DevTools protocol (stock Node WebSocket, no installs).
// Browser profile lives under atlas-3l-app\work\ and is deleted on close.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const CANDIDATES = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'];
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function launch({ width = 1366, height = 860, mobile = false, extraArgs = [] } = {}) {
  const exe = CANDIDATES.find(p => fs.existsSync(p));
  if (!exe) throw new Error('No Chrome or Edge found');
  const profile = path.join(ROOT, 'work', 'profile-' + Math.random().toString(36).slice(2, 8));
  fs.mkdirSync(profile, { recursive: true });
  const cp = spawn(exe, ['--headless=new', '--remote-debugging-port=0', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist', '--user-data-dir=' + profile, ...extraArgs, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let endpoint = '';
  cp.stderr.on('data', d => { endpoint ||= String(d).match(/ws:\/\/[^\s]+/)?.[0] || ''; });
  for (let i = 0; i < 200 && !endpoint; i++) await sleep(100);
  if (!endpoint) { cp.kill(); throw new Error('Browser did not start'); }
  const ws = new WebSocket(endpoint);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pending = new Map(); const listeners = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.id) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.no(new Error(JSON.stringify(m.error))) : p.ok(m.result); }
    else for (const l of listeners) l(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((ok, no) => { pending.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params, sessionId })); });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const cmd = (m, p) => send(m, p, sessionId);
  for (const n of ['Page', 'Runtime', 'Log', 'Network']) await cmd(n + '.enable');
  await cmd('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  const events = { console: [], exceptions: [], requests: [], failed: [], statuses: [] };
  const urlById = new Map();
  listeners.push(m => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) events.console.push({ type: m.params.type, text: (m.params.args || []).map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300) });
    if (m.method === 'Runtime.exceptionThrown') events.exceptions.push((m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text || '').slice(0, 400));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') events.console.push({ type: 'log-error', text: (m.params.entry.text + ' ' + (m.params.entry.url || '')).slice(0, 300) });
    if (m.method === 'Network.requestWillBeSent') { events.requests.push(m.params.request.url); urlById.set(m.params.requestId, m.params.request.url); }
    if (m.method === 'Network.loadingFailed') events.failed.push({ id: m.params.requestId, error: m.params.errorText, url: urlById.get(m.params.requestId) });
    if (m.method === 'Network.responseReceived') events.statuses.push({ url: m.params.response.url, status: m.params.response.status });
  });
  const ev = async (expression) => {
    const r = await cmd('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  };
  const until = async (expression, ms = 25000, label = expression) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await ev(expression).catch(() => false)) return true; await sleep(150); }
    throw new Error('timeout waiting for: ' + label.slice(0, 120));
  };
  return {
    events, ev, until, sleep, cmd,
    goto: async url => { await cmd('Page.navigate', { url }); },
    resize: async (w, h, m = false) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: m }),
    shot: async file => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); },
    close: async () => { try { ws.close(); } catch {} cp.kill(); await sleep(400); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {} },
  };
}
