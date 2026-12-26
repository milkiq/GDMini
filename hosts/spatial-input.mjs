import {InputEventScreenTouch,InputEventScreenDrag,InputEventMouseButton,InputEventMouseMotion} from '../dist/ports.js'

// SceneTree owns touch <-> mouse emulation. Keep one physical contact per ID,
// including while a drag is captured outside the drawable area.
export function spatialInput(canvas,sdk,on,point,dispatch){
  const active=new Map()
  let cursor
  function position(t){
    const x=t.clientX??t.x,y=t.clientY??t.y
    if(Number.isFinite(x)&&Number.isFinite(y))return point(x,y)
  }
  function press(id,p,button,e){
    if(!p||active.has(id))return
    active.set(id,{p,button})
    if(button){
      cursor=p
      dispatch(new InputEventMouseButton(p,button,true,false,false,p,e.buttons||1<<(button-1),
        {alt:e.altKey,ctrl:e.ctrlKey,shift:e.shiftKey,meta:e.metaKey}))
    }else dispatch(new InputEventScreenTouch(p,id,true))
  }
  function move(id,p){
    const state=active.get(id)
    if(!state||!p)return
    const relative=p.minus(state.p)
    state.p=p
    if(state.button){
      cursor=p
      dispatch(new InputEventMouseMotion(p,relative,1<<(state.button-1)))
    }else dispatch(new InputEventScreenDrag(p,id,relative))
  }
  function release(id,p,canceled){
    const state=active.get(id)
    if(!state)return
    active.delete(id)
    p??=state.p
    if(state.button){
      cursor=p
      dispatch(new InputEventMouseButton(p,state.button,false,canceled))
    }else dispatch(new InputEventScreenTouch(p,id,false,canceled))
  }
  function cancel(){
    for(const id of active.keys())release(id,undefined,true)
    cursor=undefined
  }
  if(sdk){
    const changed=e=>e.changedTouches?.length?e.changedTouches:e.touches??[]
    on(sdk,'TouchStart',e=>{
      for(const t of changed(e))press(t.identifier,position(t))
    })
    on(sdk,'TouchMove',e=>{
      for(const t of changed(e))move(t.identifier,position(t))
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
      const button=e.pointerType==='mouse'?[1,3,2][e.button]:0
      if(button===undefined)return
      press(e.pointerId,position(e),button,e)
      try{canvas.setPointerCapture?.(e.pointerId)}catch{/* Window listeners still catch the release. */}
    })
    function motion(e){
      const id=e.pointerId,p=position(e)
      if(!p)return
      const state=active.get(id)
      if(state?.button&&e.buttons!==undefined&&!(e.buttons&(1<<(state.button-1))))release(id,p,true)
      else if(state)move(id,p)
      else if(e.pointerType==='mouse'&&!e.buttons){
        dispatch(new InputEventMouseMotion(p,p.minus(cursor??p)))
        cursor=p
      }
    }
    on(canvas,'pointermove',motion)
    on(window,'pointermove',e=>{if(e.target!==canvas&&active.has(e.pointerId))motion(e)})
    for(const target of [canvas,window]){
      on(target,'pointerup',e=>release(e.pointerId,position(e),false))
      on(target,'pointercancel',e=>release(e.pointerId,undefined,true))
    }
    on(canvas,'lostpointercapture',e=>release(e.pointerId,undefined,true))
    on(window,'blur',cancel)
    on(canvas,'contextmenu',e=>e.preventDefault())
  }
  return cancel
}
