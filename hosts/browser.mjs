import {InputEventScreenTouch,InputEventScreenDrag,InputEventMouseButton,InputEventMouseMotion,InputEventKey} from '@gdmini/engine2d'
import {browserAudio} from './audio-browser.mjs'
import {saveStorage} from './storage.mjs'
import {browserArea,haptics} from './handheld.mjs'
import {canvasTarget,clock} from './canvas.mjs'
import {pointerZones} from './zones.mjs'
import {touchControls} from './touch-controls.mjs'
import {pollGamepads} from './gamepads.mjs'
import {listenActions} from './keyboard.mjs'
export function host(config){
  const canvas=document.querySelector('canvas')
  const touchscreen=window.navigator?.maxTouchPoints>0
  const platform={features:['web'],touchscreen}
  if(typeof GDMINI_USER_STORAGE==='undefined'||GDMINI_USER_STORAGE)platform.storage=saveStorage()
  if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD)platform.vibrate=haptics()
  function resize(){
    const r=canvas.getBoundingClientRect(),d=window.devicePixelRatio||1
    const width=Math.max(1,Math.round(r.width*d)),height=Math.max(1,Math.round(r.height*d))
    if(width!==canvas.width)canvas.width=width
    if(height!==canvas.height)canvas.height=height
    if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD){
      platform.safeArea=browserArea(window,canvas,r)
      platform.dpi=Math.round((touchscreen?160:96)*d)
    }
  }
  resize();window.addEventListener('resize',resize)
  const sink=canvasTarget(canvas,()=>new Image(),config,()=>document.createElement('canvas'),GDMINI_IMAGES,
    typeof GDMINI_TRANSLATION!=='undefined'&&GDMINI_TRANSLATION?window.navigator?.language:undefined,
    platform)
  let controls
  if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS){
    controls=touchControls(sink,config.touch_controls,touchscreen)
    window.addEventListener('resize',controls.cancel)
  }
  return {...sink,audio:typeof GDMINI_AUDIO!=='undefined'&&GDMINI_AUDIO?browserAudio(config.sync_looping_audio):undefined,start(frame,input,dispatch,scene){
    if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)frame=controls.attach(dispatch,scene,frame)
    if(GDMINI_ACTIONS)listenActions(window,canvas,input,typeof GDMINI_EVENT_ACTIONS!=='undefined'&&GDMINI_EVENT_ACTIONS?
      (...args)=>dispatch(new InputEventKey(...args)):undefined)
    const dropZones=GDMINI_ZONES?pointerZones(window,canvas,config.zones,input):()=>{}
    let hidden=!!document.hidden,cancel=()=>{dropZones();input.reset()}
    if(GDMINI_TOUCH){
      const pointers=new Map()
      const mouseInput=typeof GDMINI_MOUSE_INPUT!=='undefined'&&GDMINI_MOUSE_INPUT
      const buttons=new Map()
      let cursor
      function pointer(e){
        if(hidden)return
        // A browser may expose hidden=true before visibilitychange, then
        // synthesize pointerup as it takes the contact away from the page.
        if(document.hidden){cancel();return}
        const down=e.type==='pointerdown',id=e.pointerId
        if(down&&pointers.has(id))return
        const mouse=mouseInput&&(e.pointerType==='mouse'||buttons.has(id))
        const r=canvas.getBoundingClientRect()
        const valid=r.width>0&&r.height>0&&Number.isFinite(e.clientX)&&Number.isFinite(e.clientY)
        const p=valid&&e.type!=='lostpointercapture'?sink.mapping().fromClient(e.clientX,e.clientY,r):pointers.get(id)
        if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS&&e.pointerType!=='mouse'){
          if(down){
            if(valid&&e.pointerType==='touch'&&controls.begin(id,p)){
              canvas.setPointerCapture(id)
              return
            }
          }else if(e.type==='pointermove'?controls.move(id,p):controls.end(id,p,e.type!=='pointerup'))return
        }
        if(!p||down&&!valid)return
        if(mouseInput&&e.type==='pointermove'){
          if(!valid)return
          const previous=pointers.get(id)
          if(previous)pointers.set(id,p)
          if(mouse){
            dispatch(new InputEventMouseMotion(p,p.minus(cursor??p),e.buttons??0))
            cursor=p
          }else if(previous)dispatch(new InputEventScreenDrag(p,id,p.minus(previous)))
          return
        }
        if(down){pointers.set(id,p);canvas.setPointerCapture(id)}
        else if(!pointers.delete(id))return
        if(mouse){
          const button=down?[1,3,2][e.button]:buttons.get(id)
          if(!button)return
          if(down)buttons.set(id,button);else buttons.delete(id)
          cursor=p
            dispatch(new InputEventMouseButton(p,button,down,!down&&e.type!=='pointerup',false,p,e.buttons,
              {alt:e.altKey,ctrl:e.ctrlKey,shift:e.shiftKey,meta:e.metaKey}))
          return
        }
        dispatch(new InputEventScreenTouch(p,id,down,!down&&e.type!=='pointerup'))
      }
      for(const kind of ['pointerdown','pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(kind,pointer)
      if(mouseInput)canvas.addEventListener('pointermove',pointer)
      cancel=()=>{
        if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)controls.cancel()
        for(const [id,p] of pointers){
          if(mouseInput&&buttons.has(id))dispatch(new InputEventMouseButton(p,buttons.get(id),false,true))
          else dispatch(new InputEventScreenTouch(p,id,false,true))
        }
        buttons.clear();cursor=undefined
        pointers.clear();dropZones();input.reset()
      }
      window.addEventListener('blur',cancel)
      // Some mobile webviews send touchcancel without pointercancel.
      document.addEventListener('touchcancel',e=>{if(!e?.touches?.length)cancel()},true)
    }
    const poll=(typeof GDMINI_GAMEPAD==='undefined'||GDMINI_GAMEPAD)&&input.map?.hasJoypads&&
      typeof navigator?.getGamepads==='function'&&pollGamepads(input)
    const pause=clock(fn=>requestAnimationFrame(fn),elapsed=>{
      if(poll)poll(navigator.getGamepads())
      frame(elapsed)
    })
    function visibility(value){
      if(hidden===value)return
      hidden=value;pause(hidden)
      if(hidden)cancel()
      else resize()
    }
    if(hidden)pause(true)
    document.addEventListener('visibilitychange',()=>visibility(!!document.hidden))
    window.addEventListener('pagehide',()=>visibility(true))
    window.addEventListener('pageshow',()=>visibility(!!document.hidden))
  }}
}
