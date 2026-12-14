export const VERSION = 1;

export const PALETTE = ['#e03131', '#1c7ed6', '#2f9e44', '#f08c00', '#7048e8', '#0ca678', '#c2255c', '#8c5a2b', '#1098ad', '#74b816'];
export const GOLD = '#FFC83D';
export const NEUTRAL = '#8C8375';
export const BOX_TOP = 0.9;
export const EDGE_ANGLE = 25;
export const STATE = {
  selected: { vol: 0.42, edge: 1, label: true },
  hover: { vol: 0.62, edge: 1, label: true },
  preview: { vol: 0.22, edge: 0.75, label: false },
  unselected: { vol: 0.16, edge: 0.5, label: false }
};
export const STATE_NAMES = Object.keys(STATE);

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
export function parseColor(c) {
  if (typeof c !== 'string' || !HEX.test(c.trim())) return null;
  let h = c.trim().toLowerCase(); if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
  return h;
}

export function colors(THREE, c) {
  const p = parseColor(c), base = new THREE.Color(p || GOLD), custom = !!p && base.getHex() !== new THREE.Color(GOLD).getHex();
  const lum = 0.299 * base.r + 0.587 * base.g + 0.114 * base.b;
  return {
    vol: base, edge: custom ? base.clone().lerp(new THREE.Color(0xffffff), 0.55) : new THREE.Color(0xFFE9A8),
    border: custom ? base.clone().multiplyScalar(0.5) : new THREE.Color(0x7C2019), text: lum > 0.45 ? '#2E2A24' : '#FFFFFF', hex: '#' + base.getHexString()
  };
}
export function materials(THREE, cc, state) {
  const st = STATE[state] || STATE.selected;
  const vmat = new THREE.MeshBasicMaterial({ color: cc.vol, transparent: true, opacity: st.vol, depthWrite: false });
  const emat = new THREE.LineBasicMaterial({ color: cc.edge, transparent: true, opacity: st.edge });
  return { vmat, emat, state: STATE[state] ? state : 'selected' };
}
export function setState(m, state) {
  const st = STATE[state]; if (!st || !m) return; m.vmat.opacity = st.vol; m.emat.opacity = st.edge; m.state = state;
}
export function colorFor(c, state) { return state === 'unselected' ? NEUTRAL : c; }

export function chipStyle(cc) { return { bg: cc.hex, border: '#' + cc.border.getHexString(), fg: cc.text }; }
export function chipSprite(THREE, text, cc, K) {
  K = K || 1; const t = text.length > 34 ? text.slice(0, 33) + '…' : text;
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d'), fs = 30 * K, font = '600 ' + fs + 'px Inter,"Segoe UI",Arial,sans-serif';
  ctx.font = font; const w = Math.ceil(ctx.measureText(t).width) + 28 * K, h = fs + 20 * K; cv.width = w; cv.height = h; ctx.font = font;
  ctx.fillStyle = cc.hex; ctx.strokeStyle = '#' + cc.border.getHexString(); ctx.lineWidth = 3 * K;
  const r = 12 * K, b = 1.5 * K; ctx.beginPath(); ctx.moveTo(r, b); ctx.arcTo(w - b, b, w - b, h - b, r); ctx.arcTo(w - b, h - b, b, h - b, r); ctx.arcTo(b, h - b, b, b, r); ctx.arcTo(b, b, w - b, b, r); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = cc.text; ctx.textBaseline = 'middle'; ctx.fillText(t, 14 * K, h / 2 + K);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.anisotropy = 1;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true, sizeAttenuation: false }));
  const sh = 0.036; sp.scale.set(sh * w / h, sh, 1); sp.center.set(0.5, 0); sp.renderOrder = 20; return sp;
}
export function tipText(lvl, label) { return 'LVL ' + lvl + (label ? ' · ' + label : ''); }

export function legendHtml(entries, note) {
  const e = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const chip = en => { const st = STATE[en.state] || STATE.selected, col = parseColor(en.color) || GOLD; return '<span class="hls-lg" style="display:inline-flex;align-items:center;gap:5px;margin:0 10px 4px 0"><i style="display:inline-block;width:13px;height:13px;border-radius:3px;background:' + col + ';opacity:' + Math.min(1, st.vol + .3) + ';border:1.5px solid ' + col + '"></i>' + e(en.label) + '</span>'; };
  return '<div class="hls-legend" style="font-size:11.5px;line-height:1.35">' + entries.map(chip).join('') + (note ? '<div style="color:#8C8375;margin-top:2px">' + e(note) + '</div>' : '') + '</div>';
}

export function newSelection() { return { order: [], col: {} }; }
export function nextColor(sel) { const used = new Set(Object.values(sel.col)); for (const c of PALETTE) if (!used.has(c)) return c; return PALETTE[sel.order.length % PALETTE.length]; }
export function selectClick(sel, key, ev, o) {
  o = o || {}; const add = !!o.multi || !!(ev && (ev.ctrlKey || ev.metaKey)), range = !!(ev && ev.shiftKey), keys = o.keys || [];
  const next = { order: sel.order.slice(), col: Object.assign({}, sel.col) };
  const del = k => { delete next.col[k]; next.order = next.order.filter(x => x !== k); };
  const addK = k => { if (!next.col[k]) { next.col[k] = nextColor(next); next.order.push(k); } };
  if (range && o.anchor != null && o.anchor !== key) {
    const a = keys.indexOf(o.anchor), b = keys.indexOf(key);
    if (a >= 0 && b >= 0) { if (!add) { next.order = []; next.col = {}; } for (let i = Math.min(a, b); i <= Math.max(a, b); i++) addK(keys[i]); return next; }
  }
  if (add) { if (next.col[key]) del(key); else addK(key); }
  else if (next.col[key] && next.order.length === 1) del(key);
  else { next.order = []; next.col = {}; addK(key); }
  return next;
}
