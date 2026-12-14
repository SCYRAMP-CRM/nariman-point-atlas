import {assetUrl,fileSha,isSha,safePath} from './option3j-release.js';
import {improvePlanLabels} from './b3d-3j-plan-labels.js';
const NS='http://www.w3.org/2000/svg';
const siteGroup=/^(?:tower|podium|context)-2D_(?:Roads_h|Metro_clear_zone|Context_lines|Plot_OUTLINE|Vegetation_h|Trees)$/;

const bitmapData=svg=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(new Blob([svg],{type:'image/svg+xml'}));
});

function bounds(rings) {
  const o={x:Infinity,y:Infinity,right:-Infinity,bottom:-Infinity};
  for(const ring of rings)for(const [x,y] of ring){
    o.x=Math.min(o.x,x);o.y=Math.min(o.y,y);o.right=Math.max(o.right,x);o.bottom=Math.max(o.bottom,y);
  }
  return {...o,w:o.right-o.x,h:o.bottom-o.y};
}

async function raster(doc, rect, px) {
  const root=doc.documentElement;
  const s=px/Math.max(rect.w,rect.h);
  const w=Math.max(2,Math.round(rect.w*s)),h=Math.max(2,Math.round(rect.h*s));
  root.setAttribute('viewBox',[rect.x,rect.y,rect.w,rect.h].join(' '));
  root.setAttribute('width',w);root.setAttribute('height',h);
  root.setAttribute('preserveAspectRatio','none');
  root.querySelector('#sheet-frame')?.remove();
  for(const g of root.querySelectorAll('[id]'))if(siteGroup.test(g.id))g.remove();
  for(const t of root.querySelectorAll('text'))if(/\bMETRO\s+BOUNDARY\s+EXCLUSION\s+ZONE\b/i.test(t.textContent))t.remove();
  const labelStats=improvePlanLabels(doc,rect,{texels:px});
  const image=new Image();
  image.decoding='async';image.src=await bitmapData(new XMLSerializer().serializeToString(root));
  await image.decode();
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const g=canvas.getContext('2d');
  if(!g)throw Error('Plan texture unavailable');
  g.fillStyle='#fffdf5';g.fillRect(0,0,w,h);g.drawImage(image,0,0,w,h);
  canvas.dataset.planStyled=String(labelStats.styled);canvas.dataset.planEnlarged=String(labelStats.enlarged);
  return canvas;
}

