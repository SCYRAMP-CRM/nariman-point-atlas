import {readRelease,releaseNote} from './option3j-release.js';
import {mountDirectory, directoryHref} from './b3d-3j-directory.js';

// Landing owns its markup. This adapter wires the same directory as the 3D toolbar.
const host=document.querySelector('[data-3j-tools]');
if(host) {
  let directory, release;
  const status=host.querySelector('[data-3j-status]');
  const mode=()=>new URL(location.href).searchParams.get('browse');
  function historyMode(value,replace=false) {
    const u=new URL(location.href);
    if(value)u.searchParams.set('browse',value);else u.searchParams.delete('browse');
    history[replace?'replaceState':'pushState'](null,'',u.href);
  }
  async function sync(opener) {
    const v=mode();
    if(v!=='search' && v!=='requirements'){directory?.hide();return;}
    try {
      release ||= await readRelease();
      if(v!==mode())return;
      directory ||= mountDirectory({release,client:true,onClose:()=>{historyMode(null,true);directory.hide();}});
      directory.show(v,opener);
    } catch { if(status)status.textContent='The requirement directory is unavailable. Try again.'; }
  }
  host.addEventListener('click',e=>{
    const button=e.target.closest('button[data-3j-browse]');if(!button)return;
    historyMode(button.dataset.j3Browse || button.getAttribute('data-3j-browse'),!!mode());sync(button);
  });
  window.addEventListener('popstate',()=>sync());
  readRelease().then(r=>{
    release=r;
    if(status)status.textContent=releaseNote(r);
    // Floor links created by the landing later can use directoryHref for issue-bound navigation.
    for(const a of document.querySelectorAll('a[data-3j-level]')){
      const lvl=Number(a.getAttribute('data-3j-level'));
      if(Number.isInteger(lvl)&&lvl>=-3&&lvl<=59)a.href=directoryHref(r,{lvl,kind:'floor'},true);
    }
    return sync();
  }).catch(()=>{if(status)status.textContent='The drawing release could not be loaded.';});
}
