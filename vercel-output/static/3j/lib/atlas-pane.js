// One in-place 2D/3D controller shared by the scene toolbar and Floor Info.
import { assetUrl, fileSha, isSha, safePath, validId, validLevel } from './option3j-release.js';
import { loadVerifiedFloor } from './b3d-atlas-floor-info.js';
import { improvePlanLabels } from './b3d-3j-plan-labels.js';
import { mountPlanZoom, focusRequirement, clearRequirement, setSlowMode, setActive as planActive, showFloor as planShow, fit as planFit, zoomBy as planZoomBy, planState } from './atlas-plan-zoom.js';

// The same display clean-up the floor slab applies to a drawing: no sheet frame, no site context, no exclusion-zone note.
const SITE_GROUP = /^(?:tower|podium|context)-2D_(?:Roads_h|Metro_clear_zone|Context_lines|Plot_OUTLINE|Vegetation_h|Trees)$/;

export function mountAtlasPane(B) {
  if (B.atlasPane || !B.client || !B.client3j) return;
  if(typeof B.selectAtlasFloor!=='function'||typeof B.atlasFloorInfo?.focus!=='function'||typeof B.atlasFloorInfo?.clear!=='function'){
    throw Error('Atlas pane requires the bound floor selection and footprint renderer');
  }
  const ui = [];
  const release = B.client3j.release;
  let mode = '3d';
  let target = null;
  let serial = 0;
  let plan = null;
  // planOnPick: true = a requirement pick from a drawer (Search or Total) opens the plan and highlights its outline. False (the default) keeps
  // a pick in the view that is showing: 3D stays 3D, the plan stays the plan. An explicit "Show on plan" button always opens the plan.
  // A pick never zooms into the object: the plan keeps the floor-fit scale of a floor click and only highlights.
  const config = { planOnPick: false };
  // Floor drawing for the vector plan: bound by its digest, cleaned like the slab, with the exact verified outlines of the floor.
  async function loadPlanFloor(level, signal) {
    const { release: rel, model } = B.client3j, f = model?.floors?.[level];
    if (!f || !safePath(f.file, 'svg') || !isSha(f.sha256)) throw Error('No plan for this floor');
    const reply = await fetch(assetUrl(f.file), { signal, mode: 'same-origin', redirect: 'error', cache: 'no-cache' });
    if (!reply.ok) throw Error('Plan not available');
    const bytes = await reply.arrayBuffer();
    if (await fileSha(bytes) !== f.sha256) throw Error('Plan does not match its issue');
    const doc = new DOMParser().parseFromString(new TextDecoder().decode(bytes), 'image/svg+xml'), root = doc.documentElement;
    if (root.localName !== 'svg' || doc.querySelector('parsererror')) throw Error('Invalid plan');
    const dx = Number(f.registration?.dxMm || 0), dy = Number(f.registration?.dyMm || 0);
    const plate = [...(f.rings || []), ...(f.podiumRing ? [f.podiumRing] : [])];
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const r of plate) for (const [x, y] of r) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    if (![x0, y0, x1, y1, dx, dy].every(Number.isFinite)) throw Error('Floor window unavailable');
    const crop = { x: x0 + dx, y: y0 + dy, w: x1 - x0, h: y1 - y0 };
    root.querySelector('#sheet-frame')?.remove();
    for (const g of root.querySelectorAll('[id]')) if (SITE_GROUP.test(g.id)) g.remove();
    for (const t of root.querySelectorAll('text')) if (/\bMETRO\s+BOUNDARY\s+EXCLUSION\s+ZONE\b/i.test(t.textContent)) t.remove();
    try { improvePlanLabels(doc, crop, { texels: innerWidth <= 640 ? 1536 : 2200 }); } catch { /* labels stay as drawn */ }
    let outlines = [];
    try {
      const v = await loadVerifiedFloor(rel, model, level);
      outlines = v.rows.filter(r => r.geometry?.rings?.length).map(r => ({ id: r.id, name: r.name, rings: r.geometry.rings, rule: r.geometry.rule }));
    } catch { /* no verified outlines: the floor plan still shows */ }
    return { doc, registration: { dxMm: dx, dyMm: dy }, crop, plate, outlines };
  }
  const stage = document.getElementById('stage');
  if (stage) {
    plan = mountPlanZoom({
      host: stage, loadFloor: loadPlanFloor, cssHref: assetUrl('assets/atlas-plan-zoom.css').href,
      floorLabel: l => (l < 0 ? 'Basement ' + -l : 'Level ' + l),
      // a click on an outline of the plan is a pick like any other: the drawers and the 3D highlight follow it
      pick: (level, id, source) => { void B.atlasPane.pick(level, id, { source: source || 'plan' }); },
    });
  }
  const planOn = on => {
    if (!plan) return;
    planActive(on);
    if (on && validLevel(B.selected)) void planShow(B.selected).then(() => {
      // what was picked while the 3D view showed (or the plan remembered from an announcement) carries over to the plan
      const heard = planState().focus;
      const ids = target?.floor === B.selected ? (target.ids || (target.id ? [target.id] : [])) : (heard.floor === B.selected ? heard.ids : []);
      return focusRequirement({ floor: B.selected, ids, silent: true, instant: true, mode: target?.mode, expected: target?.expected });
    }).catch(() => { });
  };

  function control(host) {
    if (!host) return;
    const group = document.createElement('div');
    group.className = 'atlasViewMode';
    group.setAttribute('role','group');
    group.setAttribute('aria-label','Drawing view');
    const pair = ['2D Top','3D Normal'].map((name,i) => {
      const btn=document.createElement('button');
      btn.type='button';btn.textContent=name;btn.className='btn';
      btn.addEventListener('click',()=>switchMode(i===0?'2d':'3d'));
      group.append(btn);
      return btn;
    });
    const pdf=document.createElement('a');
    pdf.className='btn atlasModePdf';pdf.textContent='PDF';pdf.hidden=true;
    pdf.target='_blank';pdf.rel='noopener';
    group.append(pdf);host.prepend(group);
    ui.push({pair,pdf});
  }

  const floorReady=()=>validLevel(B.selected);
  function sync() {
    for (const {pair,pdf} of ui) {
      pair[0].disabled=!floorReady();
      pair[1].disabled=!floorReady();
      pair[0].setAttribute('aria-pressed',String(mode==='2d'));
      pair[1].setAttribute('aria-pressed',String(mode==='3d'));
      const path='releases/'+release.id+'/pdf/3J/LVL-'+B.selected+'.pdf';
      pdf.hidden=!floorReady()||!safePath(path,'pdf');
      if(!pdf.hidden){pdf.href=assetUrl(path).href;pdf.setAttribute('aria-label','Open Level '+B.selected+' PDF');}
      else pdf.removeAttribute('href');
    }
  }
  function frame() {
    if(!floorReady())return;
    if(mode==='2d'){B.setTopView2D(true,{lvl:B.selected});planOn(true);}
    else{if(B.isTopView2D?.())B.setTopView2D(false);planOn(false);}
  }
  async function applyTarget() {
    if(!target||target.floor!==B.selected||!validId(target.id))return false;
    const wanted=target;
    return Boolean(await B.atlasFloorInfo.focus(wanted.id,()=>target===wanted));
  }
  function switchMode(next) {
    if(!floorReady()||mode===next)return;
    mode=next;
    B.applyDisplay();
    frame();
    void applyTarget().catch(()=>{});
    sync();
  }
  // id: one outline id, null (floor only) or an ARRAY of outline ids (all the units of a row on this floor).
  // opts.source: 'search' (default) | 'total' | 'plan'. opts.plan: open the vector plan first (an explicit "Show on plan" / "Show units").
  // opts.mode: 'units' (default for ids) | opts.expected: how many units the row stands for (the plan says when fewer are drawn).
  async function pick(level,id,opts={}) {
    if(!validLevel(level)||!B.floors.has(level))return false;
    const ticket=++serial;
    const list=[...new Set((Array.isArray(id)?id:[id]).filter(validId))];
    const nextId=list.length===1?list[0]:null;       // the 3D slab highlights one outline; several are shown on the plan
    const many=list.length>1;
    const same=target?.floor===level&&target.id===nextId&&!many&&!target.ids&&B.selected===level;
    target={floor:level,id:nextId,ids:many?list:null,mode:opts.mode,expected:opts.expected};
    B.selectAtlasFloor(level);
    if(!same)B.atlasFloorInfo.clear();
    // "Show units" follows the view that is showing (it never forces the plan open); a single "Show on plan" does
    const wantsPlan=(opts.plan&&opts.mode!=='units')||(config.planOnPick&&list.length&&opts.source!=='plan');
    if(wantsPlan&&plan&&mode!=='2d'){mode='2d';B.applyDisplay();frame();}
    // plan: frame the floor (floor-fit scale) and highlight the exact outline(s) (also announces the focus to the page)
    const shown=focusRequirement({floor:level,ids:list,source:opts.source||'search',silent:!!opts.silent,mode:opts.mode,expected:opts.expected}).catch(()=>null);
    sync();
    if(many||opts.mode==='units'){
      const r=await shown;
      if(ticket!==serial)return null;
      if(r&&r.reason!=='plan-hidden')return Boolean(r.matched&&r.matched.length);
      return list.length>0;      // the 3D view shows them (its own highlight, from the same event); the ids are audited outlines
    }
    const matched=await applyTarget();
    return ticket===serial?matched:null;
  }
  B.atlasPane={
    pick, switchMode,
    pickUnits:(level,ids,opts={})=>pick(level,ids,Object.assign({plan:true,mode:'units'},opts)),
    show2D(level,id){
      B.urlState.set('plan',null);
      if(!validLevel(level)||!B.floors.has(level))return;
      const selection=pick(level,id,{silent:true});
      mode='2d';
      B.applyDisplay();
      frame();
      sync();
      void selection.catch(()=>{});
    },
    resetMode(){
      if(mode!=='2d')return;
      mode='3d';
      B.setTopView2D(false);
      planOn(false);
      B.applyDisplay();
      sync();
    },
    plan: plan && { focusRequirement, clearRequirement, setSlowMode, fit: planFit, zoomBy: planZoomBy, state: planState },
    config,
    state:()=>({mode,floor:B.selected,id:target?.id??null}),
  };
  B.on('select',({lvl})=>{
    if(mode==='2d'&&validLevel(lvl))void planShow(lvl);
    if(lvl!==target?.floor){target=null;serial++;}
    if(!validLevel(lvl))B.atlasPane.resetMode();
    sync();
  });
  control(document.querySelector('#stage .views'));
  control(document.querySelector('#fpanel .fphead'));
  sync();
  if(B.pendingAtlas2D){
    const {level,id}=B.pendingAtlas2D;delete B.pendingAtlas2D;
    B.atlasPane.show2D(level,id);
  } else if(B.urlState.get('plan')==='1') {
    if(validLevel(B.selected))B.atlasPane.show2D(B.selected,B.urlState.get('req'));
    else B.urlState.set('plan',null);
  }
}

