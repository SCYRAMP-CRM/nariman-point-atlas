import {category, executiveGroup, decorateDrawer} from './atlas-requirements-ui.js';
import {readRelease, readIndex, readModel, validId, validLevel, publicText, tidy, safePath, isSha, fileSha, releaseNote, assetUrl} from './option3j-release.js';
import {readVerifiedMembership} from './atlas-verified-pack.js';
import {isFloorHeight, departmentTable} from './atlas-req-labels.js';
import {mountPickUi} from './atlas-pick-ui.js';
import {mountGradeTree} from './atlas-grade-tree.js';
const REV='opt3jfinal';
const $=id=>document.getElementById(id);
const norm=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9-]+/g,' ').trim();
const floorName=l=>l == null ? 'Building-wide' : l < 0 ? 'LVL ' + l + ' · Basement ' + -l : 'LVL ' + l;
const missing='This floor is shown. No matching outline was verified for this result.';
const kindName={floor:'Floor',requirement:'Requirement',room:'Room',amenity:'Amenity',department:'Department','tender-item':'Tender reference'};
const unit=n=>new Intl.NumberFormat('en-IN',{maximumFractionDigits:1}).format(n);
const readFor=b=>Promise.resolve(b.client3j?.release || b.view3j?.release || readRelease());
const el=(tag,name,txt)=>{const e=document.createElement(tag);if(name)e.className=name;if(txt)e.textContent=txt;return e;};
const vals=v=>Array.isArray(v)?v:[];
const lv=v=>v !== null && v !== '' && /^-?\d+$/.test(String(v)) && validLevel(+v) ? +v : null;

// One row per audited item and floor; don't collapse unlike requirements or multi-floor placements.
function normalize(j) {
  const depts=departmentTable(j.rows);
  return j.rows.flatMap((r,i)=>{
    if(!r || typeof r!=='object')return [];
    if(isFloorHeight(r))return [];   // floor / floor-to-floor / ceiling / clear height schedule rows are not requirements here
    const name=publicText(r.name || r.label || r.title || r.item);
    if(!name)return [];
    const id=[r.id,r.key,r.rowId].find(validId) || 'reference-'+i;
    const de=publicText(typeof r.department==='string' ? r.department : (r.department?.name || r.dept?.name || r.dept));
    const levels=vals(r.levels || r.lvls || r.floors).map(v=>lv(v?.lvl ?? v));
    const one=lv(r.lvl ?? r.floor ?? r.level);
    const ids=[r.requirementId,r.reqId,r.requirement,r.req].filter(validId);
    const kind=Object.hasOwn(kindName,r.kind || r.type) ? r.kind || r.type : 'requirement';
    return [...new Set(one!=null ? [one] : levels.length ? levels.filter(l=>l!=null) : [null])].map(lvl=>{
      const floor=floorName(lvl), extra=publicText(r.departmentAcronym || r.acronym || r.deptCode), aliases=vals(r.aliases).map(x=>publicText(x)).filter(Boolean);
      const area=Number(r.tenderSqFt ?? r.requiredSqFt ?? r.areaSqFt ?? r.sizeSqFt), page=Number(r.page ?? r.tenderPage);
      // Full names are display only. The stored name, department text and every shorthand stay searchable.
      const label=depts.title(name,de), deptLabel=depts.full(de);
      const search=norm([name,label,de,deptLabel,...depts.terms(de),extra,...aliases,...ids,id,floor,lvl!=null?'level '+lvl+' floor '+lvl:'',lvl<0?'B'+-lvl:'',kindName[kind]].join(' '));
      return {id,name,label,dept:de,deptLabel,lvl,kind,area:area>0&&Number.isFinite(area)?area:null,page:Number.isInteger(page)&&page>0?page:null,req:ids[0],search,r};
    });
  });
}
const normalized = new WeakMap();
const rowsOf=j=>normalized.get(j)||(normalized.set(j,normalize(j)),normalized.get(j));
async function getIndex(B) { const release=await readFor(B); return {release,index:await readIndex(release)}; }

