import {WebGL2Renderer} from '@gdmini/engine2d'

// Each exported game owns just one backend. Prefer WebGL2 and fall back to
// WebGL1 on hosts (such as Douyin DevTools Helium or older mobile clients)
// where getContext('webgl2') returns null.
export function createWebGL(canvas,lookup,clear){
  const opts={alpha:false,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:false}
  const gl=canvas.getContext('webgl2',opts)||canvas.getContext('webgl',opts)||canvas.getContext('experimental-webgl',opts)
  if(!gl)throw Error('WebGL unavailable on this host. Export with --renderer canvas2d.')
  const renderer=new WebGL2Renderer(gl,lookup,clear)
  const lost=e=>{e?.preventDefault?.();renderer.contextLost()}
  const restored=()=>renderer.contextRestored()
  canvas.addEventListener?.('webglcontextlost',lost)
  canvas.addEventListener?.('webglcontextrestored',restored)
  const dispose=()=>{canvas.removeEventListener?.('webglcontextlost',lost)
    canvas.removeEventListener?.('webglcontextrestored',restored);renderer.dispose()}
  return {present:(view,items)=>renderer.present(view,items),dispose,
    preloadTexture:key=>renderer.preloadTexture(key),
    releaseTexture:typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES?
      key=>renderer.releaseTexture(key):undefined}
}
