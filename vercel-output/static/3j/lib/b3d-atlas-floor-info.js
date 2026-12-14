// Atlas public floor-info renderer. Read-only; paths and shapes are accepted only for the selected issue and floor.
import {assetUrl,fileSha,isSha,publicText,safePath,validId,validLevel} from './option3j-release.js';
import { announceUnits, showUnits } from './atlas-units-event.js';
import {readVerifiedAtlasEntries} from './atlas-verified-pack.js';
const NS='http://www.w3.org/2000/svg';
const NUM='[-+]?(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:e[-+]?[0-9]+)?';
const args=s=>{
  const re=new RegExp(NUM,'ig'), vals=String(s||'').match(re)?.map(Number)||[];
  return String(s||'').replace(re,'').replace(/[\s,]+/g,'')||!vals.every(Number.isFinite) ? null : vals;
};
const eq=(a,b)=>a[0]===b[0]&&a[1]===b[1];
const area=r=>r.reduce((s,a,i)=>{const b=r[(i+1)%r.length];return s+a[0]*b[1]-b[0]*a[1];},0)/2;
const identity=[1,0,0,1,0,0];
const mul=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],
  a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
function matrix(s){
  const re=/([A-Za-z]+)\s*\(([^()]*)\)/g, text=String(s||'');
  if(text.replace(re,'').replace(/[\s,]+/g,''))return null;
  let m=identity;
  for(const [_,op,aa] of text.matchAll(re)){
    const a=args(aa);if(!a)return null;const [x,y,z]=a;
    let b=null;
    if(op==='matrix'&&a.length===6)b=a;
    if(op==='translate'&&(a.length===1||a.length===2))b=[1,0,0,1,x,y||0];
    if(op==='scale'&&(a.length===1||a.length===2))b=[x,0,0,y??x,0,0];
    if(op==='rotate'&&(a.length===1||a.length===3)){
      const c=Math.cos(x*Math.PI/180),s=Math.sin(x*Math.PI/180);
      b=[c,s,-s,c,0,0];if(a.length===3)b=mul([1,0,0,1,y,z],mul(b,[1,0,0,1,-y,-z]));
    }
    if((op==='skewX'||op==='skewY')&&a.length===1){
      const t=Math.tan(x*Math.PI/180);b=op==='skewX'?[1,0,t,1,0,0]:[1,t,0,1,0,0];
    }
    if(!b)return null;
    m=mul(m,b);
  }
  return m;
}
function pathRings(d){
  const pat=new RegExp(NUM+'|[MLHVZmlhvz]','ig');
  if(!d||d.replace(pat,'').replace(/[\s,]+/g,''))return null;
  const tok=d.match(pat)||[], out=[];
  let p=[0,0], ring=null, cmd=null,i=0;
  function close(explicit){
    if(!ring||(!explicit&&!eq(ring[0],ring.at(-1))))return false;
    out.push(ring);p=ring[0];ring=null;return true;
  }
  while(i<tok.length){
    if(/^[a-z]$/i.test(tok[i]))cmd=tok[i++];
    if(!cmd)return null;
    const op=cmd.toUpperCase(), relative=cmd!==op;
    if(op==='Z'){if(!close(true))return null;cmd=null;continue;}
    const n=op==='H'||op==='V'?1:2;
    if(i+n>tok.length||tok.slice(i,i+n).some(v=>/^[a-z]$/i.test(v)))return null;
    const [x,y]=tok.slice(i,i+n).map(Number);i+=n;
    if(op==='M'&&ring&&!close(false))return null;
    p=op==='H'?[x+(relative?p[0]:0),p[1]]:op==='V'?[p[0],x+(relative?p[1]:0)]
      :[x+(relative?p[0]:0),y+(relative?p[1]:0)];
    if(op==='M'){ring=[p];cmd=relative?'l':'L';}
    else if(!ring)return null;
    else ring.push(p);
  }
  if(ring&&!close(false))return null;
  return out;
}
function ringsOf(el,root,reg){
  if(el.namespaceURI!==NS)return null;
  let rings;
  if(el.localName==='path')rings=pathRings(el.getAttribute('d'));
  else if(el.localName==='polygon'||el.localName==='polyline'){
    const a=args(el.getAttribute('points'));
    if(!a||a.length<6||a.length%2)return null;
    const r=[];for(let i=0;i<a.length;i+=2)r.push(a.slice(i,i+2));
    if(el.localName==='polyline'&&!eq(r[0],r.at(-1)))return null;
    rings=[r];
  }else if(el.localName==='rect'){
    const n=k=>{const s=el.getAttribute(k);return s==null?0:new RegExp('^'+NUM+'$','i').test(s)?Number(s):NaN;};
    const [x,y,w,h,rx,ry]=['x','y','width','height','rx','ry'].map(n);
    if(![x,y,w,h].every(Number.isFinite)||w<=0||h<=0||rx||ry||!Number.isFinite(rx+ry))return null;
    rings=[[[x,y],[x+w,y],[x+w,y+h],[x,y+h]]];
  }
  if(!rings?.length)return null;
  let m=identity, rule=null;
  for(let n=el;n;n=n.parentElement){
    if(n!==root&&n.localName==='svg')return null;
    if(n.getAttribute('visibility')==='hidden'||n.getAttribute('display')==='none')return null;
    if(n.localName==='defs'||n.localName==='clipPath'||n.localName==='mask'||n.hasAttribute('clip-path')||n.hasAttribute('mask'))return null;
    if(!rule)rule=(n.getAttribute('style')||'').match(/(?:^|;)\s*fill-rule\s*:\s*(evenodd|nonzero)\b/i)?.[1]||n.getAttribute('fill-rule');
    const b=matrix(n.getAttribute('transform'));if(!b)return null;m=mul(b,m);
    if(n===root)break;
  }
  const fix=r=>{
    const a=r.filter((p,i)=>i===0||!eq(p,r[i-1]));
    if(a.length>1&&eq(a[0],a.at(-1)))a.pop();
    return a.map(([x,y])=>[m[0]*x+m[2]*y+m[4]-reg.dxMm,m[1]*x+m[3]*y+m[5]-reg.dyMm]);
  };
  const corrected=rings.map(fix);
  if(corrected.some(r=>r.length<3||r.some(p=>!p.every(n=>Number.isFinite(n)&&Math.abs(n)<1e7))||Math.abs(area(r))<1))return null;
  return {rings:corrected,rule:rule==='evenodd'?'evenodd':'nonzero'};
}

