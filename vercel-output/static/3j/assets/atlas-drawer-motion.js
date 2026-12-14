// Independent enhancement of the existing, shared, nonmodal 3J drawer.
// No changes to search, selection, URL state, storage, or camera controls.
const DESKTOP_GAP=12;
const CLOSE_MS=145, OPEN_MS=185;
const EASE='cubic-bezier(.22,.73,.26,1)';
const SEL='aside#j3Directory.atlasRequirementDrawer';
const INTERACTIVE='button,input,label,select,textarea,a,[role="button"],[contenteditable="true"]';
const clamp=(n,lo,hi)=>Math.min(Math.max(n,lo),hi);
const rect=e=>{const {left,top,width,height}=e.getBoundingClientRect();return {left,top,width,height};};
const style=(e,k,v)=>{const p=k.startsWith('--')?k:'--atm-'+k;if(e.style.getPropertyValue(p)!==v)e.style.setProperty(p,v);};
const px=n=>Math.round(n)+'px';

export function mountDrawerMotion(doc=document){
  const win=doc.defaultView, html=doc.documentElement, body=doc.body;
  const layout=body?.querySelector('.layout');
  if(!win||!layout||html.dataset.option3jStandalone!=='1'||html.dataset.atmWatch==='1')return;
  html.dataset.atmWatch='1';
  let mounted=null, detach=null;
  const observe=new MutationObserver(find);
  function find(){
    const d=layout.querySelector(SEL);
    if(d===mounted)return;
    detach?.();detach=null;mounted=d;
    if(d)detach=attach(d,layout,doc,win);
  }
  // The native module lazily appends one aside under .layout, then keeps it.
  observe.observe(layout,{childList:true});
  find();
  return ()=>{observe.disconnect();detach?.();delete html.dataset.atmWatch;};
}

