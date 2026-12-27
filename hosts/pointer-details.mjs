import {Vector2} from '../dist/value.js'

export function modifiers(e){
  return {alt:!!e.altKey,ctrl:!!e.ctrlKey,shift:!!e.shiftKey,meta:!!e.metaKey}
}
// Keep click/key delivery synchronous for browser user gestures. When a
// script selects accumulated input, merge compatible motion until the next
// frame, a discrete transition or an explicit Input.flush_buffered_events().
export function bufferMotion(input,dispatch){
  return (event,virtual)=>{
    if(!virtual&&input.use_accumulated_input&&'relative' in event)input.queueHostMotion(event)
    else{
      input.flush_buffered_events()
      dispatch(event,virtual)
    }
  }
}
// DOM auxiliary buttons start at bit 3. Godot reserves bits 3..6 for wheels.
export function buttonMask(buttons){return (buttons&7)|((buttons&24)<<4)}
export function wheelInfo(e){
  const button=e.deltaY?e.deltaY<0?4:5:e.deltaX>0?6:7
  const factor=Math.abs(e.deltaY||e.deltaX)*Math.fround([.03,.3,1][e.deltaMode]??.03)
  return {button,factor}
}
const stamp=e=>Number.isFinite(e?.timeStamp)?e.timeStamp:Date.now()
export function doubleClicks(){
  let last
  return (e,button,p,view)=>{
    const t=stamp(e),px=view?.toPixels(p)??p
    const matched=last?.button===button&&t>=last.t&&t-last.t<400&&
      Math.hypot(px.x-last.px.x,px.y-last.px.y)<5
    last=matched?undefined:{button,t,px}
    return matched
  }
}

// Godot samples pointer velocity over at least 100 ms and resets after a
// three second gap. Keep a separate accumulator for each active contact.
export function motionSamples(){
  const samples=new Map()
  function begin(id,e){
    const t=stamp(e)
    const state={t,start:t,velocity:new Vector2(),screenVelocity:new Vector2(),
      total:new Vector2(),screenTotal:new Vector2()}
    samples.set(id,state)
    return state
  }
  function apply(id,event,view,e,clock=e){
    const d=event.relative,m=view?.matrix,t=stamp(clock)
    event.screen_relative=m?new Vector2(d.x*m[0],d.y*m[3]):d
    const pressure=e.pressure??e.force
    if(Number.isFinite(pressure))event.pressure=Math.min(1,Math.max(0,pressure))
    if(Number.isFinite(e.tiltX)&&Number.isFinite(e.tiltY))
      event.tilt=new Vector2(e.tiltX/90,e.tiltY/90)
    event.pen_inverted=e.pointerType==='pen'&&(e.button===5||!!(e.buttons&32))
    let state=samples.get(id)
    if(!state||t<state.t||t-state.t>3000)state=begin(id,clock)
    state.t=t
    state.total=state.total.plus(d)
    state.screenTotal=state.screenTotal.plus(event.screen_relative)
    if(t-state.start>=100){
      const factor=1000/(t-state.start)
      state.velocity=state.total.times(factor)
      state.screenVelocity=state.screenTotal.times(factor)
      state.start=t
      state.total=new Vector2()
      state.screenTotal=new Vector2()
    }
    event.velocity=state.velocity
    event.screen_velocity=state.screenVelocity
    return event
  }
  return {begin,apply,end:id=>samples.delete(id),clear:()=>samples.clear()}
}
