// Display clone only. No new CAD text, no visibility changes, no edited paths.
const layers='#labels,#fix-added,#fix-labels,#room-labels,#o3g-labels';
const room=/\b(?:cabins?|meeting|conference|rooms?|cafe(?:teria)?|pantr(?:y|ies)|reception|waiting|quiet box|workstations?|printing pool|work ?area|collab(?:oration|orative)?|passages?|corridors?|seating|toilets?|gym|fitness|lounge|terrace|lobb(?:y|ies)|PS AREA|storage|store|work(?:ing)? bay|offices?|desk|archive)\b/i;
const note=/\b(?:before|remove[ds]?|hidden|internal|revision|provisional|tender|issued|verify|author|draft|not measured|keep clear|proposed|architect|existing|audit|delet|exclusion|copyright|exit|stairs?|core|north|elevation)\b|(?:[<>]|https?:\/\/|\d\s*[x×]\s*\d)/i;
const lim=(x,l,h)=>Math.min(Math.max(x,l),h);
const attr=(e,k)=>e.style?.getPropertyValue(k)||e.getAttribute(k)||'';
const badAnc=e=>{
  for(let n=e;n;n=n.parentElement)if(n.hasAttribute('hidden')||n.getAttribute('aria-hidden')==='true'||
    /^(?:none|hidden|collapse)$/i.test(attr(n,'display')||attr(n,'visibility'))||
    (attr(n,'opacity')!==''&&+attr(n,'opacity')<.65)||
    (attr(n,'fill-opacity')!==''&&parseFloat(attr(n,'fill-opacity'))<.65)||
    /^(?:defs|mask|clipPath|symbol|pattern)$/i.test(n.localName)||/(?:old|before|hidden|ghost|note|flag|reqtext)/i.test(n.id||''))return true;
  return false;
};
const paintVisible=e=>{
  for(let t=e;t;t=t.parentElement){
    const f=attr(t,'fill').trim();
    if(f&&f!=='inherit')return !/^(?:none|transparent|#[0-9a-f]{6}00|rgba\(.*[, /]0\s*\))$/i.test(f);
  }
  return true; // normal SVG default fill is black
};
const box=(x,y,w,h,rot,mid)=>{
  const a=(rot||0)*Math.PI/180,c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
  if(!mid)y-=h*.25;
  return [x-(w*c+h*s)/2,y-(w*s+h*c)/2,x+(w*c+h*s)/2,y+(w*s+h*c)/2];
};
const overlaps=(a,b)=>a[0]<b[2]&&a[2]>b[0]&&a[1]<b[3]&&a[3]>b[1];

/** On a verified SVG document that will be rasterized or used as inert image. */
export function improvePlanLabels(doc,crop,{texels=1800}={}){
  const root=doc?.documentElement;
  if(root?.localName!=='svg'||root.namespaceURI!=='http://www.w3.org/2000/svg'||doc.querySelector('parsererror')||
    !crop||![crop.x,crop.y,crop.w,crop.h].every(Number.isFinite)||crop.w<=0||crop.h<=0)return {styled:0,enlarged:0};
  const ctx=document.createElement('canvas').getContext('2d');
  if(!ctx)return {styled:0,enlarged:0};
  const inCrop=(x,y)=>x>crop.x&&x<crop.x+crop.w&&y>crop.y&&y<crop.y+crop.h;
  const selected=[],reserve=[];
  for(const t of root.querySelectorAll('text')){
    if(badAnc(t))continue;
    const tr=t.getAttribute('transform'), size=parseFloat(attr(t,'font-size'));
    const x=Number(t.getAttribute('x')),y=Number(t.getAttribute('y'));
    if(!Number.isFinite(size)||size<=0||!t.hasAttribute('x')||!t.hasAttribute('y')||!inCrop(x,y))continue;
    if(t.parentElement?.closest('[transform]'))continue;
    let ang=0;
    if(tr){const r=/^rotate\((-?\d+(?:\.\d+)?) +(-?[\d.]+) +(-?[\d.]+)\)$/.exec(tr);
      if(!r||+r[2]!==x||+r[3]!==y)continue;ang=+r[1];}
    const ownFill=attr(t,'fill'),ownStroke=attr(t,'stroke');
    if(ownFill==='none'||(ownFill==='transparent'&&(!ownStroke||ownStroke==='none')))continue;
    const lead=[...t.children].find(x=>x.localName==='tspan')||t;
    if(badAnc(lead)||!paintVisible(lead))continue;
    const tx=lead.textContent.trim();
    if(!tx||tx.length>120)continue;
    const anchor=attr(lead,'text-anchor')||attr(t,'text-anchor')||'start', mid=attr(t,'dominant-baseline')==='central';
    const measure=n=>{
      ctx.font='650 '+n+'px Arial';
      return ctx.measureText(tx).width;
    };
    const extent=n=>{
      const w=measure(n)*1.02;
      return box(x+(anchor==='middle'?0:(anchor==='end'?-w/2:w/2)),y,w,n*1.08,ang,mid);
    };
    const r={t,lead,size,extent,initial:extent(size),tx};
    reserve.push(r);
    if(t.closest(layers)&&tx.length>=3&&tx.length<=67&&size<=700&&room.test(tx)&&!note.test(tx))selected.push(r);
    if(reserve.length>=2500)break;
  }
  let styled=0,enlarged=0;
  const desiredUnit=Math.max(crop.w,crop.h)/lim(texels,480,2800)*8;
  // Dense plates preserve the source sizing where a larger primary name would
  // collide with a nearby name or dimension. Contrast still improves there.
  for(const r of selected.slice(0,360)){
    const {lead,size}=r;
    const want=lim(desiredUnit,size*1.08,Math.min(525,size*2.34));
    let value=size;
    for(const step of [want,Math.min(want,size*1.68),Math.min(want,size*1.36),Math.min(want,size*1.14)]){
      if(step<=size)continue;
      const proposed=r.extent(step);
      if(proposed[0]>=crop.x&&proposed[1]>=crop.y&&proposed[2]<=crop.x+crop.w&&proposed[3]<=crop.y+crop.h&&
        !reserve.some(item=>item!==r&&overlaps(proposed,item.initial)&&!overlaps(r.initial,item.initial))){
        value=step;r.initial=proposed;enlarged++;break;
      }
    }
    const p=lead.style;
    if(!p)continue;
    p.setProperty('fill','#231b14');
    p.setProperty('stroke','#fffbef');
    p.setProperty('stroke-width',String(Math.round(value*.19)));
    p.setProperty('stroke-linejoin','round');
    p.setProperty('paint-order','stroke fill');
    p.setProperty('font-weight','650');
    if(value!==size)p.setProperty('font-size',Math.round(value)+'px');
    styled++;
  }
  return {styled,enlarged};
}

export function displayPlanLabels(bytes,floor){
  // Keep full-sheet framing in the no-WebGL fallback. Only annotate the
  // display copy within the issued registered floor envelope.
  const p=[...(floor?.rings||[]),...(floor?.podiumRing?[floor.podiumRing]:[])].flat();
  if(!p.length||!Number.isFinite(floor.registration?.dxMm)||!Number.isFinite(floor.registration?.dyMm))return bytes;
  const dx=floor.registration.dxMm,dy=floor.registration.dyMm;
  let x=Infinity,y=Infinity,end=-Infinity,bottom=-Infinity;
  for(const [u,v] of p){x=Math.min(x,u+dx);y=Math.min(y,v+dy);end=Math.max(end,u+dx);bottom=Math.max(bottom,v+dy);}
  const doc=new DOMParser().parseFromString(new TextDecoder().decode(bytes),'image/svg+xml');
  if(!improvePlanLabels(doc,{x,y,w:end-x,h:bottom-y},{texels:1450}).styled)return bytes;
  return new XMLSerializer().serializeToString(doc);
}
