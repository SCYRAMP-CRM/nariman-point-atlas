// Feature patches on the live 3J module files (live names, paths relative to static/3j). [file, from, to, expectedCount].
// Used by tools/build-work.mjs (local work copy). A patch whose anchor moved FAILS the build: look again, never guess.
const IMPORT_EVENT = "import { announceUnits, showUnits } from './atlas-units-event.js';";
export const PATCHES = [
  // status lines: units that are lit are never reported as "no footprint" (window.__atlasUnitsLit = how many are lit)
  ['lib/atlas-requirements-ui.js', "status.textContent=floorLabel+' · '+(match?'Verified drawing footprint highlighted.':'No verified drawing footprint for this result.');", "status.textContent=floorLabel+' · '+(match?'Verified drawing footprint highlighted.':window.__atlasUnitsLit?window.__atlasUnitsLit+(window.__atlasUnitsLit===1?' unit':' units')+' highlighted.':'No verified drawing footprint for this result.');", 1],
  ['lib/atlas-pick-ui.js', "settle(match ? 'Verified drawing footprint highlighted.' : 'No verified drawing footprint for this result.', match ? 'ok' : 'unavailable');", "settle(match ? 'Verified drawing footprint highlighted.' : window.__atlasUnitsLit ? window.__atlasUnitsLit + (window.__atlasUnitsLit === 1 ? ' unit' : ' units') + ' highlighted.' : 'No verified drawing footprint for this result.', match || window.__atlasUnitsLit ? 'ok' : 'unavailable');", 1],
  // Search -> Grades tree and its Show units: the plan-zoom module's drop owns atlas-grade-tree.js and atlas-grade-model.js (drops/grid)
  // ---- Total Requirements: a reported floor with outlines says Show units, otherwise Show floor
  ['lib/atlas-tender-total.js', "import { pickTenderPlan, listTenderFloorLinks, showTenderFloor } from './atlas-tender-plan-link.js';", "import { pickTenderPlan, listTenderFloorLinks, showTenderFloor } from './atlas-tender-plan-link.js';\n" + IMPORT_EVENT, 1],
  ['lib/atlas-tender-total.js', "const go=button('Show Level '+item.level,ev=>launch(b,a,ev.currentTarget));", "const ids=row.locations.filter(x=>x.kind==='footprint'&&x.level===item.level).map(x=>x.id);const go=button(ids.length?(ids.length===1?'Show unit':'Show units'):'Show floor',ev=>{if(ids.length)showUnits(item.level,ids,'total',item.reportedQuantity);else launch(b,a,ev.currentTarget);});", 1],
  ['lib/atlas-tender-total.js', "const go=button(a.kind==='footprint'?'Show footprint on plan':'Show floor only',ev=>launch(b,a,ev.currentTarget));", "const go=button(a.kind==='footprint'?'Show unit':'Show floor',ev=>{if(a.kind==='footprint')showUnits(a.level,[a.id],'total',1);else launch(b,a,ev.currentTarget);});", 1],
  ['lib/atlas-tender-total.js', "loc.append(el('p','Choose a documented location. Drawing evidence is not tender compliance.'));", "loc.append(el('p','Choose a documented location. Drawing evidence is not tender compliance.'));{const by=new Map();for(const [i,a] of row.locations.entries()){if(results[i]&&a.kind==='footprint'){if(!by.has(a.level))by.set(a.level,[]);by.get(a.level).push(a.id);}}for(const [lv,ids] of by){if(ids.length<2)continue;const g=button('Show units · LVL '+lv+' ('+ids.length+')',()=>showUnits(lv,ids,'total',ids.length));g.dataset.totalUnits=String(lv);loc.append(g);}}", 1],
  // ---- floor info: many outlines at once, and a click on a plan block announces it
  ['lib/b3d-atlas-floor-info.js', "import {assetUrl,fileSha,isSha,publicText,safePath,validId,validLevel} from './option3j-release.js';", "import {assetUrl,fileSha,isSha,publicText,safePath,validId,validLevel} from './option3j-release.js';\n" + IMPORT_EVENT, 1],
  // outlines supplied as polygons (registered mm) in a floor's verified sidecar, next to the ones that point into the plan drawing
  ['lib/b3d-atlas-floor-info.js', 'const keep=new WeakMap();', `function ringsFromData(e){
  const rings=e.rings.map(r=>Array.isArray(r)?r.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)):[]).map(r=>{const a=r.filter((p,i)=>i===0||!eq(p,r[i-1]));if(a.length>1&&eq(a[0],a.at(-1)))a.pop();return a;});
  if(!rings.length||rings.some(r=>r.length<3||r.some(p=>Math.abs(p[0])>=1e7||Math.abs(p[1])>=1e7)||Math.abs(area(r))<1))return null;
  return {rings,rule:e.rule==='evenodd'?'evenodd':'nonzero'};
}
const keep=new WeakMap();`, 1],
  ['lib/b3d-atlas-floor-info.js', 'for(const entry of entries){', `for(const entry of entries){
      if(Array.isArray(entry?.rings)){
        const nm=publicText(entry.name),g=validId(entry.id)&&!used.has(entry.id)?ringsFromData(entry):null;
        if(g&&nm){used.add(entry.id);rows.push({id:entry.id,name:nm,department:publicText(entry.department),geometry:g});}else unsupported++;
        continue;
      }`, 1],
  ['lib/b3d-atlas-floor-info.js', 'list=renderVerifiedList(host,result,{onPick:pick});', "list=renderVerifiedList(host,result,{onPick:id=>{const r=pick(id);if(r)announceUnits(result.level,[id],'plan');return r;}});", 1],
  ['lib/b3d-atlas-floor-info.js', 'select:pick, clear:()=>pick(null,false),', `select:pick, clear:()=>pick(null,false),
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
    },`, 1],
];

// Integrator rules on top of the DROPS (applied AFTER the drops are merged; a moved anchor fails the build).
// None needed now: the plan-zoom module's and the 3D block-view module's drops carry the floor-framing behaviour themselves.
export const POST_PATCHES = [
  // the 3J work copy is also served at "/" on the local port: the guided tour starts there too (the path test of the live tutorial knows /3j only)
  ['assets/atlas-tutorial.js', '/^(?:\\/3j(?:\\/|$)|\\/3j-preview(?:\\/|$)|\\/nariman-atlas(?:\\/|$))/i.test(location.pathname)', '/^(?:\\/3j(?:\\/|$)|\\/3j-preview(?:\\/|$)|\\/nariman-atlas(?:\\/|$)|\\/$)/i.test(location.pathname)', 1],
];
