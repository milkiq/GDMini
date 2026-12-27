// The display server uses physical framebuffer pixels. Host rectangles and
// CSS env() insets are in logical pixels and must only be scaled once.
export function safePixels(canvas,rect,area){
  const x=canvas.width/rect.width,y=canvas.height/rect.height
  const px=n=>Math.max(0,Math.min(canvas.width,Math.round(n*x)))
  const py=n=>Math.max(0,Math.min(canvas.height,Math.round(n*y)))
  const left=px(area?.left??0),top=py(area?.top??0)
  const right=px(area?.right??((area?.left??0)+(area?.width??rect.width)))
  const bottom=py(area?.bottom??((area?.top??0)+(area?.height??rect.height)))
  return right>left&&bottom>top?{left,top,width:right-left,height:bottom-top}:
    {left:0,top:0,width:canvas.width,height:canvas.height}
}

export function browserArea(view,canvas,rect){
  const doc=view.document
  if(!doc?.body?.appendChild||!view.getComputedStyle)return safePixels(canvas,rect)
  const probe=doc.createElement('div')
  probe.style.cssText='position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'
  doc.body.appendChild(probe)
  try{
    const style=view.getComputedStyle(probe)
    return safePixels(canvas,rect,{
      left:(parseFloat(style.paddingLeft)||0)-rect.left,
      top:(parseFloat(style.paddingTop)||0)-rect.top,
      right:view.innerWidth-(parseFloat(style.paddingRight)||0)-rect.left,
      bottom:view.innerHeight-(parseFloat(style.paddingBottom)||0)-rect.top
    })
  }finally{probe.remove()}
}

export function haptics(sdk){
  return ms=>{
    if(!Number.isFinite(ms)||ms<=0)return
    try{
      const result=!sdk?window.navigator?.vibrate?.(Math.round(ms)):
        ms>=300&&sdk.vibrateLong?sdk.vibrateLong({}):
          sdk.vibrateShort?.({type:ms>=30?'heavy':ms>=15?'medium':'light'})
      result?.catch?.(()=>{})
    }catch{/* Haptics may be disabled by permissions or missing from this device. */}
  }
}
