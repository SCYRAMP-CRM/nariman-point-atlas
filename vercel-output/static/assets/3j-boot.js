
  const d=document.documentElement;d.classList.add('client','b3d-client');d.dataset.client='1';
  try { const s=Storage.prototype;s.getItem=()=>null;s.setItem=s.removeItem=s.clear=()=>{}; } catch {}
  const p=location.pathname.match(/\/3D\/floor\/(-?[0-9]{1,2})\/?$/i);
  const q=new URLSearchParams(location.search), h=new URLSearchParams(location.hash.slice(1));
  const l=q.get('level') ?? p?.[1];
  if(!h.has('f') && l!==undefined && l!==null && /^-?\d{1,2}$/.test(l) && +l>=-3 && +l<=59) {
    h.set('f',l); h.set('fo','isolate');h.set('x.plan','1');
    if(q.has('req'))h.set('x.req',q.get('req'));
  }
  if(!h.has('f')&&!h.has('x.req')){for(const [k,v] of Object.entries({fo:'none',lo:'-3',hi:'59',pod:'1','x.view':'3d'})) if(!h.has(k))h.set(k,v);}
  h.set('r','opt3jfinal');h.set('client','1');
  history.replaceState(history.state,'',location.pathname+location.search+'#'+h);