function ringsFromData(e){
  const rings=e.rings.map(r=>Array.isArray(r)?r.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)):[]).map(r=>{const a=r.filter((p,i)=>i===0||!eq(p,r[i-1]));if(a.length>1&&eq(a[0],a.at(-1)))a.pop();return a;});
  if(!rings.length||rings.some(r=>r.length<3||r.some(p=>Math.abs(p[0])>=1e7||Math.abs(p[1])>=1e7)||Math.abs(area(r))<1))return null;
  return {rings,rule:e.rule==='evenodd'?'evenodd':'nonzero'};
}
const keep=new WeakMap();
const validCrop=r=>Number.isFinite(r?.dxMm)&&Number.isFinite(r?.dyMm);
export async function loadVerifiedFloor(release,model,level){
  if(!validLevel(level)||model?.releaseId!==release?.id)throw Error('Unmatched floor issue');
  if(!keep.has(model))keep.set(model,new Map());
  const cache=keep.get(model);
  if(cache.has(level))return cache.get(level);
  const task=(async()=>{
    const f=model.floors[level];
    if(!f||!safePath(f.file,'svg')||!isSha(f.sha256)||!isSha(f.sidecarSha256)||f.sidecar!==`data/3j-outlines/LVL-${level}.json`)throw Error('Unverified plan or sidecar');
    const entries=await readVerifiedAtlasEntries(release,model,level);
    if(!entries.length)return {level,rows:[],unsupported:0,issue:release.id};
    const response=await fetch(assetUrl(f.file),{mode:'same-origin',redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(12000)});
    if(!response.ok)throw Error('Plan not available');
    const bytes=await response.arrayBuffer();
    if(await fileSha(bytes)!==f.sha256)throw Error('Plan hash mismatch');
    const doc=new DOMParser().parseFromString(new TextDecoder().decode(bytes),'image/svg+xml'),root=doc.documentElement;
    if(root.namespaceURI!==NS||root.localName!=='svg'||doc.querySelector('parsererror'))throw Error('Invalid plan');
    const paths=new Set();
    let unsupported=0;
    const rows=[],used=new Set();
    for(const entry of entries){
      if(Array.isArray(entry?.rings)){
        const nm=publicText(entry.name),g=validId(entry.id)&&!used.has(entry.id)?ringsFromData(entry):null;
        if(g&&nm){used.add(entry.id);rows.push({id:entry.id,name:nm,department:publicText(entry.department),geometry:g});}else unsupported++;
        continue;
      }
      if(!validId(entry?.id)||used.has(entry.id)||!Array.isArray(entry.at)||!entry.at.length||entry.at.length>30||
        !entry.at.every(n=>Number.isInteger(n)&&n>=0&&n<=25000)||paths.has(entry.at.join('.')))continue;
      let shape=root;
      for(const i of entry.at)shape=shape?.children[i];
      const name=publicText(entry.name);
      if(!shape||!name)continue;
      used.add(entry.id);paths.add(entry.at.join('.'));
      const geometry=validCrop(f.registration)?ringsOf(shape,root,f.registration):null;
      if(!geometry)unsupported++;
      rows.push({id:entry.id,name,department:publicText(entry.department),geometry});
    }
    return {level,rows,unsupported,issue:release.id,rejected:entries.length-rows.length};
  })();
  cache.set(level,task);if(cache.size>4)cache.delete(cache.keys().next().value);
  task.catch(()=>{if(cache.get(level)===task)cache.delete(level);});
  return task;
}

