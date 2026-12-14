const rendererInitError = 'This browser could not start 3D (WebGL).';
const publicViewer = document.documentElement.dataset.atlasStandalone === '1';

function canStartWebGL2() {
  let context;
  try {
    context = document.createElement('canvas').getContext('webgl2', {
      antialias: !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent),
      alpha: false,
      preserveDrawingBuffer: false
    });
    return !!context && !context.isContextLost();
  } catch {
    return false;
  } finally {
    try { context?.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
  }
}

async function fallback(reason) {
  const { showFallback } = await import('../lib/b3d-webgl-fallback.js');
  showFallback(reason);
}

async function start() {
  if (publicViewer && !canStartWebGL2()) return fallback('no-webgl2');
  const { boot } = await import('../lib/b3d-core.js');
  await boot();
  if (publicViewer && !window.B3D?.ready &&
      document.getElementById('err')?.textContent === rendererInitError) {
    return fallback('renderer-init');
  }
  if(publicViewer && window.B3D?.ready){
    try { const {mountAtlasFloorInfo}=await import('../lib/b3d-atlas-floor-info.js'); mountAtlasFloorInfo(window.B3D); const {mountAtlasPane}=await import('../lib/atlas-pane.js'); mountAtlasPane(window.B3D); }
    catch { /* Floor Info is optional; leave the model and plan controls usable. */ }
  }
}

start().catch(e => {
  console.error(e);
  const el = document.querySelector('#err');
  if (el) {
    el.style.display = 'block';
    el.textContent = 'The Option 3L 3D viewer could not start.';
  }
});
