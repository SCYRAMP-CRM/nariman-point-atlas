import {assetUrl,isSha,readIndex,safePath,validId,validLevel} from './option3j-release.js';
import {loadVerifiedFloor} from './b3d-atlas-floor-info.js';
import {readTenderFloorLinks,tenderFloorPin} from './atlas-tender-floor-evidence.js';

const active=new WeakMap();
const DEADLINE_MS=18000;
const reduce=v=>v===undefined?null:v;
const modelOf=B=>B?.client3j?.model;

function issuedLevel(row){
  const a=[row.floor,row.lvl,row.level].filter(x=>x!==undefined&&x!==null);
  return a.length&&validLevel(a[0])&&a.every(x=>x===a[0])?a[0]:null;
}
function abortable(p,signal){
  if(signal.aborted)return Promise.reject(signal.reason);
  return new Promise((ok,fail)=>{
    const stop=()=>fail(signal.reason);
    signal.addEventListener('abort',stop,{once:true});
    Promise.resolve(p).then(ok,fail).finally(()=>signal.removeEventListener('abort',stop));
  });
}
const tick=ms=>new Promise(r=>setTimeout(r,ms));
const pendingPaint=()=>new Promise(resolve=>{
  let done=false;
  const finish=()=>{if(!done){done=true;clearTimeout(timer);resolve();}};
  const timer=setTimeout(finish,180);
  requestAnimationFrame(()=>requestAnimationFrame(finish));
});
function visibleMesh(group,predicate){
  return Boolean(group?.visible&&group.children.some(o=>o.isMesh&&o.visible&&o.geometry?.attributes?.position?.count>0&&predicate(o)));
}
function settled(B,level,id,file){
  const f=B.floors.get(level), slab=B.slabPlan3j.state(), obj=B.slabPlan3j.activeObject(), info=B.atlasFloorInfo.state();
  const texture=slab?.phase==='ready'&&slab.ready&&slab.floor===level&&slab.file===file&&obj?.parent===f?.group
    &&f.group.visible&&visibleMesh(obj,o=>Number(o.material?.map?.image?.width)>0&&Number(o.material?.map?.image?.height)>0);
  if(!texture||info.floor!==level||info.issue!==B.client3j.release.id)return false;
  if(id===null)return info.selected===null;
  if(info.selected!==id)return false;
  const group=f.group.getObjectByName('atlas-verified-floor-blocks');
  if(!group?.visible)return false;
  const hits=group.children.filter(o=>o.userData?.blockId===id);
  return hits.length===1&&visibleMesh(hits[0],o=>o.material?.opacity>0);
}

/**
 * In-place tender detail handoff for the live viewer document.
 * placement: 'verified' (exact audited drawable ID) or 'floor-only' (exact
 * index ID and explicit level; never paints a match). No ID is guessed.
 * onState receives loading/evidence and loading/plan, then the current result.
 * A superseded/aborted attempt resolves but never calls a stale onState.
 */