const node=(tag,text,cls)=>{
  const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;
};
function styles(){
  if(document.getElementById('atlasFloorInfoStyle'))return;
  const css=node('link');css.id='atlasFloorInfoStyle';css.rel='stylesheet';css.href=assetUrl('assets/atlas-floor-info.css').href;
  document.head.append(css);
}
export function renderVerifiedList(host,result,{onPick,selected=null}={}){
  styles();
  const l=result?.level, enable=typeof onPick==='function';
  host.classList.add('atlasVerifiedBlocks');
  host.setAttribute('aria-label',validLevel(l)?'Verified drawing blocks on LVL '+l:'Verified drawing blocks');
  host.replaceChildren(node('h2',validLevel(l)?'LVL '+l+' · Drawing blocks':'Drawing blocks'));
  if(!result||result.status==='loading'){host.append(node('p',result?'Verifying drawing blocks…':'Select a floor to see its drawing blocks.'));return null;}
  if(result.status==='unavailable'){host.append(node('p','The drawing blocks could not be verified for this issue. No outlines are shown.'));return null;}
  host.append(node('p','Verified drawing footprints are not a tender compliance check.'+(enable?' 3D block heights are schematic, not measured.':''),'atlasBlockNote'));
  const rows=result.rows||[];
  if(!rows.length){host.append(node('p','No verified drawing blocks are published for this floor.'));return null;}
  if(result.unsupported||result.rejected)host.append(node('p','Some entries have no displayable outline. No substitute geometry is shown.'));
  host.append(node('p',rows.length+' verified '+(rows.length===1?'block':'blocks'),'atlasBlockCount'));
  const list=node('ul',null,'atlasBlockList'), controls=new Map();
  for(const row of rows){
    const item=node('li'), action=node(enable&&row.geometry?'button':'div',null,'atlasBlockRow');
    if(action.tagName==='BUTTON'){
      action.type='button';action.dataset.atlasBlock=row.id;
      action.addEventListener('click',()=>onPick(row.id));controls.set(row.id,action);
    }
    action.append(node('strong',row.name));
    const subtitle=[row.department,'Drawing footprint verified',enable&&!row.geometry?'3D outline unavailable':null].filter(Boolean).join(' · ');
    action.append(node('small',subtitle));item.append(action);list.append(item);
  }
  host.append(list);
  const highlight=id=>{for(const [k,v] of controls)v.setAttribute('aria-pressed',String(id===k));};
  highlight(selected);return {highlight};
}