function attach(d,layout,doc,win){
  const body=doc.body, html=doc.documentElement, head=d.querySelector('.j3head'), close=head?.querySelector('[data-close]');
  const results=d.querySelector('.j3results');
  if(!head||!close||!results)return;
  const narrow=win.matchMedia('(max-width:850px)'), reduced=win.matchMedia('(prefers-reduced-motion:reduce)');
  const life=new AbortController(), signal=life.signal;
  const button=(label,title,cls)=>{
    const el=doc.createElement('button');el.type='button';el.className='btn '+cls;
    el.textContent=label;el.title=title;return el;
  };
  const actions=doc.createElement('div'); actions.className='atm-actions';
  const dock=button('Dock right','Place Requirements on the right','atm-dock');
  const reset=button('Reset','Restore the default drawer position and size','atm-reset');
  reset.setAttribute('aria-label','Reset drawer position and size');
  head.insertBefore(actions,close);
  actions.append(dock,reset,close);
  const grip=doc.createElement('span');grip.className='atm-grip';grip.title='Drag the header to move or dock Requirements';
  grip.setAttribute('aria-hidden','true');head.prepend(grip);
  const divider=doc.createElement('div');divider.className='atm-divider';divider.tabIndex=0;
  divider.setAttribute('role','separator');divider.setAttribute('aria-controls',d.id);
  divider.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight ArrowUp ArrowDown Home End');
  const live=doc.createElement('div');live.className='atm-sr';live.setAttribute('role','status');
  d.append(live,divider);
  d.dataset.atmDrawer='1';html.dataset.atmReady='1';
  let state={side:'left',width:null,mobileHeight:null,free:null}, drag=null, loop=0, pending=null;
  let open=!d.hidden, last=null, animation=null, layoutCall=0;
  const topbar=body.querySelector('.topbar');
  const resizeWatch=new ResizeObserver(entries=>{
    style(d,'head-h',px(head.offsetHeight));
    if(narrow.matches&&open&&!drag&&entries.some(e=>e.target===topbar))publish(false);
    remember();
  });
  resizeWatch.observe(d);resizeWatch.observe(head);
  if(topbar)resizeWatch.observe(topbar);
  const hiddenWatch=new MutationObserver(visibility);
  hiddenWatch.observe(d,{attributes:true,attributeFilter:['hidden']});
  const announce=msg=>{if(live.textContent!==msg)live.textContent=msg;};
  function limits(){
    const width=html.clientWidth||win.innerWidth,height=html.clientHeight||win.innerHeight;
    const ceiling=parseFloat(win.getComputedStyle(html).getPropertyValue('--hh'))||120;
    const maxWidth=Math.max(300,Math.min(960,width*.70,width-316-2*DESKTOP_GAP));
    const mobileCeiling=narrow.matches&&topbar?topbar.offsetHeight+22:ceiling;
    // The mobile drawer and stage are in flow. Keep a glimpse of the stage
    // when possible; if the selection strip is very tall, the page scrolls.
    // Never spend the entire remaining height on a hard stage reservation.
    const room=Math.max(Math.floor(height*.45),height-mobileCeiling-72);
    const maxHeight=Math.min(room,Math.max(385,height-mobileCeiling-228));
    return {width,height,ceiling,minWidth:Math.min(345,maxWidth),maxWidth,
      minHeight:Math.min(265,Math.floor(maxHeight*.70)),maxHeight,minFree:Math.min(360,Math.max(220,height-ceiling-24))};
  }
  const widthOf=(a=limits())=>Math.round(clamp(state.width??(a.width*.5-14),a.minWidth,a.maxWidth));
  const heightOf=(a=limits())=>Math.round(clamp(state.mobileHeight??Math.min(a.height*.42,360),a.minHeight,a.maxHeight));
  const currentSide=()=>narrow.matches?'mobile':state.side;
  function keepInside(x,y,w,h,a=limits()){
    return {x:clamp(x,DESKTOP_GAP,Math.max(DESKTOP_GAP,a.width-w-DESKTOP_GAP)),
      y:clamp(y,a.ceiling,Math.max(a.ceiling,a.height-h-DESKTOP_GAP)),h};
  }
  function snapshot(){
    // Only the drawer viewport changes. Scroll is retained when its new extent
    // can represent the same pixel offset; browsers may clamp at the last row.
    const top=results.scrollTop;
    return ()=>{results.scrollTop=top;};
  }
  function remember(){
    if(open&&!d.hidden&&!d.dataset.atmMoving){const b=rect(d);if(b.width&&b.height)last=b;}
  }
  function publish(steady=false){
    const a=limits(), side=currentSide(), w=widthOf(a), h=heightOf(a);
    body.dataset.atmDock=side;d.dataset.atmDock=side;
    d.dataset.atmCompact=side!=='mobile'&&w<430?'1':'0';
    style(body,'width',px(w));style(d,'width',px(w));
    style(body,'mobile-h',px(h));style(d,'mobile-h',px(h));
    if(side==='free'&&state.free){
      const f=state.free;
      const hFree=clamp(f.h,a.minFree,Math.max(a.minFree,a.height-a.ceiling-24));
      state.free=keepInside(f.x,f.y,w,hFree,a);
      style(d,'left',px(state.free.x));style(d,'top',px(state.free.y));style(d,'free-h',px(hFree));
    }
    const mobile=side==='mobile';
    divider.setAttribute('aria-orientation',mobile?'horizontal':'vertical');
    divider.setAttribute('aria-label',mobile?'Resize Requirements drawer height':'Resize Requirements drawer width');
    divider.setAttribute('aria-valuemin',String(Math.round(mobile?a.minHeight:a.minWidth)));
    divider.setAttribute('aria-valuemax',String(Math.round(mobile?a.maxHeight:a.maxWidth)));
    divider.setAttribute('aria-valuenow',String(mobile?h:w));
    divider.setAttribute('aria-valuetext',(mobile?h:w)+' pixels');
    const dockText=side==='left'?'Dock right':'Dock left';
    if(dock.textContent!==dockText)dock.textContent=dockText;
    dock.title=side==='left'?'Place Requirements on the right':'Place Requirements on the left';
    if(steady){
      cancelAnimationFrame(layoutCall);
      layoutCall=requestAnimationFrame(()=>{
        if(!signal.aborted)win.B3D?._relayout?.();
        remember();
      });
    }
  }
  function cancelAnimation(){
    const a=animation;animation=null;
    if(a){a.onfinish=null;a.cancel();}
    delete d.dataset.atmPhase;
    d.inert=false;d.removeAttribute('aria-hidden');
  }
  function animate(enter,side,old){
    cancelAnimation();
    if(reduced.matches||typeof d.animate!=='function'||!old?.height)return;
    const delta=side==='left'?'-14px, 0':side==='right'?'14px, 0':'0, -10px';
    const near={transform:'translate('+delta+')',opacity:enter ? .65 : 0};
    const here={transform:'translate(0px, 0px)',opacity:1};
    if(!enter){
      style(d,'exit-x',px(old.left));style(d,'exit-y',px(old.top));style(d,'exit-w',px(old.width));style(d,'exit-h',px(old.height));
      d.dataset.atmPhase='closing';d.inert=true;d.setAttribute('aria-hidden','true');
    }else d.dataset.atmPhase='opening';
    const effect=d.animate(enter?[near,here]:[here,near],{duration:enter?OPEN_MS:CLOSE_MS,easing:EASE,fill:'both'});
    animation=effect;
    effect.onfinish=()=>{if(animation===effect){cancelAnimation();remember();}};
  }
  function visibility(){
    if(open===!d.hidden)return;
    const old=last, side=currentSide();
    open=!d.hidden;
    if(open){cancelAnimation();publish(true);remember();animate(true,side,last);}
    else{
      if(drag)end(true);
      // The original hidden attribute, body class and opener remain native.
      // Exit animation is a non-interactive fixed afterimage at the prior rect.
      animate(false,side,old);
    }
  }
  function resizeTo(value){
    const a=limits();
    if(narrow.matches)state.mobileHeight=clamp(value,a.minHeight,a.maxHeight);
    else state.width=clamp(value,a.minWidth,a.maxWidth);
    publish(false);
  }
  function queue(e){
    if(!drag||e.pointerId!==drag.id)return;
    e.preventDefault();e.stopPropagation();
    pending={x:e.clientX,y:e.clientY};
    if(!loop)loop=requestAnimationFrame(flush);
  }
  function flush(){
    if(loop)cancelAnimationFrame(loop);
    loop=0;
    const e=pending,g=drag;
    pending=null;
    if(!g||!e)return;
    const dx=e.x-g.x,dy=e.y-g.y;
    if(g.kind==='size'){
      resizeTo(g.start+(g.side==='mobile'?dy:g.side==='right'?-dx:dx));
      g.restore();remember();return;
    }
    if(!g.moved&&Math.hypot(dx,dy)<8)return;
    g.moved=true;
    const a=limits(), edge=Math.min(112,a.width*.11);
    g.target=e.x<=edge?'left':e.x>=a.width-edge?'right':'free';
    g.place=keepInside(g.box.left+dx,g.box.top+dy,g.box.width,g.height,a);
    style(d,'dx',px(g.place.x-g.box.left));style(d,'dy',px(g.place.y-g.box.top));style(d,'drag-h',px(g.height));
    d.dataset.atmMoving='1';d.dataset.atmTarget=g.target;
    g.restore();
  }
  function start(e,kind){
    if(drag||!open||!e.isPrimary||e.button!==0)return;
    if(kind==='move'&&(narrow.matches||e.target.closest(INTERACTIVE)))return;
    const element=e.currentTarget;
    try{element.setPointerCapture(e.pointerId);if(!element.hasPointerCapture(e.pointerId))return;}catch{return;}
    cancelAnimation();
    const a=limits(), box=rect(d), side=currentSide();
    drag={kind,element,id:e.pointerId,side,x:e.clientX,y:e.clientY,box,old:structuredClone(state),
      start:side==='mobile'?box.height:widthOf(a),restore:snapshot(),moved:false,
      height:side==='free'?box.height:Math.max(a.minFree,Math.round(box.height*.81))};
    if(kind==='size')d.dataset.atmResizing='1';
    e.preventDefault();e.stopPropagation();
  }
  function end(cancel){
    if(!drag)return;
    const g=drag;
    if(!cancel)flush();else{if(loop)cancelAnimationFrame(loop);loop=0;pending=null;}
    drag=null;
    delete d.dataset.atmMoving;delete d.dataset.atmTarget;delete d.dataset.atmResizing;
    try{if(g.element.hasPointerCapture(g.id))g.element.releasePointerCapture(g.id);}catch{}
    if(cancel)state=g.old;
    else if(g.kind==='move'&&g.moved&&g.place){
      state.side=g.target;state.free=g.target==='free'?g.place:null;
      announce(g.target==='free'?'Requirements drawer moved. Dock or Reset to return it to an edge.':'Requirements docked '+g.target+'.');
    }
    publish(true);g.restore();remember();
  }
  function endEvent(e,cancel){
    if(!drag||e.pointerId!==drag.id)return;
    e.preventDefault();e.stopPropagation();
    if(!cancel&&e.type==='pointerup')pending={x:e.clientX,y:e.clientY};
    end(cancel);
  }
  const bind=(target,type,fn,opts={})=>target.addEventListener(type,fn,{...opts,signal});
  bind(head,'pointerdown',e=>start(e,'move'));
  bind(divider,'pointerdown',e=>start(e,'size'));
  for(const node of [head,divider]){
    bind(node,'pointermove',queue);
    bind(node,'pointerup',e=>endEvent(e,false));
    bind(node,'pointercancel',e=>endEvent(e,true));
    bind(node,'lostpointercapture',e=>endEvent(e,true));
  }
  bind(divider,'keydown',e=>{
    const a=limits(), side=currentSide(), mobile=side==='mobile', n=e.shiftKey?48:16;
    const now=mobile?heightOf(a):widthOf(a);
    const grow=mobile?'ArrowDown':side==='right'?'ArrowLeft':'ArrowRight';
    const shrink=mobile?'ArrowUp':side==='right'?'ArrowRight':'ArrowLeft';
    let value;
    if(e.key===grow)value=now+n;
    else if(e.key===shrink)value=now-n;
    else if(e.key==='Home')value=mobile?a.minHeight:a.minWidth;
    else if(e.key==='End')value=mobile?a.maxHeight:a.maxWidth;
    else return;
    e.preventDefault();e.stopPropagation();const restore=snapshot();resizeTo(value);restore();remember();
  });
  bind(doc,'keydown',e=>{
    if(e.key==='Escape'&&drag){e.preventDefault();e.stopImmediatePropagation();end(true);}
    else if(e.key==='Escape'&&open){
      remember();
      // Preserve the viewer's modal priority. From plain shared stage chrome,
      // close the native drawer before Escape can clear the selected floor.
      if(!d.contains(e.target)&&!e.defaultPrevented&&!e.isComposing&&
        !doc.querySelector('dialog[open],#pvModal.open,#aiModal.open,#rsModal.open,#j3st-panel:not([hidden])')&&
        !e.target.closest?.('input,select,textarea,[contenteditable="true"]')){
        e.preventDefault();e.stopImmediatePropagation();close.click();
      }
    }
  },{capture:true});
  bind(win,'blur',()=>end(true));
  const layoutAction=fn=>{
    const restore=snapshot();
    cancelAnimation();fn();publish(true);restore();remember();
  };
  for(const b of [dock,reset]){
    // Pointer layout actions do not pull a focused search field out of edit
    // mode; Tab/Enter still operate the ordinary, focusable buttons.
    bind(b,'pointerdown',e=>{if(d.contains(doc.activeElement)&&doc.activeElement.matches('input[type="search"]'))e.preventDefault();});
  }
  bind(dock,'click',()=>layoutAction(()=>{
    if(narrow.matches)return;
    state.side=state.side==='left'?'right':'left';state.free=null;announce('Requirements docked '+state.side+'.');
  }));
  bind(reset,'click',()=>layoutAction(()=>{
    state={side:'left',width:null,mobileHeight:null,free:null};
    announce('Default Requirements drawer position and size restored.');
  }));
  bind(close,'pointerdown',remember,{capture:true});
  bind(narrow,'change',()=>{end(true);cancelAnimation();publish(true);});
  bind(reduced,'change',()=>{cancelAnimation();remember();});
  bind(win,'resize',()=>{end(true);publish(true);});
  bind(win,'scroll',remember,{passive:true});
  publish(false);
  if(open){remember();animate(true,currentSide(),last);}
  return ()=>{
    life.abort();end(true);cancelAnimation();hiddenWatch.disconnect();resizeWatch.disconnect();
    cancelAnimationFrame(layoutCall);
    delete html.dataset.atmReady;delete body.dataset.atmDock;
    for(const k of ['width','mobile-h'])body.style.removeProperty('--atm-'+k);
    head.insertBefore(close,actions);actions.remove();grip.remove();live.remove();divider.remove();
    delete d.dataset.atmDrawer;delete d.dataset.atmDock;delete d.dataset.atmCompact;
  };
}

if(typeof document!=='undefined'){
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>mountDrawerMotion(),{once:true});
  else mountDrawerMotion();
}
