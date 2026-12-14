import { assetUrl, fileSha, isSha, validId, validLevel } from './option-release.js';

const AUDIT_SHA = '510aa1a1936193fa8787d877881311795c143203dc1ea86df94f4c2af38e8400';
const AUDIT = 'data/block-audit-v1.json';
const cached = new WeakMap();

async function getVerified(path, hash) {
  if (!isSha(hash)) throw Error('Invalid verification digest');
  const response = await fetch(assetUrl(path), {
    mode:'same-origin', redirect:'error', cache:'no-cache', signal:AbortSignal.timeout(12000),
  });
  if (!response.ok) throw Error('Verified evidence unavailable');
  const bytes = await response.arrayBuffer();
  if (await fileSha(bytes) !== hash) throw Error('Verified evidence does not match its issue');
  return JSON.parse(new TextDecoder().decode(bytes));
}

function manifestFor(release,model) {
  if (!cached.has(model)) {
    cached.set(model,(async()=>{
      const audit=await getVerified(AUDIT,AUDIT_SHA);
      if(audit.schema!=='3j-block-audit/1'||audit.releaseId!==release.id||
         audit.modelSha256!==release.modelSha256||audit.indexSha256!==release.indexSha256||
         audit.evidence!=='drawing-footprint-verified'||!isSha(audit.releaseSha256))throw Error('Unmatched drawing audit');
      const issued=await getVerified('data/catalog.json',audit.releaseSha256);
      if(issued.id!==release.id||issued.modelSha256!==release.modelSha256||issued.indexSha256!==release.indexSha256)
        throw Error('Unmatched release receipt');
      return audit;
    })().catch(problem=>{cached.delete(model);throw problem;}));
  }
  return cached.get(model);
}

export async function readVerifiedAtlasEntries(release,model,level) {
  if(!validLevel(level)||release?.id!==model?.releaseId)throw Error('Unmatched verified floor');
  const audit=await manifestFor(release,model);
  const floor=model.floors[level], row=audit.levels?.[level];
  const path='data/verified-outlines/LVL-'+level+'.json';
  if(!row||row.verifiedSidecar!==path||row.planSha256!==floor.sha256||row.sidecarSha256!==floor.sidecarSha256||
     !Array.isArray(row.verifiedIds)||!row.verifiedIds.every(validId)||new Set(row.verifiedIds).size!==row.verifiedIds.length)
    throw Error('Unmatched verified floor receipt');
  const data=await getVerified(path,row.verifiedSidecarSha256);
  if(data.schema!=='3j-outlines/1'||data.releaseId!==release.id||data.floor!==level||
     data.planSha256!==floor.sha256||!Array.isArray(data.entries)||data.entries.length!==row.verifiedIds.length)
    throw Error('Unmatched verified floor sidecar');
  const ids=new Set(row.verifiedIds);
  if(!data.entries.every(entry=>ids.delete(entry.id))||ids.size)throw Error('Unmatched verified block IDs');
  return data.entries;
}


export async function readVerifiedMembership(release,model) {
  if(release?.id!==model?.releaseId)throw Error('Unmatched verified floors');
  const audit=await manifestFor(release,model), out=new Map();
  for(let level=-3;level<=59;level++){
    const floor=model.floors?.[level], row=audit.levels?.[level];
    if(!floor||!row||row.planSha256!==floor.sha256||row.sidecarSha256!==floor.sidecarSha256||
       !Array.isArray(row.verifiedIds)||!row.verifiedIds.every(validId))continue;
    out.set(level,new Set(row.verifiedIds));
  }
  return out;
}