function inRing([x,y],p){
  let yes=false;for(let i=0,j=p.length-1;i<p.length;j=i++){
    const a=p[i],b=p[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])yes=!yes;
  }return yes;
}
function shapesFor(T,{rings,rule}){
  const nodes=rings.map(r=>({r,a:area(r),parent:null,shape:null}));
  const path=(Type,r)=>new T[Type](r.map(([x,y])=>new T.Vector2(x,y)));
  const shapes=[];
  for(const n of nodes){
    n.parent=nodes.filter(o=>Math.abs(o.a)>Math.abs(n.a)&&inRing(n.r[0],o.r)).sort((a,b)=>Math.abs(a.a)-Math.abs(b.a))[0]||null;
    let outside=0;for(let p=n.parent;p;p=p.parent)outside+=rule==='evenodd'?1:Math.sign(p.a);
    const inside=outside+(rule==='evenodd'?1:Math.sign(n.a));
    n.enter=rule==='evenodd'?outside%2===0:!outside&&!!inside;
    n.exit=rule==='evenodd'?!n.enter:!!outside&&!inside;
    if(n.enter){n.shape=path('Shape',n.r);shapes.push(n.shape);}
  }
  for(const n of nodes)if(n.exit){
    let parent=n.parent;while(parent&&!parent.shape)parent=parent.parent;
    if(parent)parent.shape.holes.push(path('Path',n.r));
  }
  return shapes;
}

