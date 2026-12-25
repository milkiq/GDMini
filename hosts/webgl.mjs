import {WebGL2Renderer} from '@gdmini/engine2d'

// Each exported game owns just one backend. A missing GL2 context is an
// actionable host error; creating a 2D context first would lock this canvas.
export function createWebGL(canvas,lookup,clear){
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,
    stencil:false,preserveDrawingBuffer:false})
  if(!gl)throw Error('WebGL2 unavailable on this host. Export with --renderer canvas2d.')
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