export function pickTenderPlan(target,options){
  return pickPlan(target,options);
}
// The drawer never passes a plan path, signed object, room ID or digest.
// A caller can request a floor only after the pinned schedule proves it.
export async function listTenderFloorLinks(rowId){
  try{return Object.freeze((await readTenderFloorLinks(globalThis.B3D,rowId)).links);}
  catch{return Object.freeze([]);}
}
export function showTenderFloor(target,options){
  const valid=target&&typeof target==='object'&&Object.keys(target).every(k=>k==='rowId'||k==='level');
  const {rowId,level}=valid?target:{};
  return pickPlan({level,id:null,placement:'floor-only'},options,{rowId});
}
async function pickPlan(target,{onState,signal:caller}={},tenderRequest=null){
  const B=globalThis.B3D;
  const {level,id,placement}=target||{};
  const meta={level:validLevel(level)?level:null,id:validId(id)?id:null,placement};
  if(tenderRequest)meta.rowId=validId(tenderRequest.rowId)?tenderRequest.rowId:null;
  const report=x=>{try{onState?.(Object.freeze({...meta,...x}));}catch{/* view/status errors do not drive the model */}};
  const terminal=(state,reason,more={})=>Object.freeze({...meta,state,reason,...more});
  if(!B?.client||B.rev!=='opt3jfinal'||!B.atlasPane?.pick||!B.slabPlan3j?.activeObject||!B.atlasFloorInfo?.state){
    const result=terminal('unavailable','viewer-not-ready');report(result);return result;
  }
  // A later intent owns the loading state even if its payload is invalid.
  active.get(B)?.abort('superseded');
  const ticket=new AbortController();active.set(B,ticket);
  const {release,model}=B.client3j||{};
  const timeout=AbortSignal.timeout(DEADLINE_MS);
  const signal=AbortSignal.any([ticket.signal,timeout,...(caller?[caller]:[])]);
  const pane=()=>B.atlasPane.state();
  const previous={level:B.selected,id:reduce(pane().id)};
  const touchedByUser=()=> B.selected!==previous.level||reduce(pane().id)!==previous.id;
  const sameIssue=()=>B.rev==='opt3jfinal'&&B.client3j?.release===release&&modelOf(B)===model&&!B.planView?.isOpen()
    &&(!B.urlState?.get('issue')||B.urlState.get('issue')===release?.id);
  const own=()=>active.get(B)===ticket&&!ticket.signal.aborted&&!caller?.aborted;
  let issued=false,want=null,off=[],authority=null;
  const finish=(state,reason,more)=>{
    const result=terminal(state,reason,more);
    if(own())report(result);
    return result;
  };
  const guard=()=>{
    if(signal.aborted)throw signal.reason;
    if(!sameIssue()||(authority&&tenderFloorPin()!==authority)||(!issued&&touchedByUser())||(issued&&(B.selected!==level||reduce(pane().id)!==want))){
      ticket.abort('superseded');throw signal.reason;
    }
  };
  try{
    if(caller?.aborted)return terminal('superseded','cancelled');
    if(!validLevel(level)||(tenderRequest?!validId(tenderRequest.rowId):!validId(id)||!['verified','floor-only'].includes(placement)))
      return finish('invalid','bad-location');
    const f=model?.floors?.[level];
    if(!sameIssue()||model?.releaseId!==release?.id||!B.floors?.has(level)||!f||!safePath(f.file,'svg')||!isSha(f.sha256))
      return finish('unavailable','unbound-issue');
    off=['select','revision','reset'].map(e=>B.on?.(e,()=>{
      if(e!=='select'||(!issued&&touchedByUser())||(issued&&(B.selected!==level||reduce(pane().id)!==want)))ticket.abort('superseded');
    }));
    report({state:'loading',step:'evidence'});guard();
    if(tenderRequest){
      const evidence=await abortable(readTenderFloorLinks(B,tenderRequest.rowId),signal);
      authority=evidence.digest;guard();
      if(!evidence.links.some(link=>link.level===level))return finish('invalid','unbound-tender-floor');
      // Keep want=null. No footprint is sought or highlighted on this path.
    }else if(placement==='verified'){
      const result=await abortable(loadVerifiedFloor(release,model,level),signal);
      guard();
      const matches=result.issue===release.id&&result.level===level?result.rows.filter(x=>x.id===id):[];
      if(matches.length!==1||!matches[0].geometry?.rings?.length)
        return finish('invalid','unbound-footprint');
      want=id;
    }else{
      const index=await abortable(readIndex(release),signal);guard();
      const hits=index.rows.filter(row=>row?.id===id&&issuedLevel(row)===level);
      if(hits.length!==1)return finish('invalid','unbound-floor-evidence');
    }
    report({state:'loading',step:'plan'});guard();
    const file=assetUrl(f.file).pathname;
    issued=true;
    const matched=await abortable(B.atlasPane.pick(level,want,{source:'total',plan:true}),signal);
    guard();
    if(matched===null){ticket.abort('superseded');return terminal('superseded','other-pick');}
    if(want!==null&&matched!==true)return finish('unavailable','highlight-not-mounted');
    for(;;){
      guard();
      const s=B.slabPlan3j.state();
      if(s?.floor===level&&s.phase==='unmatched')return finish('unavailable','plan-not-verified');
      if(settled(B,level,want,file)){
        B.requestRender?.();
        await abortable(pendingPaint(),signal);guard();
        if(settled(B,level,want,file))return finish('ready',want===null?'floor-only':'verified-footprint',
          {verified:want!==null,mode:pane().mode});
      }
      await abortable(tick(50),signal);
    }
  }catch{
    if(!own())return terminal('superseded',caller?.aborted?'cancelled':'other-pick');
    return finish('unavailable',timeout.aborted?'timed-out':'evidence-or-plan-unavailable');
  }finally{
    for(const stop of off)if(typeof stop==='function')stop();
    if(active.get(B)===ticket)active.delete(B);
  }
}
