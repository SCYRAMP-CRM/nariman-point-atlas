// Fresh overview only. Floor and result links go directly to the viewer instead.
(() => {
  const anchor = location.hash.toLowerCase();
  const doc=document.getElementById('open-3j-directory');
  const target=['#requirements','#floors'].includes(anchor) ? doc.href+anchor
    : document.getElementById('open-3j-model').href;
  location.replace(target);
})();
