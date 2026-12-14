// The credit line: exactly "Made by Vivek Bhole", once on the 3J page and once on the second page.
// It is the small second line of the brand block at the top left of the page header, right under the heading "Nariman Point Atlas" (not in a corner of the window).
// It is positioned absolutely (features/assets/credit.css), so it takes no room in the header: the top bar, the stage and the camera are where they were.
// It is the ONLY allowed name string in a served file: tools/lib/served-scan.mjs allows exactly this string, once, in the page HTML files, and nowhere else.
export const CREDIT = 'Made by Vivek Bhole';
export const BYLINE_HTML = `<div class="j3-byline">${CREDIT}</div>`;
// the brand block of the header: <div><div class="eyebrow">…</div><h1 class="title">…</h1></div>  ->  the same block with a class and the byline as its last child
const BRAND = /<div>(<div class="eyebrow">[^<]*<\/div><h1 class="title">[^<]*<\/h1>)<\/div>/g;
export function addByline(html, where) {
  if (html.includes(CREDIT)) throw new Error(where + ': the credit is already in the page');
  const n = (html.match(BRAND) || []).length;
  if (n !== 1) throw new Error(where + ': the brand block of the header was found ' + n + 'x (expected 1)');
  return html.replace(BRAND, (m, inner) => `<div class="j3-brand">${inner}${BYLINE_HTML}</div>`);
}