// Never approximate by label similarity, numerical proximity or floor-level allocation.
// Only audited evidence bound to this release, floor, issued asset and explicit identifiers.
export async function focus3j(B,target,lvl,file,bytes,rooms) {
  if(!validId(target) || !validLevel(lvl))return {indices:[],message:missing};
  const {release,index}=await getIndex(B);
  if(index.releaseId!==release.id && index.release?.id!==release.id)return {indices:[],message:missing};
  const hits=rowsOf(index).filter(r=>r.id===target && r.lvl===lvl);
  if(hits.length!==1)return {indices:[],message:missing};
  const row=hits[0], o=row.r.outline || row.r.match;
  const none={indices:[], message:row.name+' · '+missing};
  if (!o || o.verified!==true || !safePath(o.file,'svg') || assetUrl(o.file).pathname!==file || !isSha(o.sha256)) return none;
  if (await fileSha(bytes)!==o.sha256) return none;
  const key=o.key || o.req || o.requirementId, label=o.label || o.name;
  if (typeof key!=='string' || !key || key.length>160) return none;
  const indices=rooms.flatMap((r,i) => r.req===key && (!label || tidy(r.name).toUpperCase()===tidy(label).toUpperCase()) ? [i] : []);
  if (!indices.length || (o.count != null ? +o.count!==indices.length : indices.length!==1)) return none;
  return {indices,message:row.name+' · '+(indices.length===1?'Matching outline highlighted.':indices.length+' matching outlines highlighted.')};
}

export const STYLE=`
  .j3tools{display:none}
  html.j3active .j3tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:9px 12px;border-top:1px solid var(--line);background:var(--card2)}
  .j3tools [hidden]{display:none!important}
  html.j3active .views #bFl,html.j3active .views .revpick,html.j3active .views #bGrow,html.j3active .views #bOsp,html.j3active .views #bCut,html.j3active .views [data-sel]{display:none!important}
  html.j3active .views{right:104px}
  html.j3active #finhud,html.j3active #o3hud{display:none!important}
  .j3status{display:flex;gap:7px;align-items:center;margin-inline-end:auto;min-width:0}
  .j3status b{color:var(--brick);font-weight:700;font-size:15px}
  .j3status small{color:var(--ink2);font-weight:600;background:var(--bg);padding:2px 8px;border-radius:999px;white-space:nowrap}
  .j3tools .btn{min-height:42px}
  .j3landing{display:flex;flex-wrap:wrap;gap:10px;align-items:center;padding:12px 0}
  .j3landing .button{min-height:44px}
  .j3reading{font-size:12px;color:var(--ink2)}
  .j3tools .j3main{color:white;background:var(--brick);border-color:var(--brick)}
  .j3tools .j3main:hover{background:#7C2019}
  .j3tools .btn:focus-visible,.j3dialog :focus-visible{outline:2px solid #825000;outline-offset:2px}
  .j3dialog{border:1px solid var(--line);background:var(--card2);color:var(--ink);border-radius:16px;padding:0;width:min(900px,calc(100vw - 28px));max-width:none;max-height:86dvh;box-shadow:0 16px 54px #2e2a2444}
  .j3dialog::backdrop{background:#2e2a2470}
  .j3dialog[open]{display:flex;flex-direction:column}
  .j3head{display:flex;justify-content:space-between;align-items:start;gap:10px;padding:17px 19px 10px}
  .j3head h2{font-size:clamp(18px,3vw,24px);line-height:1.15;margin:3px 0;color:var(--ink)}
  .j3head p{font-size:13px;margin:4px 0;color:var(--ink2)}
  .j3head .up{color:var(--brick);font-size:11px;letter-spacing:1px;text-transform:uppercase;font-weight:700}
  .j3filters{display:grid;grid-template-columns:minmax(0,2fr) repeat(3,minmax(0,1fr));gap:8px;padding:0 19px 12px;border-bottom:1px solid var(--line)}
  .j3filters label{display:grid;gap:3px;font-size:11px;font-weight:700}
  .j3filters input,.j3filters select{font:inherit;font-size:16px;background:#fffdf8;color:var(--ink);border:1px solid #c6bca6;border-radius:6px;width:100%;min-width:0;min-height:43px;padding:6px 8px}
  .j3count{margin:0;padding:8px 19px;background:var(--card);color:var(--ink2);font-size:12px}
  .j3results{overflow:auto;overscroll-behavior:contain;padding:0 19px 12px;min-height:90px}
  .j3results h3{font-size:13px;margin:13px 0 3px;color:var(--brick)}
  .j3results ul{list-style:none;margin:0;padding:0}
  .j3results li{border-bottom:1px solid var(--line)}
  .j3results li>a,.j3results li>div{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 6px;min-height:45px;text-decoration:none;color:inherit}
  .j3results li>a:hover{background:var(--bg)}
  .j3results li>a small,.j3results li>div small{display:block;margin-top:2px;color:var(--ink2);font-size:12px}
  .j3results li>b,.j3results .j3open{color:var(--brick);font-size:12px;font-weight:700;white-space:nowrap}
  .j3more{margin-top:12px}
  @media(max-width:650px){.j3tools{gap:5px!important}.j3tools .btn{padding:6px 9px}.j3status{width:100%}.j3dialog{width:min(calc(100vw - 12px),900px);max-height:90dvh}.j3head,.j3results,.j3count{padding-left:12px;padding-right:12px}.j3filters{grid-template-columns:1fr 1fr;padding-left:12px;padding-right:12px}.j3query{grid-column:1/-1}.j3results li>a small{line-height:1.3}}
`;

