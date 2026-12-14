// Scan of the FILES a page serves (code, styles, data, page), not of what is rendered: a name, a date or an internal reference number anywhere in a served file is a hit.
// The names to refuse are a private list: ATLAS_SCAN_NAMES, a regular expression body such as "name1|name2" (default: none). The only allowed name string is the credit line.
const MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const NAMES = process.env.ATLAS_SCAN_NAMES ? new RegExp(process.env.ATLAS_SCAN_NAMES, 'gi') : null;
export const RULES = [
  ...(NAMES ? [['name', NAMES]] : []),
  ['date', new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}\\b|\\b${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\b`, 'g')],
  ['iso date', /(?<![\d.-])20\d\d-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])(?![\d-])/g],
  ['slash date', /\b\d{1,2}\/\d{1,2}\/20\d\d\b/g],
  ['internal reference', new RegExp('\\brul' + 'ings?\\b', 'gi')],
];
export const ALLOWED_SNIPPETS = [];   // exact snippets of old blocklist code that may stay (a private list)
export const CREDIT = 'Made by Vivek Bhole';   // the ONLY allowed name string: this exact string, at most once, in a page HTML file (atlas-view.html, index.html)
const CREDIT_PAGE = /(?:^|\/)(?:atlas-view|index)\.html$/;
export function scanText(file, text) {
  let t = text; for (const s of ALLOWED_SNIPPETS) t = t.split(s).join(' ');
  const hits = [];
  if (CREDIT_PAGE.test(file) && t.includes(CREDIT)) { const n = t.split(CREDIT).length - 1; if (n > 1) hits.push({ file, rule: 'credit', text: CREDIT, context: 'the credit line appears ' + n + ' times (once is allowed)' }); t = t.split(CREDIT).join(' '); }
  for (const [rule, re] of RULES) {
    re.lastIndex = 0; let m;
    while ((m = re.exec(t))) { hits.push({ file, rule, text: m[0], context: t.slice(Math.max(0, m.index - 45), m.index + m[0].length + 45).replace(/\s+/g, ' ') }); if (m[0] === '') re.lastIndex++; }
  }
  return hits;
}
export const isScannable = f => /\.(?:js|mjs|css|html?|json|svg|txt|webmanifest)$/i.test(f);
