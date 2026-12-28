import {InputEventScreenTouch,InputEventScreenDrag,InputEventMouseButton,InputEventMouseMotion,InputEventKey} from '@gdmini/engine2d'
import {browserAudio} from './audio-browser.mjs'
import {saveStorage} from './storage.mjs'
import {networkPort} from './network.mjs'
import {browserArea,haptics} from './handheld.mjs'
import {canvasTarget,clock} from './canvas.mjs'
import {pointerZones} from './zones.mjs'
import {touchControls} from './touch-controls.mjs'
import {pollGamepads} from './gamepads.mjs'
import {browserSensors} from './sensors.mjs'
import {browserMIDI} from './midi.mjs'
import {listenActions} from './keyboard.mjs'
import {browserTextInput} from './text-input.mjs'
import {webFeatures,windowEvents} from './window-events.mjs'
import {buttonMask,modifiers,wheelInfo,doubleClicks,motionSamples,bufferMotion} from './pointer-details.mjs'
export function host(config){
  const canvas=document.querySelector('canvas')
  const touchscreen=window.navigator?.maxTouchPoints>0
  const platform={features:typeof GDMINI_HOST_FEATURES==='undefined'||GDMINI_HOST_FEATURES?
    webFeatures(window.navigator):['web'],touchscreen}
  const events=typeof GDMINI_WINDOW_EVENTS==='undefined'||GDMINI_WINDOW_EVENTS?windowEvents(window,undefined,canvas):undefined
  if(events)platform.windowState=events.state
  let midiDispatch
  if(typeof GDMINI_MIDI_BROWSER!=='undefined'&&GDMINI_MIDI_BROWSER)
    platform.midi=browserMIDI(window.navigator,event=>midiDispatch?.(event))
  if(typeof GDMINI_UI_LINK_BUTTON==='undefined'||GDMINI_UI_LINK_BUTTON)platform.openURI=uri=>{
    if(window.navigator?.userActivation?.isActive===false)return
    try{
      const url=new URL(uri)
      if(['https:','http:','mailto:'].includes(url.protocol)&&!url.username&&!url.password)
        window.open(url.href,'_blank','noopener,noreferrer')
    }catch{/* Ignore malformed or blocked links. */}
  }
  if(typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT)platform.textInput=browserTextInput(document)
  if(typeof GDMINI_USER_STORAGE==='undefined'||GDMINI_USER_STORAGE)platform.storage=saveStorage()
  if(typeof GDMINI_NETWORK==='undefined'||GDMINI_NETWORK)platform.network=networkPort()
  if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD)platform.vibrate=haptics()
  function resize(){
    const r=canvas.getBoundingClientRect(),d=window.devicePixelRatio||1
    if(!(r.width>0&&r.height>0)&&canvas.width&&canvas.height)return
    const width=Math.max(1,Math.round(r.width*d)),height=Math.max(1,Math.round(r.height*d))
    if(width!==canvas.width)canvas.width=width
    if(height!==canvas.height)canvas.height=height
    if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD){
      platform.safeArea=browserArea(window,canvas,r)
      platform.dpi=Math.max(96,Math.round(96*d))
    }
    events?.resize(canvas,d,undefined,platform.dpi)
  }
  resize();window.addEventListener('resize',resize)
  let observer
  if(events){
    window.visualViewport?.addEventListener?.('resize',resize)
    window.screen?.orientation?.addEventListener?.('change',resize)
    document.addEventListener?.('fullscreenchange',resize)
    if(window.ResizeObserver){
      observer=new window.ResizeObserver(resize)
      observer.observe(canvas)
    }
  }
  const sink=canvasTarget(canvas,()=>new Image(),config,()=>document.createElement('canvas'),GDMINI_IMAGES,
    typeof GDMINI_PLATFORM_LOCALE==='undefined'||GDMINI_PLATFORM_LOCALE?window.navigator?.language:undefined,
    platform)
  let controls,sensors
  if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS){
    controls=touchControls(sink,config.touch_controls,touchscreen)
    window.addEventListener('resize',controls.cancel)
  }
  return {...sink,onWindowEvent:events?.onWindowEvent,dispose(){
    sensors?.dispose()
    if(typeof GDMINI_MIDI_BROWSER!=='undefined'&&GDMINI_MIDI_BROWSER){
      midiDispatch=undefined
      platform.midi.close()
    }
    observer?.disconnect()
    window.removeEventListener?.('resize',resize)
    window.visualViewport?.removeEventListener?.('resize',resize)
    window.screen?.orientation?.removeEventListener?.('change',resize)
    document.removeEventListener?.('fullscreenchange',resize)
    events?.onWindowEvent(undefined)
    sink.dispose()
  },audio:typeof GDMINI_AUDIO!=='undefined'&&GDMINI_AUDIO?browserAudio(config.sync_looping_audio):undefined,start(frame,input,dispatch,scene){
    if(typeof GDMINI_MIDI_BROWSER!=='undefined'&&GDMINI_MIDI_BROWSER)midiDispatch=dispatch
    if(typeof GDMINI_BUFFERED_INPUT!=='undefined'&&GDMINI_BUFFERED_INPUT)dispatch=bufferMotion(input,dispatch)
    if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)frame=controls.attach(dispatch,scene,frame)
    const mouseInput=typeof GDMINI_MOUSE_INPUT!=='undefined'&&GDMINI_MOUSE_INPUT
    if(GDMINI_ACTIONS)listenActions(window,canvas,input,typeof GDMINI_EVENT_ACTIONS!=='undefined'&&GDMINI_EVENT_ACTIONS?
      (...args)=>dispatch(new InputEventKey(...args)):undefined,
      typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT?platform.textInput:undefined,GDMINI_TOUCH&&mouseInput,true)
    const dropZones=GDMINI_ZONES?pointerZones(window,canvas,config.zones,input):()=>{}
    const release=()=>{dropZones();if(input.releaseWindowInput)input.releaseWindowInput();else input.reset()}
    let hidden=!!document.hidden,cancel=release
    if(typeof GDMINI_SENSOR_FEEDS!=='undefined'&&GDMINI_SENSOR_FEEDS)
      sensors=browserSensors(input,window,GDMINI_SENSOR_FEEDS,hidden)
    if(GDMINI_TOUCH){
      const pointers=new Map()
      const buttons=new Map()
      const samples=typeof GDMINI_POINTER_DETAILS==='undefined'||GDMINI_POINTER_DETAILS?motionSamples():undefined
      let cursor,clicks=samples&&doubleClicks()
      function capture(id){
        try{canvas.setPointerCapture?.(id)}catch{/* A window listener will pick up the release. */}
      }
      function mouseButtons(id,p,e,mask,canceled){
        let current=buttons.get(id)??0
        if(mask)buttons.set(id,mask)
        else buttons.delete(id)
        cursor=p
        for(const button of [1,2,3,8,9]){
          const bit=1<<(button-1)
          if(!((current^mask)&bit))continue
          const down=!!(mask&bit)
          current^=bit
          dispatch(new InputEventMouseButton(p,button,down,canceled,false,p,current,modifiers(e),1,
            down&&clicks?.(e,button,p,sink.mapping())))
        }
      }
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
              capture(id)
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
            const mask=buttonMask(e.buttons),relative=p.minus(cursor??p)
            // Pointer Events reports secondary button changes on a held
            // pointer as pointermove, without another pointerdown/up pair.
            if(previous&&mask&&mask!==buttons.get(id))mouseButtons(id,p,e,mask,false)
            const motion=new InputEventMouseMotion(p,relative,mask,false,p,modifiers(e))
            dispatch(samples?.apply(id,motion,sink.mapping(),e)??motion)
            cursor=p
          }else if(previous){
            const drag=new InputEventScreenDrag(p,id,p.minus(previous))
            dispatch(samples?.apply(id,drag,sink.mapping(),e)??drag)
          }
          return
        }
        if(down){
          if(mouse&&![0,1,2,3,4].includes(e.button))return
          pointers.set(id,p);capture(id)
          if(!mouse)samples?.begin(id,e)
        }else if(!pointers.delete(id))return
        else if(!mouse)samples?.end(id)
        if(mouse){
          const mask=down?buttonMask(e.buttons)||1<<([1,3,2,8,9][e.button]-1):0
          mouseButtons(id,p,e,mask,!down&&e.type!=='pointerup')
          if((typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT)&&down&&platform.textInput.editing())e.preventDefault?.()
          return
        }
        dispatch(new InputEventScreenTouch(p,id,down,!down&&e.type!=='pointerup'))
        if((typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT)&&down&&platform.textInput.editing())e.preventDefault?.()
      }
      for(const kind of ['pointerdown','pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(kind,pointer)
      if(mouseInput){
        window.addEventListener('pointermove',e=>{if(e.target!==canvas&&pointers.has(e.pointerId))pointer(e)})
        canvas.addEventListener('pointermove',pointer)
        canvas.addEventListener('contextmenu',e=>e.preventDefault?.())
      }
      for(const kind of ['pointerup','pointercancel'])window.addEventListener(kind,e=>{
        if(e.target!==canvas&&pointers.has(e.pointerId))pointer(e)
      })
      if((typeof GDMINI_WHEEL==='undefined'||GDMINI_WHEEL)&&mouseInput)canvas.addEventListener('wheel',e=>{
        if(hidden||document.hidden||(!e.deltaY&&!e.deltaX)||e.ctrlKey||e.metaKey)return
        const rect=canvas.getBoundingClientRect()
        if(!rect.width||!rect.height)return
        const p=sink.mapping().fromClient(e.clientX,e.clientY,rect)
        const {button,factor}=wheelInfo(e)
        for(const pressed of [true,false])
          dispatch(new InputEventMouseButton(p,button,pressed,false,false,p,
            buttonMask(e.buttons)|(pressed?1<<(button-1):0),modifiers(e),factor))
        e.preventDefault?.()
      },{passive:false})
      cancel=()=>{
        if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)controls.cancel()
        for(const [id,p] of pointers){
          if(mouseInput&&buttons.has(id))mouseButtons(id,p,{},0,true)
          else dispatch(new InputEventScreenTouch(p,id,false,true))
        }
        buttons.clear();cursor=undefined;samples?.clear()
        if(samples)clicks=doubleClicks()
        pointers.clear();release()
      }
      // Some mobile webviews send touchcancel without pointercancel.
      document.addEventListener('touchcancel',e=>{if(!e?.touches?.length)cancel()},true)
    }
    window.addEventListener('blur',()=>{cancel();events?.focus(false)})
    if(events){
      window.addEventListener('focus',()=>events.focus(true))
      for(const kind of ['pointerenter','pointerleave'])canvas.addEventListener(kind,e=>{
        if(e.pointerType!=='touch')events.mouse(kind==='pointerenter')
      })
    }
    const poll=(typeof GDMINI_GAMEPAD==='undefined'||GDMINI_GAMEPAD)&&input.map&&
      typeof window.navigator?.getGamepads==='function'&&pollGamepads(input)
    const pause=clock(fn=>requestAnimationFrame(fn),elapsed=>{
      if((typeof GDMINI_GAMEPAD==='undefined'||GDMINI_GAMEPAD)&&poll&&
        (!input.ignore_joypad_on_unfocused_application||(events?.state.focused??document.hasFocus?.()??true)))
        poll(window.navigator.getGamepads())
      return frame(elapsed)
    })
    function visibility(value){
      if(hidden===value)return
      hidden=value;pause(hidden);sensors?.pause(hidden)
      if(hidden){
        cancel()
        if(typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT)platform.textInput.dismiss()
      }
      else resize()
      events?.visible(!hidden)
    }
    if(hidden)pause(true)
    document.addEventListener('visibilitychange',()=>visibility(!!document.hidden))
    window.addEventListener('pagehide',()=>visibility(true))
    window.addEventListener('pageshow',()=>visibility(!!document.hidden))
  }}
}
