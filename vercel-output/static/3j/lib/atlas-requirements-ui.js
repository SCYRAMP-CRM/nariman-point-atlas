// Alternate presentations of the existing normalized public index.
export const categories=['Grades','Amenities','Special Requirements','Executive Cabins','Other Requirements'];

export function category(row) {
  const name=row.name.toLowerCase();
  if(/\b(?:grade\s+[a-f](?:\b|\/)|[a-f]\s+grade)\b/.test(name))return 0;
  if(/\b(?:cabin|private office|office suite|private secretary|executive office)\b/.test(name)&&
     /\b(?:governor|executive director|executive office|chief general manager|cgm|chairperson|deputy managing director)\b/.test(name))return 3;
  if(/\b(?:amenity|gym|fitness|yoga|indoor sports|cafeteria|canteen|dining|cr[eè]che|library|lounge|recreation)\b/.test(name))return 1;
  if(/\b(?:special requirement|audit room|board room|auditorium|data cent(?:er|re)|server room|strong room|vault|security|command cent(?:er|re)|media cent(?:er|re)|medical|dispensary)\b/.test(name))return 2;
  return 4;
}

export function executiveGroup(row) {
  const name=row.name.toLowerCase();
  if(/\bexecutive director\b/.test(name))return 'Executive Director';
  if(/\bgovernor\b/.test(name)&&!/\bdeputy governor\b/.test(name))return 'Governor';
  return 'Other executive cabins';
}

export function decorateDrawer(drawer,browse,pick) {
  const count=drawer.querySelector('.j3count');
  const tabs=document.createElement('div');
  tabs.className='atlasBrowse';
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','Requirement categories');
  for(const [i,name] of categories.entries()){
    const button=document.createElement('button');
    button.type='button';button.className='btn';
    button.textContent=name;button.dataset.atlasCategory=String(i);
    button.addEventListener('click',()=>browse(i));tabs.append(button);
  }
  const status=document.createElement('p');
  status.className='atlasPickStatus';status.setAttribute('role','status');
  count.before(tabs);count.after(status);
  let intent=0,current=null;
  return {
    showTabs(on,index){tabs.hidden=!on;for(const b of tabs.children)b.setAttribute('aria-pressed',String(+b.dataset.atlasCategory===index));},
    choose(row,button,floorLabel){
      const token=++intent;
      if(current?.isConnected)current.removeAttribute('aria-current');
      current=button;button.setAttribute('aria-current','true');
      status.textContent=floorLabel+' · Checking drawing footprint…';
      Promise.resolve(pick(row)).then(match=>{
        if(token!==intent||match===null)return;
        status.textContent=floorLabel+' · '+(match?'Verified drawing footprint highlighted.':window.__atlasUnitsLit?window.__atlasUnitsLit+(window.__atlasUnitsLit===1?' unit':' units')+' highlighted.':'No verified drawing footprint for this result.');
      }).catch(()=>{
        if(token===intent)status.textContent=floorLabel+' · The drawing footprint could not be verified.';
      });
    },
  };
}