export function mount3jFloorOverlay(B) {
  const issue=B.client3j?.release,model=B.client3j?.model,T=B.THREE;
  if(!B.client||B.rev!=='opt3jfinal'||issue?.floorOverlay!=='registered-slab/1'||!model)return;
  const box=document.createElement('div');box.className='chipbox';box.id='j3SlabStatus';box.hidden=true;box.setAttribute('role','status');
  const words=document.createElement('span');box.append(words);
  document.querySelector('#stage .hud').prepend(box);
  let job=0,active=null,current=null,request=null,mode='idle',url=null;
  const is2d=()=>B.planView?.isOpen()||B.urlState.get('plan')==='1';
  const shown=()=>Number.isInteger(B.selected)&&B.floors.get(B.selected)?.group.visible;
  const requestedIssue=()=>B.urlState.get('issue')||issue.id;
  const podium=f=>f.meshes.podium?.visible===true;
  const keyFor=(l,f)=>[l,requestedIssue(),podium(f)?1:0].join('|');
  function clean(){
    request?.abort();request=null;
    if(!current)return;
    current.object.removeFromParent();
    current.object.traverse(o=>o.geometry?.dispose());
    current.material.dispose();current.texture.dispose();current=null;url=null;
    B.requestRender();
  }
  function status(text,phase){
    mode=phase;box.hidden=!text;words.textContent=text||'';
    B.requestRender();
  }
  function uvShape(r,p) {
    const gg=new T.ShapeGeometry(new T.Shape(r.map(([x,y])=>new T.Vector2(x,y))));
    const xyz=gg.getAttribute('position'),uv=gg.getAttribute('uv');
    for(let i=0;i<xyz.count;i++)uv.setXY(i,(xyz.getX(i)-p.x)/p.w,1-(xyz.getY(i)-p.y)/p.h);
    return gg;
  }
  async function load(l,f,key,serial,fit){
    const binding=model.floors[l];
    const exact=()=>job===serial&&key===active&&B.selected===l&&!is2d();
    if(requestedIssue()!==issue.id){status('This floor link is for a different drawing issue.','unmatched');return;}
    if(!binding||!isSha(binding.sha256)||!safePath(binding.file,'svg')){status('No verified drawing is available for this floor.','unmatched');return;}
    const r=binding.rings||[],pod=podium(f)&&binding.podiumRing;
    const planes=[...r.map(ring=>({ring,side:'tower'})),...(pod?[{ring:pod,side:'podium'}]:[])];
    if(!planes.length){status('This floor has no visible plate for a drawing.','unmatched');return;}
    const crop=bounds(planes.map(p=>p.ring)), reg=binding.registration||{}, dx=Number(reg.dxMm||0),dy=Number(reg.dyMm||0);
    if(crop.w<=0||crop.h<=0||![crop.x,crop.y,dx,dy].every(Number.isFinite)){status('The registered crop could not be verified.','unmatched');return;}
    request=new AbortController();
    const ctl=request;
    try{
      status('Loading the LVL '+l+' plan…','loading');
      const path=assetUrl(binding.file);
      const reply=await fetch(path,{signal:ctl.signal,mode:'same-origin',redirect:'error',cache:'no-cache'});
      if(!reply.ok)throw Error('Drawing unavailable');
      const bytes=await reply.arrayBuffer();
      if(!exact())return;
      if(await fileSha(bytes)!==binding.sha256)throw Error('Drawing hash mismatch');
      if(!exact())return;
      const doc=new DOMParser().parseFromString(new TextDecoder().decode(bytes),'image/svg+xml');
      if(doc.documentElement.namespaceURI!==NS||doc.documentElement.localName!=='svg'||doc.querySelector('parsererror'))throw Error('Invalid plan image');
      // Registered mm = drawing mm minus dx/dy. UV coordinates stay in registered mm;
      // the matching drawing window is translated once into the source SVG frame.
      const svgCrop={...crop,x:crop.x+dx,y:crop.y+dy};
      const size=Math.min(B.renderer.capabilities.maxTextureSize,innerWidth<=640?1536:2200);
      const cv=await raster(doc,svgCrop,size);
      if(!exact())return;
      const texture=new T.CanvasTexture(cv);texture.colorSpace=T.SRGBColorSpace;
      texture.anisotropy=Math.min(4,B.renderer.capabilities.getMaxAnisotropy());
      const material=new T.MeshBasicMaterial({map:texture,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2});
      const object=new T.Group();object.name='3j-plan-on-slab';
      object.position.z=f.slabMm+24;
      for(const {ring,side} of planes) {
        const mesh=new T.Mesh(uvShape(ring,crop),material);mesh.name='3j-plan-'+side;object.add(mesh);
      }
      f.group.add(object);
      current={object,texture,material,lvl:l,crop:{registered:[crop.x,crop.y,crop.w,crop.h],drawing:[svgCrop.x,svgCrop.y,svgCrop.w,svgCrop.h]},sides:planes.map(p=>p.side)};
      url=path.pathname;active=key;
      status('LVL '+l+' plan on slab · levels above hidden','ready');
      // Texture completion changes the slab material only. Atlas navigation controls own the camera.
    }catch{
      if(exact())status('The issued drawing could not be verified or displayed. No other plan is substituted.','unmatched');
    }finally{if(request===ctl)request=null;}
  }
  function sync(fit=false) {
    const l=B.selected, f=B.floors.get(l);
    if(is2d()||!shown()){
      if(active||current){job++;active=null;clean();}
      status('',is2d()?'2d':'idle');return;
    }
    const key=keyFor(l,f);
    if(active===key){if(current)current.object.position.z=f.slabMm+24;return;}
    clean();active=key;const serial=++job;
    void load(l,f,key,serial,fit);
  }
  B.on('select',()=>sync(true));B.on('state',()=>sync(true));
  // Delay until a following select event can own camera focus; visibility-only updates
  // (podium switch, height change) do not reset the camera.
  B.on('visibility',()=>queueMicrotask(()=>sync(false)));
  B.on('planview',()=>sync(false));
  B.slabPlan3j={
    state:()=>({phase:mode,floor:current?.lvl??B.selected??null,file:url,ready:!!current,
      sides:current?.sides||[],crop:current?.crop||null,positionMm:current?.object.position.z??null}),
    activeObject:()=>current?.object||null
  };
  sync(true);
}
