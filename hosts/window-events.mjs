// Only coarse OS feature tags and the primary locale reach game code. Avoid
// fingerprinting APIs, high entropy hints and enumeration of other displays.
export function webFeatures(nav){
  const features=['web','web_noextensions']
  // These checks are independent in Godot Web. An Android browser can
  // report both web_android and web_linuxbsd.
  const name=nav?.userAgent||nav?.platform||''
  if(/Android/.test(name))features.push('web_android')
  if(/iPhone|iPod|iPad|iOS/.test(name))features.push('web_ios')
  if(/Mac/.test(name))features.push('web_macos')
  if(/Windows|^Win32/.test(name))features.push('web_windows')
  if(/Linux|X11|CrOS|BSD/.test(name))features.push('web_linuxbsd')
  return features
}
export function miniInfo(sdk,method){
  try{return sdk[method]?.()}catch{/* Optional SDK query may be unavailable. */}
}
export function miniFeatures(sdk,info){
  const name=info?.platform??miniInfo(sdk,'getDeviceInfo')?.platform??miniInfo(sdk,'getSystemInfoSync')?.platform??''
  return ['mobile',...(/ios/i.test(name)?['ios']:/android/i.test(name)?['android']:[])]
}

// Keep one small object across successive ViewportMappings. A callback always
// observes the new size and state, including changes while rendering is paused.
export function windowEvents(view,sdk,canvas){
  const doc=view?.document
  const state={focused:!doc?.hidden&&(doc?.hasFocus?.()??true),visible:!doc?.hidden,
    mouse:!!view,virtualKeyboard:!!sdk?.showKeyboard}
  if(view&&canvas?.style&&(typeof GDMINI_CURSOR_SHAPE==='undefined'||GDMINI_CURSOR_SHAPE)){
    const shapes=['default','text','pointer','crosshair','wait','progress','grab','grabbing','no-drop','ns-resize',
      'ew-resize','nesw-resize','nwse-resize','move','row-resize','col-resize','help']
    const update=()=>{canvas.style.cursor=state.mouseMode===1?'none':shapes[state.cursor??0]}
    state.setCursor=shape=>{
      if(!Number.isInteger(shape)||shape<0||shape>=shapes.length)return
      state.cursor=shape
      update()
    }
    state.setMouseMode=mode=>{
      if(mode!==0&&mode!==1)return
      state.mouseMode=mode
      update()
    }
  }
  if(view?.matchMedia&&(typeof GDMINI_DISPLAY_PREFERENCES==='undefined'||GDMINI_DISPLAY_PREFERENCES)){
    for(const [name,query] of [['dark','prefers-color-scheme: dark'],['reducedMotion','prefers-reduced-motion: reduce'],
      ['highContrast','prefers-contrast: more']]){
      const media=view.matchMedia('('+query+')')
      if(media)Object.defineProperty(state,name,{get:()=>media.matches})
    }
  }
  let listener,width,height,dpi,inside=false
  function focus(value){
    value=!!value&&state.visible
    if(state.focused===value)return
    state.focused=value
    listener?.(value?'focus_entered':'focus_exited')
  }
  function visible(value){
    if(state.visible===value)return
    state.visible=value
    if(!value)focus(false)
    listener?.(value?'resumed':'paused')
    if(value)focus(doc?.hasFocus?.()??true)
  }
  function mouse(value){
    if(inside===value)return
    inside=value
    listener?.(value?'mouse_entered':'mouse_exited')
  }
  function resize(canvas,ratio,info={},nextDpi){
    const first=width===undefined,changed=width!==canvas.width||height!==canvas.height
    const scaled=state.scale!==ratio||dpi!==nextDpi,prior=state.orientation
    width=canvas.width;height=canvas.height;dpi=nextDpi
    state.scale=ratio
    const pixels=(v,fallback)=>Number.isFinite(v)&&v>0?Math.max(1,Math.round(v*ratio)):fallback
    state.screenWidth=pixels(view?.screen?.width??info.screenWidth,width)
    state.screenHeight=pixels(view?.screen?.height??info.screenHeight,height)
    state.fullscreen=!!doc?.fullscreenElement
    state.orientation={'landscape-primary':0,'portrait-primary':1,'landscape-secondary':2,
      'portrait-secondary':3}[view?.screen?.orientation?.type]??(state.screenWidth>=state.screenHeight?0:1)
    if(first)return
    if(changed)listener?.('size_changed')
    if(scaled)listener?.('dpi_changed')
    if(prior!==state.orientation)listener?.('orientation_changed')
  }
  return {state,onWindowEvent(fn){listener=fn},focus,visible,mouse,resize}
}