export function directoryHref(release,row,client) {
  const dest = new URL(client?release.viewer:'/building-3d.html',location.origin+'/');
  const h = new URLSearchParams({r:REV,f:String(row.lvl),fo:'isolate','x.plan':'1'});
  h.set('x.issue',release.id);
  if (client) h.set('client','1');
  if (row.kind!=='floor') h.set('x.req',row.id);
  dest.hash=h.toString();
  return dest.pathname+dest.hash;
}

// Native dialog: Tab cycling, Escape, no click/shortcut leakage to the scene.
// Landing integration can call mountDirectory() with its own Search and Requirements buttons.
export function mountDirectory({release, client=true, source=()=>readIndex(release), onPick, onClose, host, strip, stage, onLayout}) {
  let rows=[], loaded=false, pending, byFloor=true, visible=90, opener=null, mode='requirements', issue=false;
  const d=el(host?'aside':'dialog',host?'j3dialog atlasRequirementDrawer':'j3dialog');
  if(host)d.hidden=true;
  d.id='j3Directory'; d.setAttribute('aria-labelledby','j3DirTitle');
  d.innerHTML=`<div class="j3head"><div><span class="up">Option 3J</span><h2 id="j3DirTitle">Requirements</h2><p>Browse by floor or department. Open a result to see its plan.</p><p class="j3reading"></p></div><button class="btn" type="button" data-close aria-label="Close directory">Close</button></div>
    <div class="j3filters"><label class="j3query">Search<input type="search" placeholder="Room, department, floor or requirement ID" autocomplete="off"></label><label>Floor<select data-floor aria-label="Filter by floor"></select></label><label>Department<select data-dept aria-label="Filter by department"></select></label><label>Group by<select data-group aria-label="Group results"><option value="floor">Floor</option><option value="department">Department</option></select></label></div>
    <p class="j3count" role="status" aria-live="polite"></p><div class="j3results"></div>`;
  (host||document.body).appendChild(d);
  if(host)d.querySelector('.up').remove();else d.querySelector('.up').textContent=release.label;
  d.querySelector('.j3reading').textContent=releaseNote(release);
  const Q=d.querySelector('input'), F=d.querySelector('[data-floor]'), D=d.querySelector('[data-dept]'), G=d.querySelector('[data-group]'), R=d.querySelector('.j3results'), T=d.querySelector('.j3count'), close=d.querySelector('[data-close]');
  let selectedCategory=0, searchCategory=-1, searchValue="", activeRow=null;   // Total: one of the five tabs; Search: All (-1) by default
  const scrollByMode=new Map();
  // Pick seam (lib/atlas-pick-ui.js): selected-requirement strip, "Loading plan…" and the one existing pick path.
  // Any renderer (flat results, a Grades hierarchy, ...) selects a row by calling pickUi.activate(row,button).
  const pickUi=host?mountPickUi({drawer:d,strip,stage,onLayout,onPick,getRows:()=>rows,loadMembership:()=>readModel(release).then(m=>readVerifiedMembership(release,m)),floorName,setActiveRow:v=>{activeRow=v;}}):null;
  const drawer=host?decorateDrawer(d,index=>{if(mode==='search')searchCategory=index;else selectedCategory=index;render(true);},pickUi.tracked):null;
  // Search Requirements = the categorized browser with "All" (default) in front of the five category tabs. Total shows the five only.
  const allTab=host?document.createElement('button'):null;
  if(allTab){allTab.type='button';allTab.className='btn';allTab.textContent='All';allTab.dataset.atlasCategory='all';allTab.addEventListener('click',()=>{searchCategory=-1;render(true);});d.querySelector('.atlasBrowse').prepend(allTab);}
  pickUi?.attach(drawer);
  // Search -> Grades hierarchy (lib/atlas-grade-tree.js): List = the flat results below, unchanged; View by Department / View by Grade.
  const gradeUi=host?mountGradeTree({host:R,count:T,after:d.querySelector('.atlasBrowse'),release,getRows:()=>rows,floorName,activate:(row,button)=>pickUi.activate(row,button),isActive:key=>activeRow===key,onChange:reset=>render(reset)}):null;
  const opts=(s,first,list)=>s.replaceChildren(new Option(first,''),...list.map(([k,t])=>new Option(t,k)));
  opts(F,'All floors',Array.from({length:63},(_,i)=>[String(59-i),floorName(59-i)]).concat([['none','Building-wide']]));
  opts(D,'All departments',[]);
  function render(reset=false) {
    if(!loaded){ T.textContent=issue?'The requirements list could not be loaded. Close and reopen to try again.':'Loading the requirements list…'; return;}
    if (reset) { visible=90; R.scrollTop=0; }
    byFloor=G.value==='floor';const cat=mode==='search'?searchCategory:selectedCategory;
    const query=norm(Q.value), tokens=query.split(' ').filter(Boolean);
    const gradeTab=!!gradeUi&&mode==='search'&&cat===0;
    gradeUi?.sync(gradeTab);
    if(gradeTab&&gradeUi.view!=='list'){
      gradeUi.render({tokens,floor:F.value,dept:D.value});
      if(drawer){drawer.showTabs(true,cat);allTab.hidden=false;allTab.setAttribute('aria-pressed','false');}
      return;
    }
    const match=rows.filter(r=>(host ? (cat<0||category(r)===cat) : mode==='search'||r.kind!=='floor'||query) &&
      (!F.value || F.value===(r.lvl==null?'none':String(r.lvl))) && (!D.value || r.dept===D.value) && tokens.every(t=>r.search.includes(t)));
    const group=r=>host&&cat===3?executiveGroup(r):byFloor?floorName(r.lvl):r.deptLabel||'Shared / building-wide';
    match.sort((a,b)=>(byFloor&&!(host&&cat===3)?(b.lvl??-100)-(a.lvl??-100):group(a).localeCompare(group(b),'en')||(b.lvl??-100)-(a.lvl??-100)) || a.name.localeCompare(b.name,'en'));
    T.textContent=match.length ? unit(match.length)+' result'+(match.length===1?'':'s')+(match.length>visible?' · showing '+unit(visible):'') : 'No results. Try another search or clear a filter.';
    if(drawer){drawer.showTabs(true,cat);allTab.hidden=mode!=='search';allTab.setAttribute('aria-pressed',String(mode==='search'&&searchCategory<0));}
    const locations=new Map(), ambiguous=new Set();
    const placementKey=r=>r.req&&r.kind!=="floor"?JSON.stringify([r.kind,r.req,norm(r.name)]):r.id;
    for(const row of match){
      if(row.lvl==null)continue;
      const key=placementKey(row),bucket=locations.get(key)||new Map();
      if(bucket.has(row.lvl)&&bucket.get(row.lvl).id!==row.id)ambiguous.add(key);
      if(!bucket.has(row.lvl))bucket.set(row.lvl,row);
      locations.set(key,bucket);
    }
    const placed=new Set();
    const frag=document.createDocumentFragment(); let prev='', list;
    for (const r of match.slice(0,visible)) {
      const key=placementKey(r);
      const placements=host&&r.lvl!=null&&!ambiguous.has(key)?locations.get(key):null;
      if(placements?.size>1&&placed.has(key))continue;
      if(placements?.size>1)placed.add(key);
      const g=group(r);
      if (g!==prev) { frag.append(el('h3','',g)); list=el('ul'); frag.append(list); prev=g; }
      const li=el('li'), copy=el('span');
      if(host){
        copy.append(el('strong','',r.label));
        copy.append(el('small','',[kindName[r.kind],r.deptLabel,r.req,r.area==null?null:'Required '+unit(r.area)+' sq ft',r.page==null?null:'p. '+unit(r.page)].filter(Boolean).join(' · ')));
        const action=(row,label)=>{
          const button=el('button','atlasResult',label);button.type='button';
          button.dataset.atlasRow=row.id+':'+row.lvl;button.dataset.floor=String(row.lvl);
          if(activeRow===button.dataset.atlasRow)button.setAttribute('aria-current','true');
          button.addEventListener('click',()=>pickUi.activate(row,button));
          return button;
        };
        if(placements?.size>1){
          li.append(copy);const choices=el('ul','atlasPlacements');choices.setAttribute('aria-label','Known floor placements');
          for(const row of placements.values()){const item=el('li');item.append(action(row,floorName(row.lvl)));choices.append(item);}
          li.append(choices);
        } else if(r.lvl!=null){
          const button=action(r);button.append(copy,el('span','j3open',floorName(r.lvl)));li.append(button);
        } else {const fixed=el('div');fixed.append(copy,el('small','','No verified floor placement'));li.append(fixed);}
        list.append(li);continue;
      }
      const a=el(r.lvl==null?'div':'a');
      if(r.lvl!=null) {
        a.href=directoryHref(release,r,client);
        a.addEventListener('click',ev=>{
          if(!onPick||ev.button!==0||ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey)return;
          ev.preventDefault(); onPick(r);
        });
      }
      copy.append(el('strong','',r.label));
      copy.append(el('small','',[kindName[r.kind],byFloor?r.deptLabel:floorName(r.lvl),r.req,
        r.area==null?null:'Required '+unit(r.area)+' sq ft',r.page==null?null:'p. '+r.page].filter(Boolean).join(' · ')));
      a.append(copy); if(r.lvl!=null)a.append(el('span','j3open','Open plan →'));
      li.append(a); list.append(li);
    }
    if (match.length>visible) { const more=el('button','btn j3more','Show more');more.type='button';more.addEventListener('click',()=>{const i=visible;visible+=90;render();R.querySelectorAll('li')[i]?.querySelector('a')?.focus({preventScroll:true});});frag.append(more); }
    R.replaceChildren(frag);
  }
  const load=()=>pending || (pending=source().then(j=>{
    rows=rowsOf(j);
    const occupied=new Set(rows.filter(r=>r.kind==='floor').map(r=>r.lvl));
    for(let l=-3;l<=59;l++)if(!occupied.has(l)){
      const name=floorName(l); rows=rows.concat({id:'floor-'+l,name,lvl:l,kind:'floor',dept:'',search:norm(name+' level '+l+' floor '+l+(l<0?' B'+-l:''))});
    }
    const deptText=new Map(rows.filter(r=>r.dept).map(r=>[r.dept,r.deptLabel||r.dept]));
    opts(D,'All departments',[...deptText].sort((a,b)=>a[1].localeCompare(b[1],'en')));
    loaded=true; render();
  }).catch(()=>{issue=true;pending=null;render();}));
  function show(m='requirements',from) {
    if(from)opener=from;
    if(host){
      const changed=m!==mode;
      if(changed){scrollByMode.set(mode,R.scrollTop);if(mode==='search')searchValue=Q.value;}
      mode=m;
      if(changed)Q.value=mode==='search'?searchValue:'';
      d.querySelector('h2').textContent=mode==='search'?'Search Requirements':'Total Requirements';
      d.hidden=false;document.body.classList.add('atlasDrawerOpen');
      if(changed||!loaded)render(false);
      if(changed)R.scrollTop=scrollByMode.get(mode)||0;
      if(!loaded)load();
      (mode==='search'?Q:close).focus({preventScroll:true});
      return;
    }
    const changed=m!==mode;mode=m; d.querySelector('h2').textContent=mode==='search'?'Search '+release.label:'Requirements';
    if(!d.open){d.showModal(); (mode==='search'?Q:close).focus({preventScroll:true});}
    else if(changed && mode==='search')Q.focus();
    render(changed); load();
  }
  function hide(restore=true) {if(host){d.hidden=true;document.body.classList.remove('atlasDrawerOpen');}else if(d.open)d.close(); if(restore&&opener?.isConnected)opener.focus({preventScroll:true});}
  close.addEventListener('click',()=>onClose?onClose():hide());
  d.addEventListener('cancel',e=>{e.preventDefault(); onClose?onClose():hide();});
  d.addEventListener('click',e=>{if(e.target===d){const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose?onClose():hide();}});
  d.addEventListener('keydown',e=>{e.stopPropagation();if(host&&e.key==='Escape'){e.preventDefault();onClose?onClose():hide();}});
  Q.addEventListener('input',()=>render(true));
  for(const a of [F,D,G])a.addEventListener('change',()=>render(true));
  return {show,hide,dialog:d,focus:()=>Q.focus(),syncFloor:l=>pickUi?.syncFloor(l)};
}
export function addDirectoryStyles() {
  if ($('j3Style') || document.documentElement.dataset.option3jStandalone==='1')return;
  const st=el('style');st.id='j3Style';st.textContent=STYLE;document.head.append(st);
}

