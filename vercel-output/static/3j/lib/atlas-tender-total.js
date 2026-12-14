import { pickTenderPlan, listTenderFloorLinks, showTenderFloor } from './atlas-tender-plan-link.js';
import { announceUnits, showUnits } from './atlas-units-event.js';
import { assetUrl, fileSha, isSha, readIndex } from './option3j-release.js';
import { readVerifiedAtlasEntries } from './atlas-verified-pack.js';
import { validateTenderTotals, orderedRows, gradeLabel, clip } from './atlas-tender-total-data.js';

const setup=document.querySelector('script[data-atlas-total]');
const mark=setup?.dataset.totalSha256||'';
const fixtureAllowed=setup?.dataset.totalQa==='yes' && ['127.0.0.1','localhost','::1'].includes(location.hostname);
const viewer=()=>window.B3D;
const dockOpen=()=>!!dialog&&!dialog.hidden;
const isViewer=b=>!!(b?.client&&b.rev==='opt3jfinal'&&b.client3j?.model&&b.client3j.release?.id);
const dstate={dataset:null,loading:null,schedule:null,order:'department',grade:'',dept:'',row:null,detailTicket:0,openedBy:null,anchor:null};
let dialog, schedulePanel, detailPanel, title, returnBtn, overlayStatus, statusBox, statusText, planTicket=0, activePlanButton;
const proof=new WeakMap(), sourceProof=new WeakMap(); let planAbort;
const fmt=new Intl.NumberFormat('en-IN',{maximumFractionDigits:9});
function el(tag,text='',cls=''){
 const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;
}
function button(text,fn,cls='atlasTotalButton'){
 const n=el('button',text,cls);n.type='button';n.addEventListener('click',fn);return n;
}
const setAttrs=(n,props)=>{for(const [k,v] of Object.entries(props))n.setAttribute(k,v);return n;};
function field(label,control){const n=el('label','','atlasTotalField');n.append(el('span',label),control);return n;}
function selection(id,options,value,update){
 const s=el('select');s.id=id;
 s.append(...options.map(([v,k])=>new Option(k,v)));
 s.value=value;s.addEventListener('change',()=>update(s.value));return s;
}
const valueCell=v=>v==null?'Not stated':typeof v==='number'?fmt.format(v):v;
const where=r=>r.source.register+' · '+(r.source.page?'Page '+r.source.page:'Exact PDF page not verified')+' · Row '+r.source.rowId;
const current=()=>dstate.dataset?.schedules.find(s=>s.id===dstate.schedule)??dstate.dataset?.schedules[0];
function status(message){
 statusText.textContent=message;statusBox.hidden=!message;
}
function mount(){
 if(dialog)return;
 dialog=setAttrs(el('aside','','atlasTotalDialog atlasTotalDrawer'),{id:'atlasTenderTotal', 'aria-labelledby':'atlasTotalHeading'});dialog.hidden=true;
 const head=el('header','','atlasTotalHead');
 const identity=el('div');identity.append(el('small','Nariman Point Atlas'),title=setAttrs(el('h2','Total Requirements'),{id:'atlasTotalHeading',tabindex:'-1'}));
 const actions=el('div','','atlasTotalActions');
 returnBtn=button('Back to schedules',back);returnBtn.hidden=true;
 const close=button('Close',()=>closeDialog(true));close.setAttribute('aria-label','Close Total Requirements');
 actions.append(returnBtn,close);head.append(identity,actions);
 overlayStatus=setAttrs(el('p','','atlasTotalNote'),{role:'status','aria-live':'polite',id:'atlasTotalNotice'});
 schedulePanel=el('section','','atlasTotalSchedule');
 detailPanel=setAttrs(el('aside','','atlasTotalDetail'),{'aria-label':'Requirement details'});detailPanel.hidden=true;
 dialog.append(head,overlayStatus,schedulePanel,detailPanel);
 const dismissStep=()=>{if(dstate.row)back();else closeDialog(true);};
 dialog.addEventListener('keydown',ev=>ev.stopPropagation());
 // A docked drawer may own Escape without owning focus on the canvas.
 // Claim the physical Escape first, including repeats until this key is released.
 let totalOwnsEscape=false;
 window.addEventListener('keydown',ev=>{
   if(ev.key!=='Escape'||(!dockOpen()&&!totalOwnsEscape))return;
   if(!totalOwnsEscape&&document.querySelector(':modal'))return;
   ev.stopImmediatePropagation();
   if(!totalOwnsEscape&&(ev.isComposing||ev.target instanceof HTMLSelectElement&&CSS.supports('selector(:open)')&&ev.target.matches(':open')))return;
   ev.preventDefault();
   if(ev.repeat||totalOwnsEscape)return;
   totalOwnsEscape=true;dismissStep();
 },true);
 window.addEventListener('keyup',ev=>{
   if(ev.key!=='Escape'||!totalOwnsEscape)return;
   totalOwnsEscape=false;ev.stopImmediatePropagation();
 },true);
 window.addEventListener('blur',()=>{totalOwnsEscape=false;});
 const layout=document.querySelector('.layout');if(!layout)throw Error('Viewer layout unavailable');
 layout.prepend(dialog);
 statusBox=setAttrs(el('section','','atlasTotalInlineResult'),{id:'atlasTotalResult','aria-label':'Tender location result'});statusBox.hidden=true;
 statusText=setAttrs(el('p',''),{role:'status','aria-live':'polite','aria-atomic':'true'});
 statusBox.append(statusText);dialog.insertBefore(statusBox,schedulePanel);
}
function closeDialog(restore){
 if(!dockOpen())return;
 dialog.hidden=true;document.body.classList.remove('atlasTotalDrawerOpen');
 dstate.openedBy?.setAttribute('aria-expanded','false');viewer()?._relayout?.();
 if(restore)dstate.openedBy?.focus({preventScroll:true});
}
function focusHeading(){title.focus({preventScroll:true});}
async function load(){
 if(dstate.dataset)return dstate.dataset;
 if(!dstate.loading)dstate.loading=(async()=>{
  const b=viewer();
  if(!isViewer(b))throw Error('Preview unavailable');
  if(!isSha(mark))throw Error('Reviewed schedule is not installed');
  const url=assetUrl('data/3j-tender-totals.json');
  if(url.origin!==location.origin)throw Error('Unexpected schedule origin');
  const r=await fetch(url,{cache:'no-store',redirect:'error',credentials:'same-origin',signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw Error('Tender schedule unavailable');
  const bytes=await r.arrayBuffer();
  if(bytes.byteLength<10||bytes.byteLength>3*1024*1024||await fileSha(bytes)!==mark)throw Error('Schedule pin mismatch');
  const {release,model}=b.client3j;
  const checked=validateTenderTotals(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),release,model,{allowFixture:fixtureAllowed});
  // A rejected ID must not become a "documented level" in the table.
  const rows=checked.schedules.flatMap(s=>s.rows), enabled=new Map(), pending=[];
  for(const row of rows)for(const a of row.locations){
    const key=JSON.stringify([a.kind,a.level,a.id]);
    if(!enabled.has(key)){enabled.set(key,false);pending.push({key,a});}
  }
  let next=0;
  await Promise.all(Array.from({length:Math.min(8,pending.length)},async()=>{
    for(;;){
      const v=pending[next++];if(!v)return;
      enabled.set(v.key,await accepted(b,v.a).catch(()=>false));
    }
  }));
  for(const row of rows){
    const keep=row.locations.flatMap(a=>{const hit=enabled.get(JSON.stringify([a.kind,a.level,a.id]));return hit?[{...a,label:hit.label}]:[];});
    row.rejectedLocations=row.locations.length-keep.length;row.locations=keep;
  }
  return checked;
 })().then(x=>(dstate.dataset=x)).finally(()=>{dstate.loading=null;});
 return dstate.loading;
}
function show(trigger){
 mount();
 if(trigger){
   document.dispatchEvent(new Event('atlas:close-search'));
   dstate.openedBy=trigger;
 }
 dstate.openedBy?.removeAttribute('aria-haspopup');
 dstate.openedBy?.setAttribute('aria-controls',dialog.id);
 dstate.openedBy?.setAttribute('aria-expanded','true');
 dialog.hidden=false;document.body.classList.add('atlasTotalDrawerOpen');viewer()?._relayout?.();
 if(dstate.dataset){if(!schedulePanel.firstElementChild&&!dstate.row)renderSchedule();focusHeading();return;}
 title.textContent='Total Requirements';overlayStatus.textContent=isSha(mark)?'Loading reviewed tender schedules…':'Reviewed tender schedules are not installed in this preview.';
 schedulePanel.hidden=false;detailPanel.hidden=true;returnBtn.hidden=true;schedulePanel.replaceChildren();
 focusHeading();
 if(isSha(mark))load().then(()=>{if(dockOpen()){renderSchedule();focusHeading();}}).catch(()=>{
   if(!dockOpen())return;
   overlayStatus.textContent='The tender schedule is unavailable or could not be verified. No numbers or locations are substituted.';
   schedulePanel.replaceChildren(button('Retry',()=>show()));
 });
}
function renderSchedule(refocus=null){
 const s=current();if(!s)return;
 dstate.row=null;dstate.schedule=s.id;dstate.detailTicket++;
 title.textContent='Total Requirements';returnBtn.hidden=true;detailPanel.hidden=true;schedulePanel.hidden=false;schedulePanel.replaceChildren();
 overlayStatus.textContent=(dstate.dataset.fixture?'QA fixture only · illustrative values. ':'')+
  'Source requirements and documented 3J locations are shown separately. This is not a compliance check.';
 const tools=el('div','','atlasTotalTools');schedulePanel.append(tools);
 const selector=selection('atlasTotalScheduleChoice',dstate.dataset.schedules.map(t=>[t.id,t.title]),s.id,x=>{
   dstate.schedule=x;dstate.dept='';dstate.grade='';renderSchedule('atlasTotalScheduleChoice');
 });
 tools.append(field('Tender schedule',selector));
 if(s.type==='grades'){
   const group=setAttrs(el('div','','atlasTotalToggle'),{role:'group','aria-label':'Group grade requirements'});
   for(const [m,label] of [['department','Department → Grade → Level'],['grade','Grade → Level → Unit']]){
     const t=button(label,()=>{dstate.order=m;if(m==='grade')dstate.dept='';renderSchedule('atlas-total-mode-'+m);});
     t.id='atlas-total-mode-'+m;t.dataset.totalOrder=m;t.setAttribute('aria-pressed',String(m===dstate.order));group.append(t);
   }
   tools.append(group);
   const g=selection('atlasTotalGrade',[['','All grades'],...['A','B','C','D','E','F','III','IV','CONTRACT'].filter(k=>s.rows.some(r=>r.grade===k)).map(k=>[k,gradeLabel(k)])],dstate.grade,v=>{dstate.grade=v;renderSchedule('atlasTotalGrade');});
   tools.append(field('Grade',g));
   const depts=[...new Map(s.rows.filter(r=>r.dept).map(r=>[r.dept.id,r.dept.name]))];
   depts.sort((a,b)=>a[1].localeCompare(b[1],'en'));
   if(depts.length)tools.append(field('Department',selection('atlasTotalDepartment',[['','All departments'],...depts],dstate.dept,v=>{dstate.dept=v;renderSchedule('atlasTotalDepartment');})));
 }
 const rows=orderedRows(s,dstate.order,dstate.grade,dstate.dept);
 if(!rows.length)schedulePanel.append(el('p','No tender rows in this view. Change the grade or department filter.','atlasTotalEmpty'));
 else{
   const wrap=setAttrs(el('div','','atlasTotalScroll'),{tabindex:'0','aria-label':s.title+' table'});
   const t=setAttrs(el('table','','atlasTotalTable'),{role:'table'}), cap=el('caption',s.title);t.append(cap);
   const th=setAttrs(el('thead'),{role:'rowgroup'}),hr=setAttrs(el('tr'),{role:'row'});
   const headers=['Unit or requirement',...(s.type==='grades'?['Department','Grade']:[]),...s.columns.map(c=>c.label+(c.unit?' ('+c.unit+')':'')),'Reported or verified level','Tender source'];
   for(const h of headers)hr.append(setAttrs(el('th',h),{scope:'col',role:'columnheader'}));
   th.append(hr);t.append(th);
   let previous=null, body;
   for(const {row,groups,level} of rows){
     const key=groups.join('\t');
     if(previous!==key){
       body=setAttrs(el('tbody'),{role:'rowgroup'});t.append(body);previous=key;
       if(groups.length){const band=setAttrs(el('tr','','atlasTotalGroup'),{role:'row'});band.append(setAttrs(el('th',groups.join(' / ')),{colspan:String(headers.length),scope:'rowgroup',role:'rowheader'}));body.append(band);}
     }
     const tr=setAttrs(el('tr'),{role:'row'});
     const name=setAttrs(el('th'),{scope:'row',role:'rowheader'});
     const go=button(row.name,()=>{dstate.anchor=go;detail(row);},'atlasTotalRowButton');
     go.dataset.totalRow=row.id;go.setAttribute('aria-label','Details for '+row.name);name.append(go);tr.append(name);
     const vals=[...(s.type==='grades'?[row.dept?.name??'Not stated',row.grade]:[]),...row.values.map(valueCell),documentedLevels(row)||level,where(row)];
     vals.forEach((v,i)=>{const cell=setAttrs(el('td',v),{role:'cell'});cell.dataset.field=headers[i+1];tr.append(cell);});
     body.append(tr);
   }
   wrap.append(t);schedulePanel.append(wrap);
 }
 if(refocus)document.getElementById(refocus)?.focus({preventScroll:true});
}
function documentedLevels(row){
 const levels=new Set(row.locations.map(a=>a.level));
 for(const r of row.reported||[])if(r.kind==='reported-drawn')levels.add(r.level);
 return [...levels].sort((a,b)=>a-b).map(l=>'LVL '+l).join(', ');
}
function factList(items){
 const dl=el('dl','','atlasTotalFacts');
 for(const [k,v] of items){dl.append(el('dt',k),el('dd',v));}
 return dl;
}
function back(){
 const a=dstate.anchor;
 if(a?.isConnected){dstate.row=null;dstate.detailTicket++;title.textContent='Total Requirements';returnBtn.hidden=true;detailPanel.hidden=true;schedulePanel.hidden=false;a.focus({preventScroll:true});}
 else{renderSchedule();focusHeading();}
}
async function accepted(b,loc){
 if(!isViewer(b)||b.client3j.model.floors[loc.level]?.sha256!==loc.planSha256||!b.floors?.has(loc.level))return false;
 if(loc.kind==='floor-only'){
   const release=b.client3j.release;
   if(!sourceProof.has(release)){
     sourceProof.set(release,readIndex(release).then(idx=>{
       const map=new Map();
       for(const row of idx.rows){
         const ls=[row.floor,row.lvl,row.level].filter(x=>x!==undefined&&x!==null);
         if(!ls.length||!ls.every(n=>Number.isInteger(n)&&n===ls[0]))continue;
         const key=JSON.stringify([ls[0],row.id]);map.set(key,(map.get(key)||0)+1);
       }
       return map;
     }).catch(err=>{sourceProof.delete(release);throw err;}));
   }
   const map=await sourceProof.get(release);
   return viewer()===b&&map.get(JSON.stringify([loc.level,loc.id]))===1?{label:loc.label}:false;
 }
 let cache=proof.get(b.client3j.model);if(!cache){cache=new Map();proof.set(b.client3j.model,cache);}
 if(!cache.has(loc.level)){
   const {release,model}=b.client3j;
   cache.set(loc.level,readVerifiedAtlasEntries(release,model,loc.level).then(rows=>new Map(rows.map(x=>[x.id,clip(x.name)])))
     .catch(err=>{cache.delete(loc.level);throw err;}));
 }
 const known=await cache.get(loc.level);
 return viewer()===b && isViewer(b) && known.has(loc.id)?{label:known.get(loc.id)||loc.label}:false;
}
function detail(row){
 const s=current();if(!s)return;
 const paint=++dstate.detailTicket;
 dstate.row=row;title.textContent='Requirement details';returnBtn.hidden=false;schedulePanel.hidden=true;detailPanel.hidden=false;detailPanel.replaceChildren();
 const hdr=el('div','','atlasTotalDetailTitle');
 hdr.append(el('h3',row.name),el('p',[row.dept?.name,row.grade?gradeLabel(row.grade):null].filter(Boolean).join(' · ')));
 const req=el('section','','atlasTotalCard');req.append(el('h4','Required by tender'),
   factList(s.columns.map((c,i)=>[c.label+(c.unit?' ('+c.unit+')':''),valueCell(row.values[i])]).concat([['Tender source',where(row)]])));
 const shown=el('section','','atlasTotalCard');shown.append(el('h4','Shown in plan'));
 const loc=el('div'), onReport=new Map();shown.append(loc);
 if(row.reported?.length){
   const report=el('ul','','atlasTotalReported');
   for(const a of row.reported.slice().sort((x,y)=>x.level-y.level)){
     const drawn=a.kind==='reported-drawn', label=drawn?'Reported in 3J; not a footprint check':'Assigned only; not evidenced as drawn';
     const vals=drawn?[[a.drawnCount,'reported count'],[a.drawnArea,'reported sq ft']]:[[a.assignedCount,'assigned count'],[a.assignedArea,'assigned sq ft']];
     const value=vals.filter(([v])=>v!=null).map(([v,k])=>k+' '+valueCell(v)).join(' · ');
     const entry=el('li');entry.append(el('strong','LVL '+a.level+' · '+label));
     if(value)entry.append(el('small',value));report.append(entry);if(drawn)onReport.set(a.level,entry);
   }
   shown.insertBefore(report,loc);
 }
 if(onReport.size){
   const reportHint=setAttrs(el('p','Checking reported floor links…','atlasTotalEmpty'),{role:'status'});
   shown.insertBefore(reportHint,loc);
   listTenderFloorLinks(row.id).then(links=>{
     if(paint!==dstate.detailTicket||dstate.row!==row)return;
     let seen=0;
     for(const item of links){
       const target=onReport.get(item.level);
       if(!target||item.rowId!==row.id||item.verified!==false||item.basis!=='reported-drawn')continue;
       const a={kind:'reported-floor',level:item.level,rowId:row.id};
       const b=viewer();
       const ids=row.locations.filter(x=>x.kind==='footprint'&&x.level===item.level).map(x=>x.id);const go=button(ids.length?(ids.length===1?'Show unit':'Show units'):'Show floor',ev=>{if(ids.length)showUnits(item.level,ids,'total',item.reportedQuantity);else launch(b,a,ev.currentTarget);});
       go.dataset.totalPick=String(item.level);go.dataset.totalKind='reported-floor';
       if(Number.isSafeInteger(item.verifiedOutlineCount))target.append(el('small','Verified individual outlines: '+item.verifiedOutlineCount));
       target.append(go);seen++;
     }
     reportHint.textContent=seen?'Reported levels show the floor only, without a footprint highlight.':'These reported floors are shown for reference; no sealed floor action is available.';
   }).catch(()=>{if(paint===dstate.detailTicket&&dstate.row===row)reportHint.textContent='Reported floor links could not be verified.';});
 }
 if(!row.locations.length&&!onReport.size)loc.append(el('p',row.rejectedLocations||row.reported?.length?
   'No verified floor action is currently available.':'No verified floor. No plan action is available.','atlasTotalEmpty'));
 if(row.locations.length){
   loc.append(setAttrs(el('p','Checking documented locations…'),{role:'status'}));
   const b=viewer();
   Promise.all(row.locations.map(a=>accepted(b,a).catch(()=>false))).then(results=>{
     if(paint!==dstate.detailTicket||dstate.row!==row)return;
     loc.replaceChildren();
     if(!results.some(Boolean)){loc.append(el('p','No verified floor action is currently available.','atlasTotalEmpty'));return;}
     const dis=results.filter(x=>!x).length;
     if(dis)loc.append(el('p',dis+' location'+(dis===1?' is':'s are')+' unavailable to verify.'));
     loc.append(el('p','Choose a documented location. Drawing evidence is not tender compliance.'));{const by=new Map();for(const [i,a] of row.locations.entries()){if(results[i]&&a.kind==='footprint'){if(!by.has(a.level))by.set(a.level,[]);by.get(a.level).push(a.id);}}for(const [lv,ids] of by){if(ids.length<2)continue;const g=button('Show units · LVL '+lv+' ('+ids.length+')',()=>showUnits(lv,ids,'total',ids.length));g.dataset.totalUnits=String(lv);loc.append(g);}}
     const more=el('details','','atlasTotalLocations'),sum=el('summary','More · choose a location');more.append(sum);
     for(const [i,a] of row.locations.entries()){
       if(!results[i])continue;
       const item=el('div','','atlasTotalLocation');
       const text=el('div');text.append(el('strong','LVL '+a.level+' · '+a.label),
          el('small',a.kind==='footprint'?'Verified drawing footprint · '+a.evidence:'Documented floor only; no verified footprint · '+a.evidence),el('small','Placement reference: '+a.id));
       const go=button(a.kind==='footprint'?'Show unit':'Show floor',ev=>{if(a.kind==='footprint')showUnits(a.level,[a.id],'total',1);else launch(b,a,ev.currentTarget);});
       go.dataset.totalPick=String(a.level);go.dataset.totalKind=a.kind;go.dataset.totalLocationId=a.id;
       item.append(text,go);more.append(item);
     }
     loc.append(more);
   });
 }
 const grid=el('div','','atlasTotalCards');grid.append(req,shown);detailPanel.append(hdr,grid);focusHeading();
}
function launch(b,a,from){
 const ticket=++planTicket;
 planAbort?.abort();planAbort=new AbortController();
 activePlanButton?.removeAttribute('aria-busy');
 activePlanButton=from;activePlanButton?.setAttribute('aria-busy','true');
 status('Loading plan…');
 if(!b?.atlasPane?.pick||viewer()!==b){status('The same-page plan is unavailable in this viewer.');return;}
 const fresh=()=>ticket===planTicket&&viewer()===b;
 const target={level:a.level,id:a.id,placement:a.kind==='footprint'?'verified':'floor-only'};
 const options={signal:planAbort.signal};
 const operation=a.kind==='reported-floor'?showTenderFloor({rowId:a.rowId,level:a.level},options):pickTenderPlan(target,options);
 operation.then(result=>{
   if(!fresh())return;
   const name='LVL '+a.level;
   if(result.state==='superseded'){status('Plan selection changed before '+name+' finished loading.');return;}
   status(result.state!=='ready'?'Plan or highlight not available for '+name+'.':
     result.verified?name+' · verified footprint highlighted.':name+' · floor shown; no verified footprint.');
 }).catch(()=>{if(fresh())status('The requested plan could not be displayed.');})
 .finally(()=>{if(ticket===planTicket){activePlanButton?.removeAttribute('aria-busy');activePlanButton=null;}});
}
if(setup)document.addEventListener('click',e=>{
 const t=e.target instanceof Element?e.target.closest('#j3Toolbar #b3jReq,#j3Toolbar #b3jSearch'):null;
 if(t?.id==='b3jSearch'){closeDialog(false);return;}
 if(t&&dockOpen()){e.preventDefault();e.stopImmediatePropagation();closeDialog(true);return;}
 if(!t)return;
 e.preventDefault();e.stopImmediatePropagation();show(t);
},true);