export function mountAtlasFloorInfo(B){
  if(B.atlasFloorInfo||!B.client||B.rev!=='opt3jfinal'||!B.client3j||!B.THREE)return;
  const container=document.getElementById('fpBody');if(!container)return;
  const {release,model}=B.client3j, T=B.THREE, host=node('section');host.id='atlasFloorInfo';
  container.prepend(host); styles();document.documentElement.dataset.atlasFloorInfo='1';
  const stage=document.querySelector('#stage .hud');
  let chip=null, cap=null, title=null;
  if(stage){
    const css=node('link');css.rel='stylesheet';css.href=assetUrl('assets/atlas-plan-labels.css').href;document.head.append(css);
    chip=node('div',null,'chipbox atlasSelectedPlanLabel');chip.hidden=true;chip.setAttribute('role','status');
    cap=node('small');title=node('strong');chip.append(cap,title);stage.prepend(chip);
  }
  let revision=0,key=null,level=null,group=null,selected=null,list=null,result=null;
  function showSelectedPlanName(){
    if(!chip)return;
    const row=selected&&result?.rows.find(x=>x.id===selected&&x.geometry);
    const show=Boolean(row&&B.selected===level&&B.floors.get(level)?.group.visible);
    chip.hidden=!show;
    if(!show){cap.textContent='';title.textContent='';return;}
    const meta='LVL '+level+' · Selected drawing footprint';
    if(cap.textContent!==meta)cap.textContent=meta;
    if(title.textContent!==row.name)title.textContent=row.name;
  }
  const items=new Map();
  // Rendering depth is purely schematic. It is not a recorded room height or volume.
  const displayDepth=420;
  const neutral=0xA66D45, chosen=0xB36520;
  function remove(){
    group?.removeFromParent();
    for(const obj of items.values())obj.traverse(o=>{o.geometry?.dispose();o.material?.dispose();});
    group=null;items.clear();selected=null;list=null;showSelectedPlanName();B.requestRender();
  }
  function pick(id,toggle=true){
    if(id!==null&&!items.has(id))return false;
    selected=toggle&&selected===id?null:id;
    for(const [k,o] of items){
      const on=k===selected;
      const mesh=o.children[0],line=o.children[1];
      mesh.material.color.setHex(on?chosen:neutral);mesh.material.opacity=on ? .7 : .24;
      line.material.color.setHex(on?0x63320C:0x573D31);line.material.opacity=on ? 1 : .65;
      mesh.renderOrder=on?8:6;line.renderOrder=on?9:7;
    }
    list?.highlight(selected);showSelectedPlanName();
    B.requestRender();return selected===id&&id!==null;
  }
  function mount(result){
    const f=B.floors.get(result.level);if(!f)return;
    group=new T.Group();group.name='atlas-verified-floor-blocks';group.position.z=f.slabMm+48;
    f.group.add(group);
    for(const row of result.rows){
      if(!row.geometry)continue;
      const shapes=shapesFor(T,row.geometry);if(!shapes.length)continue;
      const rect=new T.ExtrudeGeometry(shapes,{depth:displayDepth,bevelEnabled:false,steps:1,curveSegments:1});
      const fill=new T.Mesh(rect,new T.MeshBasicMaterial({color:neutral,transparent:true,opacity:.24,depthWrite:false,side:T.DoubleSide}));
      const line=new T.LineSegments(new T.EdgesGeometry(rect),new T.LineBasicMaterial({color:0x573D31,transparent:true,opacity:.65,depthWrite:false}));
      fill.renderOrder=6;line.renderOrder=7;const obj=new T.Group();obj.name='atlas-verified-footprint';obj.userData.blockId=row.id;obj.add(fill,line);
      items.set(row.id,obj);group.add(obj);
    }
    list=renderVerifiedList(host,result,{onPick:id=>{const r=pick(id);if(r)announceUnits(result.level,[id],'plan');return r;}});
    B.requestRender();
  }
  function sync(){
    const l=B.selected,match=B.rev==='opt3jfinal'&&(!B.urlState.get('issue')||B.urlState.get('issue')===release.id);
    const next=match&&validLevel(l)?String(l):l==null?null:'unmatched';
    if(next===key){
      if(group){
        const f=B.floors.get(level);if(f){group.position.z=f.slabMm+48;group.visible=f.group.visible;}
      } showSelectedPlanName();return;
    }
    key=next;level=l;result=null;const ticket=++revision;remove();
    if(next==null){renderVerifiedList(host,null);return;}
    if(next==='unmatched'){renderVerifiedList(host,{level:l,status:'unavailable'});return;}
    renderVerifiedList(host,{level:l,status:'loading'});
    loadVerifiedFloor(release,model,l).then(r=>{
      if(ticket!==revision)return;result=r;mount(r);
    }).catch(()=>{
      if(ticket===revision)renderVerifiedList(host,{level:l,status:'unavailable'});
    });
  }
  B.atlasFloorInfo={
    state:()=>({floor:level,rows:result?.rows.length||0,blocks:items.size,selected,issue:release.id}),
    select:pick, clear:()=>pick(null,false),
    many(ids){
      const want=new Set(ids),box=new T.Box3();let n=0;selected=null;
      if(group)group.updateWorldMatrix(true,true);
      for(const [k,o] of items){
        const on=want.has(k),mesh=o.children[0],line=o.children[1];
        mesh.material.color.setHex(on?chosen:neutral);mesh.material.opacity=on?.7:.07;
        line.material.color.setHex(on?0x63320C:0x573D31);line.material.opacity=on?1:.2;
        mesh.renderOrder=on?8:6;line.renderOrder=on?9:7;
        if(on){n++;box.expandByObject(o);}
      }
      list?.highlight(null);showSelectedPlanName();B.requestRender();
      return {count:n,box};
    },
    async focus(id,isCurrent=()=>true){
      const l=B.selected;
      if(!validLevel(l)||!validId(id))return false;
      const checked=await loadVerifiedFloor(release,model,l);
      if(B.selected!==l||level!==l||!isCurrent()||!checked.rows.some(row=>row.id===id))return false;
      return pick(id,false);
    },
  };
  for(const name of ['state','select','visibility','revision'])B.on(name,sync);
  key='not-started';sync();
}
