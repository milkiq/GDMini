import {InputEventScreenTouch,InputEventScreenDrag,InputEventMouseButton,InputEventMouseMotion} from '../dist/ports.js'
import {buttonMask,modifiers,wheelInfo,doubleClicks,motionSamples} from './pointer-details.mjs'

// SceneTree owns touch <-> mouse emulation. Keep one physical contact per ID,
// including while a drag is captured outside the drawable area.
export function spatialInput(canvas,sdk,on,point,dispatch,view){
  const active=new Map()
  const samples=typeof GDMINI_POINTER_DETAILS==='undefined'||GDMINI_POINTER_DETAILS?motionSamples():undefined
  let cursor,clicks=samples&&doubleClicks()
  function position(t){
    const x=t.clientX??t.x,y=t.clientY??t.y
    if(Number.isFinite(x)&&Number.isFinite(y))return point(x,y)
  }
  function press(id,p,button,e){
    if(!p||id==null||active.has(id))return
    active.set(id,{p,button})
    if(button){
      cursor=p
      dispatch(new InputEventMouseButton(p,button,true,false,false,p,buttonMask(e.buttons)||1<<(button-1),
        modifiers(e),1,clicks?.(e,button,p,view?.())))
    }else{
      samples?.begin(id,e)
      dispatch(new InputEventScreenTouch(p,id,true))
    }
  }
  function move(id,p,e,clock=e){
    const state=active.get(id)
    if(!state||!p)return
    const relative=p.minus(state.p)
    state.p=p
    if(state.button){
      cursor=p
      const motion=new InputEventMouseMotion(p,relative,buttonMask(e.buttons)||1<<(state.button-1),false,p,modifiers(e))
      dispatch(samples?.apply(id,motion,view?.(),e)??motion)
    }else{
      const drag=new InputEventScreenDrag(p,id,relative)
      dispatch(samples?.apply(id,drag,view?.(),e,clock)??drag)
    }
  }
  function release(id,p,canceled,e={}){
    const state=active.get(id)
    if(!state)return
    active.delete(id)
    p??=state.p
    if(state.button){
      cursor=p
      dispatch(new InputEventMouseButton(p,state.button,false,canceled,false,p,buttonMask(e.buttons),modifiers(e)))
    }else{
      samples?.end(id)
      dispatch(new InputEventScreenTouch(p,id,false,canceled))
    }
  }
  function cancel(){
    for(const id of active.keys())release(id,undefined,true)
    cursor=undefined
    samples?.clear()
    if(samples)clicks=doubleClicks()
  }
  if(sdk){
    const changed=e=>e.changedTouches?.length?e.changedTouches:e.touches??[]
    on(sdk,'TouchStart',e=>{
      for(const t of changed(e))press(t.identifier,position(t),0,e)
    })
    on(sdk,'TouchMove',e=>{
      for(const t of changed(e))move(t.identifier,position(t),t,e)
    })
    on(sdk,'TouchEnd',e=>{
      if(e?.changedTouches?.length){
        for(const t of e.changedTouches)release(t.identifier,position(t),false)
      }else{
        const remaining=new Set((e?.touches??[]).map(t=>t.identifier))
        for(const id of active.keys())if(!remaining.has(id))release(id,undefined,false)
      }
    })
    on(sdk,'TouchCancel',e=>{
      if(!e?.changedTouches?.length)return cancel()
      for(const t of e.changedTouches)release(t.identifier,position(t),true)
    })
  }else{
    on(canvas,'pointerdown',e=>{
      const button=e.pointerType==='mouse'?[1,3,2,8,9][e.button]:0
      if(button===undefined)return
      press(e.pointerId,position(e),button,e)
      try{canvas.setPointerCapture?.(e.pointerId)}catch{/* Window listeners still catch the release. */}
    })
    function motion(e){
      const id=e.pointerId,p=position(e)
      if(!p)return
      const state=active.get(id)
      if(state?.button&&e.buttons!==undefined&&!(buttonMask(e.buttons)&(1<<(state.button-1))))release(id,p,true,e)
      else if(state)move(id,p,e)
      else if(e.pointerType==='mouse'&&!e.buttons){
        const motion=new InputEventMouseMotion(p,p.minus(cursor??p),0,false,p,modifiers(e))
        dispatch(samples?.apply(id,motion,view?.(),e)??motion)
        cursor=p
      }
    }
    if(typeof GDMINI_WHEEL==='undefined'||GDMINI_WHEEL)on(canvas,'wheel',e=>{
      if((!e.deltaX&&!e.deltaY)||e.ctrlKey||e.metaKey)return
      const p=position(e)
      if(!p)return
      const {button,factor}=wheelInfo(e)
      for(const pressed of [true,false])dispatch(new InputEventMouseButton(p,button,pressed,false,false,p,
        buttonMask(e.buttons)|(pressed?1<<(button-1):0),modifiers(e),factor))
      e.preventDefault?.()
    })
    on(canvas,'pointermove',motion)
    on(window,'pointermove',e=>{if(e.target!==canvas&&active.has(e.pointerId))motion(e)})
    for(const target of [canvas,window]){
      on(target,'pointerup',e=>release(e.pointerId,position(e),false,e))
      on(target,'pointercancel',e=>release(e.pointerId,undefined,true))
    }
    on(canvas,'lostpointercapture',e=>release(e.pointerId,undefined,true))
    on(window,'blur',cancel)
    on(canvas,'contextmenu',e=>e.preventDefault())
  }
  return cancel
}
