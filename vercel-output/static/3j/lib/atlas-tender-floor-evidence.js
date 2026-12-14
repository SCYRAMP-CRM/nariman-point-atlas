import {assetUrl,fileSha,isSha,readModel,readRelease,validId,validLevel} from './option3j-release.js';
import {validateTenderTotals} from './atlas-tender-total-data.js';

const DATA='data/3j-tender-totals.json';
const MAX=3*1024*1024;
const cache=new WeakMap();
const count=x=>Number.isSafeInteger(x)&&x>=0&&x<=1e9;
const reported=x=>x?.basis==='reported-drawn'&&validLevel(x.level)&&
  (count(x.reportedDrawnQuantity)&&x.reportedDrawnQuantity>0||
   typeof x.reportedDrawnAreaSqFt==='number'&&x.reportedDrawnAreaSqFt>0&&x.reportedDrawnAreaSqFt<=1e9);

// Source, host, digest and release are supplied by the installed preview, not a caller.
export function tenderFloorPin(){
  const [tag,second]=document.querySelectorAll('script[data-atlas-total]');
  return !second&&tag?.type==='module'&&tag.src===assetUrl('lib/atlas-tender-total.js').href&&isSha(tag.dataset.totalSha256)
    ? tag.dataset.totalSha256 : null;
}
async function boundedBody(r){
  const reader=r.body?.getReader();
  if(!reader)throw Error('Tender floor evidence unavailable');
  let n=0;const chunks=[];
  try{
    for(;;){
      const {done,value}=await reader.read();if(done)break;
      if((n+=value.length)>MAX){await reader.cancel();throw Error('Tender floor evidence too large');}
      chunks.push(value);
    }
  }finally{reader.releaseLock();}
  const bytes=new Uint8Array(n);let off=0;
  for(const b of chunks){bytes.set(b,off);off+=b.length;}
  return bytes;
}
async function load(release,model,digest){
  const url=assetUrl(DATA);
  if(url.origin!==location.origin)throw Error('Unbound tender host');
  const r=await fetch(url,{cache:'no-store',mode:'same-origin',redirect:'error',credentials:'omit',signal:AbortSignal.timeout(9000)});
  if(!r.ok)throw Error('Tender floor evidence unavailable');
  const bytes=await boundedBody(r);
  if(await fileSha(bytes)!==digest)throw Error('Tender floor digest mismatch');
  const raw=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(raw?.schemaVersion!==1||raw.fixture===true||raw.issue!==release.id||raw.searchSha256!==release.indexSha256)
    throw Error('Unbound tender issue');
  const valid=validateTenderTotals(raw,release,model,{allowFixture:false});
  const validSections=new Map(valid.schedules.map(s=>[s.id,new Set(s.rows.map(r=>r.id))]));
  const links=new Map();
  for(const s of raw.sections){
    for(const row of s.rows){
      if(!validSections.get(s.id)?.has(row.id))continue;
      const floors=new Map();
      for(const e of row.floorEvidence){
        if(!reported(e)||!count(e.verifiedOutlineCount)||!model.floors[e.level]||!isSha(model.floors[e.level].sha256))continue;
        const placements=row.locations.filter(l=>l.level===e.level);
        // A matching native ID uses the existing ID picker. This branch is
        // only an explicit, unambiguous tender floor reference without an ID.
        if(placements.length!==1||placements[0].id!==null||placements[0].status!=='floor-only')continue;
        floors.set(e.level,Object.freeze({
          rowId:row.id,level:e.level,placement:'floor-only',basis:'reported-drawn',
          reportedQuantity:count(e.reportedDrawnQuantity)?e.reportedDrawnQuantity:null,
          verifiedOutlineCount:e.verifiedOutlineCount,
          verified:false
        }));
      }
      links.set(row.id,floors);
    }
  }
  return links;
}
export async function readTenderFloorLinks(B,rowId){
  if(!validId(rowId)||!B?.client||B.rev!=='opt3jfinal')throw Error('Invalid tender floor request');
  const {release,model}=B.client3j||{}, digest=tenderFloorPin();
  if(!release||!model||!digest||model.releaseId!==release.id||
     (B.urlState?.get('issue')&&B.urlState.get('issue')!==release.id)||
     await readRelease()!==release||await readModel(release)!==model)throw Error('Unbound preview release');
  let entry=cache.get(release);
  if(!entry||entry.digest!==digest||entry.model!==model){
    entry={digest,model,links:load(release,model,digest)};
    cache.set(release,entry);
    entry.links.catch(()=>{if(cache.get(release)===entry)cache.delete(release);});
  }
  const links=await entry.links;
  if(tenderFloorPin()!==digest||B.client3j?.release!==release||B.client3j?.model!==model||B.rev!=='opt3jfinal'||
     (B.urlState?.get('issue')&&B.urlState.get('issue')!==release.id))throw Error('Tender floor evidence changed');
  return {digest,links:[...(links.get(rowId)?.values()||[])].filter(x=>B.floors?.has(x.level)).sort((a,b)=>a.level-b.level)};
}