export function install3j(B) {
  if ($('j3Toolbar')) return;
  addDirectoryStyles();
  const h=el('nav','j3tools');h.id='j3Toolbar';h.setAttribute('aria-label','Option 3J tools');
  h.innerHTML=`<div class="j3status"><small id="j3Active" role="status">All floors</small><small id="j3Edition" hidden></small></div>
    <button class="btn" id="b3jSearch" type="button" aria-controls="j3Directory" aria-expanded="false">Search Requirements</button>
    <button class="btn j3main" id="b3jReq" type="button" aria-controls="j3Directory" aria-expanded="false">Total Requirements</button>
    <button class="btn" id="b3jFloors" type="button" aria-controls="flpanel">Floors</button>`;
  document.querySelector('.topbar').append(h);
  let dir, pending, opener, mode=null, serial=0;
  const active=()=>B.rev===REV;
  function controls(){
    $('b3jSearch').setAttribute('aria-expanded',String(mode==='search'));
    $('b3jReq').setAttribute('aria-expanded',String(mode==='requirements'));
  }
  function close(){serial++;mode=null;dir?.hide();controls();B._relayout?.();}
  document.addEventListener('atlas:close-search',()=>{if(mode!==null)close();});
  async function open(m,event){
    if(mode===m){close();return;}
    const ticket=++serial;mode=m;opener=event?.currentTarget;controls();
    try {
      pending ||= readFor(B).then(release=>mountDirectory({release,client:B.client,host:document.querySelector(".layout"),strip:document.querySelector(".topbar"),stage:document.getElementById("stage"),onLayout:()=>B._relayout?.(),
        onClose:close,onPick:row=>row.unitIds&&row.unitIds.length?B.atlasPane.pick(row.lvl,row.unitIds,{source:'search',plan:true,mode:'units',expected:row.expected}):row.unitIds&&row.expected?B.atlasPane.pick(row.lvl,null,{source:'search',plan:true,mode:'units',expected:row.expected}):B.atlasPane.pick(row.lvl,row.kind==="floor"?null:row.id,{source:'search',plan:!!row.showOnPlan})}));
      dir=await pending;
      if(ticket!==serial)return;
      dir.show(mode,opener);B._relayout?.();
    } catch {pending=null;close();$('j3Active').textContent='Requirements unavailable';}
  }
  function sync(){
    document.documentElement.classList.toggle('j3active',active());
    $('j3Active').textContent=B.selected==null?'All floors':floorName(B.selected);
    $('b3jFloors').setAttribute('aria-expanded',String(!!B.sidebar0?.isOpen()));
    dir?.syncFloor?.(B.selected);
  }
  $('b3jSearch').onclick=e=>{void open('search',e);};
  $('b3jReq').onclick=e=>{void open('requirements',e);};
  $('b3jFloors').onclick=()=>{if(mode)close();$('bFl').click();sync();};
  $('flClose').addEventListener('click',sync);
  for(const event of ['state','revision','select']) B.on(event,sync);
  B._setOptions?.(false);
  readFor(B).then(r=>{$('j3Edition').hidden=false;$('j3Edition').textContent=r.mode==='preview'?'Preview':'Reviewed';}).catch(()=>{});
  sync();
}
