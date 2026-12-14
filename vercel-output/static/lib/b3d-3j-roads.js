import {assetUrl,fileSha,isSha} from './option3j-release.js';

const allowedNames=new Set(['Free Press Journal Marg','VV Rao Marg']);
const pt=p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&Math.abs(n)<1000000);
const area=r=>Math.abs(r.reduce((s,a,i)=>{const b=r[(i+1)%r.length];return s+a[0]*b[1]-b[0]*a[1];},0)/2);
function inside([x,y],p) {
  let yes=false;
  for(let i=0,j=p.length-1;i<p.length;j=i++){
    const a=p[i],b=p[j];
    if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])yes=!yes;
  }
  return yes;
}

export async function mount3jRoads(B) {
  const release=B.client3j?.release;
  if(!B.client||B.rev!=='opt3jfinal'||release?.roads!=='data/3j-roads.json'||!isSha(release.roadsSha256))return;
  const response=await fetch(assetUrl(release.roads),{mode:'same-origin',redirect:'error',cache:'no-cache',signal:AbortSignal.timeout(3000)});
  if(!response.ok)throw Error('Road outlines unavailable');
  const bytes=await response.arrayBuffer();
  if(await fileSha(bytes)!==release.roadsSha256)throw Error('Road outline hash mismatch');
  const data=JSON.parse(new TextDecoder().decode(bytes));
  if(data.schema!=='3j-roads/1'||data.releaseId!==release.id||data.floor!==0||data.frame!=='registered-plan-mm'
    ||!Array.isArray(data.hatches)||!data.hatches.length||data.hatches.length>100
    ||!data.hatches.every(h=>Array.isArray(h)&&h.every(r=>Array.isArray(r)&&r.length>=3&&r.length<=2048&&r.every(pt)))
    ||!Array.isArray(data.labels)||data.labels.length>2||!data.labels.every(l=>allowedNames.has(l.name)&&pt(l.at)))throw Error('Invalid road outlines');
  const T=B.THREE, site=new T.Group(), geometry=new T.Group();
  site.name='3j-roads-at-grade';geometry.name='3j-road-pavement-and-edges';site.add(geometry);
  const fill=new T.MeshBasicMaterial({color:0xB7BEBC,side:T.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const edge=new T.LineBasicMaterial({color:0x576267,transparent:true,opacity:0.86});
  const lines=[], fillRings=[];
  for(const hatch of data.hatches) {
    // Preserve the source hatch element's even-odd topology; sub-0.5 m² dots
    // are not pavement, exactly as in the LVL 0 context renderer.
    const rings=hatch.map(r=>({r,a:area(r)})).filter(v=>v.a>500000);
    const depth=rings.map(({r,a})=>rings.filter(o=>o.a>a&&inside(r[0],o.r)).length);
    const pts=r=>r.map(([x,y])=>new T.Vector2(x,y));
    const shapes=[];
    for(const [i,{r}] of rings.entries()) {
      fillRings.push(r);
      for(let n=0;n<r.length;n++){
        const a=r[n],b=r[(n+1)%r.length];
        if(a[0]!==b[0]||a[1]!==b[1])lines.push(a[0],a[1],16,b[0],b[1],16);
      }
      if(depth[i]%2)continue;
      const sh=new T.Shape(pts(r));
      for(const [j,{r:child}] of rings.entries())if(depth[j]===depth[i]+1&&inside(child[0],r))sh.holes.push(new T.Path(pts(child)));
      shapes.push(sh);
    }
    if(shapes.length){
      const m=new T.Mesh(new T.ShapeGeometry(shapes),fill);
      m.position.z=8;geometry.add(m);
    }
  }
  if(!lines.length||!geometry.children.length)throw Error('Empty road geometry');
  const path=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute(lines,3));
  geometry.add(new T.LineSegments(path,edge));
  const labelGroup=new T.Group();labelGroup.name='3j-road-names';site.add(labelGroup);
  for(const {name,at} of data.labels){
    const c=document.createElement('canvas'),ctx=c.getContext('2d');
    if(!ctx)continue;
    const font='600 35px system-ui, sans-serif';ctx.font=font;
    c.width=Math.ceil(ctx.measureText(name).width)+20;c.height=52;ctx.font=font;
    ctx.fillStyle='#f8f5ed';ctx.fillRect(0,0,c.width,c.height);
    ctx.fillStyle='#273537';ctx.textBaseline='middle';ctx.fillText(name,10,27);
    const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;
    const sprite=new T.Sprite(new T.SpriteMaterial({map:texture,depthTest:true,depthWrite:false,transparent:true}));
    sprite.name='3j-road-name';sprite.position.set(at[0],at[1],1400);sprite.scale.set(5700*c.width/c.height,5700,1);
    sprite.userData.roadLabel=name;labelGroup.add(sprite);
    B.labels?.register(sprite,{priority:1.75});
  }
  B.addToRoot(site);
  const btn=document.createElement('button');
  btn.id='b3jRoads';btn.type='button';btn.textContent='Roads';
  btn.setAttribute('aria-label','Show or hide roads and paving at ground level');
  document.querySelector('#stage .views').append(btn);
  function sync(){
    const ground=B.floors.get(0)?.group.visible===true;
    site.visible=ground&&B.urlState.get('roads')!=='0';
    btn.setAttribute('aria-pressed',String(site.visible));btn.classList.toggle('on',site.visible);
    btn.disabled=!ground;btn.title=ground?'Roads and paving from the ground-floor drawing':'Roads are at ground level';
    B.requestRender();
  }
  btn.addEventListener('click',()=>{
    const on=!site.visible;B.urlState.set('roads',on?null:'0');sync();
    if(on&&B.selected==null)B.goView('iso');
  });
  B.on('visibility',sync);B.on('state',sync);
  B.roads3j={group:site,worldBounds:()=>new T.Box3().setFromObject(geometry),state:()=>({
    visible:site.visible,floor:0,sourceRings:data.hatches.reduce((n,h)=>n+h.length,0),pavementRings:fillRings.length,labels:data.labels.map(x=>x.name)
  })};
  sync();
}
