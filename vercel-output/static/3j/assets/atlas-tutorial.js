/* Client 3J tutorial. No viewer calls, state changes, navigation, network, or storage. */
if(document.documentElement.hasAttribute('data-option3j-standalone') &&
   /^(?:\/3j(?:\/|$)|\/3j-preview(?:\/|$)|\/nariman-atlas(?:\/|$))/i.test(location.pathname)) installTour();

function installTour(){
 const $=s=>document.querySelector(s);
 const node=(tag,text='',cls='')=>{
  const e=document.createElement(tag);
  if(text)e.textContent=text;if(cls)e.className=cls;return e;
 };
 const btn=(title,action)=>{
  const e=node('button',title);e.type='button';e.addEventListener('click',action);return e;
 };
 const set=(el,attr)=>{for(const [k,v] of Object.entries(attr))el.setAttribute(k,v);return el;};
 const actuallyVisible=e=>{
  if(!e?.isConnected||e.closest('[hidden],[aria-hidden="true"]'))return false;
  if(e.checkVisibility&&!e.checkVisibility({opacityProperty:true,visibilityProperty:true}))return false;
  const cs=getComputedStyle(e);
  const r=e.getBoundingClientRect();
  return cs.display!=='none'&&cs.visibility==='visible'&&r.width>0&&r.height>0;
 };
 const first=(...selectors)=>{
  for(const s of selectors)for(const e of document.querySelectorAll(s))if(actuallyVisible(e))return e;
  return null;
 };
 const reset=()=>first('.topbar #b3jReset','.topbar #bReset');
 const enabled=s=>{
  const e=first(s);return e&&!e.disabled&&e.getAttribute('aria-disabled')!=='true'?e:null;
 };
 const dpReady=()=>{
  const e=enabled('[data-j3st-view="dp"]');
  if(!e)return null;
  const s=[e.title,$('#j3st-dp-availability')?.textContent].filter(Boolean).join(' ');
  return /unavailab|not available|not supplied|loading|no (?:approved|verified)/i.test(s)?null:e;
 };
 const step=(id,title,body,anchor,optional=false)=>({id,title,body,anchor,optional});
 const steps=()=>[
   step('floors','Find a floor','Use Floors to browse the building levels. Select a level from the list, or choose it directly in the model.',()=>first('#j3Toolbar #b3jFloors','#stage #bFl')),
   step('floor-info','Read about a floor','After choosing a floor, use Floor Info for the drawing, its PDF and any verified drawing footprints.',()=>first('#stage #bFp','#fpanel .fphead')),
   step('view','Switch between 2D and 3D','With a floor selected, use 2D Top for a straight-down drawing view, or 3D Normal to return to the model.',()=>first('#stage .atlasViewMode','#fpanel .atlasViewMode','#stage [data-view="top"]')),
   step('search','Search Requirements','Find a named room, department or requirement. Start in All, or narrow your search with a category or floor filter.',()=>first('#j3Toolbar #b3jSearch')),
   step('highlight','See a footprint on the plan','A verified result can highlight its exact drawing footprint. A floor-only result shows the level without guessing a room outline.',()=>first('#j3Directory .atlasResult[aria-current="true"]','#j3Directory .atlasResult','#atlasFloorInfo [data-atlas-block]','#j3Toolbar #b3jSearch')),
   step('total','Open the tender schedules','Total Requirements opens the tender tables. Select a row to compare what the tender asks for with what is shown in the plan. Use More when a verified location is available.',()=>first('#j3Toolbar #b3jReq')),
   step('area','Read the Area Statement','Open Area Statement for the area information available to this viewer.',()=>enabled('[data-j3st-open="area"]'),true),
   step('fsi','Read the FSI Statement','Open FSI Statement to read the available FSI schedule and its basis.',()=>enabled('[data-j3st-open="fsi"]'),true),
   step('dp','See the development plan','Use DP Plan to view the available overlay. Normal View takes you back to the building context.',dpReady,true),
   step('reset','Return to the whole building','Reset 3D restores the whole-building view. It will not run during this tutorial; use it yourself when you want to start over.',reset)
 ];
 let trigger,dialog,spot,veil,card,h2,body,where,progress,count,next,back,skip,list=[],index=0,frame=0,ownEscape=false,opener;
 let lastTarget=null,resizeObserver,loopId=null;
 const mounted=()=>!!trigger?.isConnected;
 const refresh=()=>steps().filter(x=>!x.optional||x.anchor());
 function make(){
  dialog=set(node('dialog','','atlasTour'),{id:'atlasTour', 'aria-label':'3J viewer tutorial','aria-describedby':'atlasTourCopy'});
  spot=set(node('div','','atlasTourSpot'),{'aria-hidden':'true'});spot.hidden=true;
  veil=set(node('div','','atlasTourVeil'),{'aria-hidden':'true'});
  card=node('section','','atlasTourCard');
  const header=node('header','','atlasTourHead');
  header.append(node('span','3J viewer tutorial','atlasTourEyebrow'));
  skip=btn('Skip tutorial',close);skip.className='atlasTourSkip';header.append(skip);
  count=set(node('p','','atlasTourCount'),{role:'status','aria-live':'polite','aria-atomic':'true'});
  progress=set(node('progress','','atlasTourProgress'),{'aria-label':'Tutorial progress'});
  h2=set(node('h2'),{id:'atlasTourStepTitle',tabindex:'-1'});
  body=set(node('p','','atlasTourCopy'),{id:'atlasTourCopy'});
  where=node('p','','atlasTourWhere');where.hidden=true;
  const nav=set(node('div','','atlasTourNav'),{role:'group','aria-label':'Tutorial steps'});
  back=btn('Back',()=>go(-1));next=btn('Next',()=>go(1));next.className='atlasTourNext';nav.append(back,next);
  card.append(header,count,progress,h2,body,where,nav);dialog.append(veil,spot,card);
  dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
  dialog.addEventListener('keydown',e=>e.stopPropagation());
  dialog.addEventListener('close',cleanup);
  document.body.append(dialog);
  if(typeof ResizeObserver!=='undefined')resizeObserver=new ResizeObserver(placeSoon);
 }
 function opened(){
  if(!dialog)make();if(!dialog.showModal||dialog.open)return;
  opener=document.activeElement instanceof HTMLElement&&document.activeElement!==document.body?document.activeElement:trigger;
  list=refresh();index=0;
  trigger.setAttribute('aria-expanded','true');
  dialog.showModal();
  document.addEventListener('scroll',placeSoon,true);
  window.addEventListener('resize',placeSoon);
  window.visualViewport?.addEventListener('resize',placeSoon);
  window.visualViewport?.addEventListener('scroll',placeSoon);
  // Recheck the real visible anchor (including a feature's readiness) without reopening or toggling anything.
  loopId=setInterval(()=>{if(dialog.open)placeSoon();},400);
  draw(true);
 }
 function cleanup(){
  trigger?.setAttribute('aria-expanded','false');
  document.removeEventListener('scroll',placeSoon,true);
  window.removeEventListener('resize',placeSoon);
  window.visualViewport?.removeEventListener('resize',placeSoon);
  window.visualViewport?.removeEventListener('scroll',placeSoon);
  cancelAnimationFrame(frame);frame=0;clearInterval(loopId);loopId=null;
  resizeObserver?.disconnect();lastTarget=null;
 }
 function close(){
  if(!dialog?.open)return;
  dialog.close();cleanup();
  const dest=opener?.isConnected?opener:trigger;
  dest?.focus({preventScroll:true});
 }
 function go(by){
  const current=list[index]?.id;
  list=refresh();
  const at=list.findIndex(x=>x.id===current);
  if(at>=0)index=at;
  if(index+by>=list.length){close();return;}
  index=Math.max(0,index+by);
  draw(true);
 }
 function draw(focus){
  const s=list[index];
  if(!s||!dialog.open)return;
  dialog.dataset.tourStep=s.id;
  h2.textContent=s.title;body.textContent=s.body;
  const label='Step '+(index+1)+' of '+list.length;
  if(count.textContent!==label)count.textContent=label;
  progress.max=list.length;progress.value=index+1;
  back.disabled=index===0;next.textContent=index===list.length-1?'Done':'Next';
  placeSoon();
  if(focus)h2.focus({preventScroll:true});
 }
 function placeSoon(){
  if(!dialog?.open||frame)return;
  frame=requestAnimationFrame(()=>{frame=0;place();});
 }
 function viewportRect(e,w,h){
  if(!actuallyVisible(e))return null;
  const r=e.getBoundingClientRect(),x=Math.max(4,r.left-4),y=Math.max(4,r.top-4);
  const right=Math.min(w-4,r.right+4), bottom=Math.min(h-4,r.bottom+4);
  if(right-x<16||bottom-y<16||right-x<r.width*.40||bottom-y<r.height*.40)return null;
  return {x,y,right,bottom};
 }
 const px=(e,k,n)=>{const v=Math.round(n)+'px';if(e.style.getPropertyValue(k)!==v)e.style.setProperty(k,v);};
 const clamp=(a,lo,hi)=>Math.max(lo,Math.min(Math.max(lo,hi),a));
 function place(){
  if(!dialog.open)return;
  const old=list[index], current=refresh(), within=current.findIndex(s=>s.id===old?.id);
  if(current.map(x=>x.id).join()!==list.map(x=>x.id).join()){
   list=current;index=within<0?Math.min(index,list.length-1):within;draw(false);
  }
  const target=list[index]?.anchor();
  if(target!==lastTarget){resizeObserver?.disconnect();if(target)resizeObserver?.observe(target);lastTarget=target;}
  const w=document.documentElement.clientWidth,h=window.innerHeight,gap=14;
  const r=viewportRect(target,w,h);
  spot.hidden=!r;veil.hidden=!!r;where.hidden=!!r;
  if(!r)where.textContent='This control is not visible here. You can continue without changing your view.';
  if(r){
   px(spot,'left',r.x);px(spot,'top',r.y);px(spot,'width',r.right-r.x);px(spot,'height',r.bottom-r.y);
  }
  const box=card.getBoundingClientRect(),cw=box.width,ch=box.height;
  let x=(w-cw)/2,y=(h-ch)/2;
  if(r){
   x=clamp((r.x+r.right-cw)/2,gap,w-cw-gap);
   if(r.bottom+gap+ch<=h-gap)y=r.bottom+gap;
   else if(r.y-gap-ch>=gap)y=r.y-gap-ch;
   else if(r.right+gap+cw<=w-gap){x=r.right+gap;y=clamp(r.y,gap,h-ch-gap);}
   else if(r.x-gap-cw>=gap){x=r.x-gap-cw;y=clamp(r.y,gap,h-ch-gap);}
   else{y=r.y>h/2?gap:h-ch-gap;spot.hidden=true;veil.hidden=false;where.hidden=false;
     where.textContent='Use the named control after you close the tutorial.';}
  }
  px(card,'left',clamp(x,gap,w-cw-gap));px(card,'top',clamp(y,gap,h-ch-gap));
 }
 function mount(){
  if(mounted())return true;
  const r=reset();if(!r||!r.parentElement||!$('.topbar'))return false;
  const pair=node('div','','atlasTourPair');
  trigger=set(btn('Start Tutorial',opened),{id:'atlasTourStart','aria-haspopup':'dialog','aria-controls':'atlasTour','aria-expanded':'false'});
  pair.append(trigger);r.before(pair);pair.append(r);return true;
 }
 if(!mount()){
  const obs=new MutationObserver(()=>{if(mount())obs.disconnect();});
  obs.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden']});
  window.addEventListener('load',()=>{if(mount())obs.disconnect();},{once:true});
  setTimeout(()=>obs.disconnect(),28000);
 }
 window.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||(!dialog?.open&&!ownEscape))return;
  e.preventDefault();e.stopImmediatePropagation();
  if(e.repeat||ownEscape)return;
  ownEscape=true;close();
 },true);
 window.addEventListener('keyup',e=>{
  if(e.key!=='Escape'||!ownEscape)return;
  ownEscape=false;e.stopImmediatePropagation();
 },true);
 window.addEventListener('blur',()=>{ownEscape=false;});
}