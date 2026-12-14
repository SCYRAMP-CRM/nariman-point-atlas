// Keep WebGL code and its imports off the no-WebGL path.
const rendererInitError = 'This browser could not start 3D (WebGL).';
const publicViewer = document.documentElement.dataset.option3jStandalone === '1';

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
    // Do not reserve a context or bind attributes on the real renderer canvas.
    try { context?.getExtension('WEBGL_lose_context')?.loseContext(); } catch {}
  }
}

async function fallback(reason) {
  const { showFallback } = await import('../lib/b3d-3j-webgl-fallback.js');
  showFallback(reason);
}

async function start() {
  if (publicViewer && !canStartWebGL2()) return fallback('no-webgl2');
  const { boot } = await import('../lib/b3d-core.js');
  await boot();
  // The existing core handles this precise constructor error without rejecting boot().
  if (publicViewer && !window.B3D?.ready &&
      document.getElementById('err')?.textContent === rendererInitError) {
    return fallback('renderer-init');
  }
}

start().catch(e => {
  console.error(e);
  const el = document.querySelector('#err');
  if (el) {
    el.style.display = 'block';
    el.textContent = 'The Option 3J 3D viewer could not start.';
  }
});
