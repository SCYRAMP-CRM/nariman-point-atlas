
(function () {
  'use strict';
  const NAMES = {floor:'Floor', room:'Room', department:'Department', amenity:'Amenity', requirement:'Requirement'};
  const norm = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/floor\s+(?=-?\d)/g,'lvl ').replace(/level\s+(?=-?\d)/g,'lvl ').replace(/[^\p{L}\p{N}-]+/gu,' ').trim();
  const validLevel = n => Number.isInteger(n) && n >= -3 && n <= 59;
  const num = new Intl.NumberFormat('en-IN',{maximumFractionDigits:1});
  function el(tag, value, cls) {
    const node = document.createElement(tag);
    if (value != null) node.textContent = value;
    if (cls) node.className = cls;
    return node;
  }
  function mount(host, manifest, handlers = {}) {
    if (!host || !manifest || !Array.isArray(manifest.floors) || !Array.isArray(manifest.entries)) return;
    const floors = manifest.floors.filter(f => validLevel(f.level));
    const floorBy = new Map(floors.map(f => [f.level,f]));
    const entries = manifest.entries.filter(e => Object.hasOwn(NAMES,e.kind) && e.kind !== 'floor' && (e.level === null || floorBy.has(e.level)));
    const view = host.querySelector('input[type=search]'), out = host.querySelector('ol');
    const status = host.querySelector('[role=status]'), more = host.querySelector('.req-more');
    const tabs = Array.from(host.querySelectorAll('[data-filter]'));
    if (!view || !out || !status || !more) return;
    let tab = host.dataset.initial || 'all', limit = 10, selected = null;
    const indexed = [
      ...floors.map(f => ({kind:'floor',level:f.level,label:f.label,aliases:f.aliases})),
      ...entries
    ].map(e => {
      const f = floorBy.get(e.level) || {};
      const primary = norm(e.label), req = norm(e.id), dept = norm(e.department);
      const hint = e.kind === 'floor' && [7,8].includes(e.level) ? 'podium p2 extension cantilever' : '';
      return {...e, primary, req, dept, searchable:norm([e.label,e.id,e.department,e.kind,e.level===null?'building wide':'lvl '+e.level,...(e.aliases||[]),f.label,hint,f.pdf?'pdf':'',e.areaSqFt==null?'':'area '+e.areaSqFt,f.plateSqm==null?'':'floor plate '+f.plateSqm].filter(Boolean).join(' '))};
    });
    const planUrl = handlers.planUrl || ((row, f) => f.plan);
    function link(href, title, describe) {
      const a = el('a',title);
      a.href = href; if (describe) a.setAttribute('aria-label',describe);
      return a;
    }
    function matches() {
      const q = norm(view.value);
      const tokens = q.split(' ').filter(Boolean);
      const levelMatch = q.match(/(?:^| )lvl (-?\d+)(?= |$)/) || q.match(/^(-?\d{1,2})$/);
      return indexed.filter(e => (
        (tab === 'all' || tab === 'floors' && e.kind === 'floor' || tab === 'requirements' && e.kind !== 'floor') &&
        (!levelMatch || e.level === Number(levelMatch[1])) &&
        tokens.every(t => e.searchable.includes(t))
      )).map((e,i) => {
        const exactLevel = /^(?:lvl )?-?\d+$/.test(q) && e.kind === 'floor';
        const score = !q ? 0 : Number(exactLevel)*130+Number(e.req===q)*120+Number(e.primary===q)*100+Number(e.primary.startsWith(q))*40+Number(e.req.startsWith(q))*25+Number(e.primary.includes(q))*15+Number(e.dept===q)*8;
        return {e,i,score};
      }).sort((a,b)=>b.score-a.score||(q?a.i-b.i:((a.e.kind==='floor')-(b.e.kind==='floor')||a.i-b.i))).map(x=>x.e);
    }
    function render(reset) {
      if (reset) limit = 10;
      const rows = matches();
      const frag = document.createDocumentFragment();
      rows.slice(0,limit).forEach(row => {
        const f = floorBy.get(row.level) || {}, li = el('li');
        const body = el('div'), tag = el('small',(row.level===null?'Building-wide':'LVL '+row.level)+' · '+NAMES[row.kind],'tag');
        body.append(tag,el('strong',row.label));
        const meta = [];
        if (row.department && row.department !== row.label) meta.push(row.department);
        if (row.id) meta.push(row.id);
        if (row.kind === 'floor' && f.plateSqm != null) meta.push(num.format(f.plateSqm)+' sq m '+(row.level===-3?'podium-side plate':'floor plate'));
        if (row.areaSqFt != null) meta.push(num.format(row.areaSqFt)+' sq ft drawn area');
        if (meta.length) body.append(el('small',meta.join(' · ')));
        const actions = el('div',null,'row-actions');
        const href = f.plan ? planUrl(row,f) : null;
        const actionLabel = row.highlight ? 'Locate on plan' : 'Open plan';
        const plan = href ? link(href,actionLabel,actionLabel+' for '+row.label+', LVL '+row.level) : null;
        const key = row.id + ':' + row.level + ':' + row.label;
        if (selected === key) li.classList.add('is-active');
        plan?.addEventListener('click',e => {
          selected = key; out.querySelector('.is-active')?.classList.remove('is-active'); li.classList.add('is-active');
          if (handlers.open && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
            e.preventDefault(); handlers.open(row,f);
          }
        });
        actions.append(plan || el('small','No floor verified'));
        if (f.pdf) actions.append(link(f.pdf,'PDF','PDF for LVL '+row.level));
        li.append(body,actions); frag.append(li);
      });
      out.replaceChildren(frag);
      status.textContent = !rows.length ? 'No matches. Try a different term or select All.'
        : rows.length+' '+(rows.length===1?'result':'results')+(rows.length>limit?' · Showing '+limit:'');
      more.hidden = rows.length<=limit;
    }
    view.addEventListener('input',()=>render(true));
    view.addEventListener('keydown',e=>{
      if (e.key==='Enter') { e.preventDefault(); out.querySelector('a')?.focus(); }
      if (e.key==='Escape' && view.value) { view.value=''; render(true); }
    });
    tabs.forEach(btn=>{
      btn.setAttribute('aria-pressed',String(btn.dataset.filter===tab));
      btn.addEventListener('click',()=>{
        tab = btn.dataset.filter; tabs.forEach(b=>b.setAttribute('aria-pressed',String(b===btn))); render(true);
      });
    });
    more.addEventListener('click',()=>{const prev=limit; limit+=20; render(false); out.children[prev]?.querySelector('a')?.focus();});
    render(true);
    return {setFloor(n) { if (!validLevel(n)) return; view.value='LVL '+n; tab='all';tabs.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===tab))); render(true); }};
  }
  globalThis.Vivek3JRequirements = Object.freeze({mount});
})();

(function () {
  const host=document.querySelector('#global-search[data-index]');
  if(!host) return;
  fetch(host.dataset.index,{credentials:'same-origin'}).then(r=>{
    if(!r.ok) throw Error('Index unavailable');
    return r.json();
  }).then(m=>{
    if(m.option!=='3J'||m.floors?.length!==63||!Array.isArray(m.entries)) throw Error('Wrong index');
    globalThis.Vivek3JRequirements.mount(host,m,{
      planUrl(row,floor) {
        if(!row.selectionId) return floor.plan;
        const u=new URL(floor.plan,location.origin);
        if(u.origin!==location.origin) return floor.plan;
        const hash=new URLSearchParams(u.hash.slice(1));
        hash.set(m.highlightParam,row.selectionId);
        u.hash=hash.toString();
        return u.pathname+u.search+u.hash;
      }
    });
  }).catch(()=> {
    const status=host.querySelector('[role=status]');
    if(status) status.textContent='Search is temporarily unavailable. The floor plan links below still work.';
    for(const control of host.querySelectorAll('input, button')) control.disabled=true;
  });
})();
