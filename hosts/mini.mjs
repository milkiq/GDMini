import {InputEventScreenTouch,InputEventScreenDrag} from '@gdmini/engine2d'
import {douyinAudio} from './audio-douyin.mjs'
import {saveStorage} from './storage.mjs'
import {networkPort} from './network.mjs'
import {safePixels,haptics} from './handheld.mjs'
import {zoneInput} from './zones.mjs'
import {touchControls} from './touch-controls.mjs'
import {canvasTarget,clock} from './canvas.mjs'
import {miniTextInput} from './text-input.mjs'
import {miniSensors} from './sensors.mjs'
import {windowEvents,miniFeatures} from './window-events.mjs'
import {motionSamples,bufferMotion} from './pointer-details.mjs'
export function miniHost(config,sdk){
  const canvas=sdk.createCanvas()
  const platform={touchscreen:true}
  const events=typeof GDMINI_WINDOW_EVENTS==='undefined'||GDMINI_WINDOW_EVENTS?windowEvents(undefined,sdk):undefined
  if(events)platform.windowState=events.state
  if(typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT)platform.textInput=miniTextInput(sdk)
  if(typeof GDMINI_USER_STORAGE==='undefined'||GDMINI_USER_STORAGE)platform.storage=saveStorage(sdk)
  if(typeof GDMINI_NETWORK==='undefined'||GDMINI_NETWORK)platform.network=networkPort(sdk)
  if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD)platform.vibrate=haptics(sdk)
  let rect,locale,controls,sensors
  function resize(event={}){
    const info=typeof sdk.getWindowInfo==='function'?sdk.getWindowInfo():sdk.getSystemInfoSync()
    if(!platform.features)platform.features=typeof GDMINI_HOST_FEATURES==='undefined'||GDMINI_HOST_FEATURES?
      miniFeatures(sdk,info):['mobile']
    if((typeof GDMINI_PLATFORM_LOCALE==='undefined'||GDMINI_PLATFORM_LOCALE)&&!locale)
      locale=info.language||sdk.getAppBaseInfo?.()?.language||sdk.getSystemInfoSync?.()?.language
    const width=event.windowWidth??info.windowWidth,height=event.windowHeight??info.windowHeight
    const d=event.pixelRatio??info.pixelRatio??1
    if(![width,height,d].every(n=>Number.isFinite(n)&&n>0)){
      if(rect)return
      throw Error('Invalid host surface')
    }
    if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)controls?.cancel()
    rect={width,height,left:0,top:0}
    const x=Math.max(1,Math.round(width*d)),y=Math.max(1,Math.round(height*d))
    if(canvas.width!==x)canvas.width=x
    if(canvas.height!==y)canvas.height=y
    if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD){
      platform.safeArea=safePixels(canvas,rect,event.safeArea??info.safeArea)
      const dpi=event.dpi??info.dpi
      platform.dpi=Math.round(Number.isFinite(dpi)&&dpi>0?dpi:160*d)
    }
    events?.resize(canvas,d,{screenWidth:event.screenWidth??info.screenWidth,
      screenHeight:event.screenHeight??info.screenHeight},platform.dpi)
  }
  resize()
  if(typeof sdk.onWindowResize==='function')sdk.onWindowResize(resize)
  const sink=canvasTarget(canvas,()=>sdk.createImage(),config,()=>sdk.createCanvas(),undefined,locale,platform)
  if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)
    controls=touchControls(sink,config.touch_controls,true)
  return {...sink,onWindowEvent:events?.onWindowEvent,dispose(){
    sensors?.dispose()
    sdk.offWindowResize?.(resize)
    events?.onWindowEvent(undefined)
    sink.dispose()
  },audio:typeof GDMINI_AUDIO!=='undefined'&&GDMINI_AUDIO?douyinAudio(sdk,config.sync_looping_audio):undefined,
    ...(typeof GDMINI_PACKAGES!=='undefined'&&GDMINI_PACKAGES?{onMemoryWarning:fn=>sdk.onMemoryWarning?.(fn)}:{}),
    start(frame,input,dispatch,scene){
    const buffered=typeof GDMINI_BUFFERED_INPUT!=='undefined'&&GDMINI_BUFFERED_INPUT
    if(buffered)dispatch=bufferMotion(input,dispatch)
    if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)frame=controls.attach(dispatch,scene,frame)
    let hidden=false,cancel=()=>input.reset(),flushDrags=()=>{}
    if(typeof GDMINI_SENSOR_FEEDS!=='undefined'&&GDMINI_SENSOR_FEEDS)
      sensors=miniSensors(input,sdk,GDMINI_SENSOR_FEEDS)
    if(GDMINI_TOUCH||GDMINI_ZONES){
      const zones=GDMINI_ZONES?zoneInput(config.zones,input):null
      const active=new Map(),pendingDrags=new Map(),movedInFrame=new Set()
      const samples=typeof GDMINI_POINTER_DETAILS==='undefined'||GDMINI_POINTER_DETAILS?motionSamples():undefined
      function sendDrag(id,p,relative,t,event){
        const drag=new InputEventScreenDrag(p,id,relative)
        dispatch(samples?.apply(id,drag,sink.mapping(),t,event)??drag)
      }
      flushDrags=()=>{
        movedInFrame.clear()
        if(!pendingDrags.size)return
        for(const [id,d] of pendingDrags){
          pendingDrags.delete(id)
          if(active.has(id))sendDrag(id,d.p,d.relative,d.t,d.event)
        }
      }
      function touches(event,pressed,canceled=false){
        if(hidden)return
        const changed=event?.changedTouches??(pressed?event?.touches:null)??[]
        flushDrags()
        if(!pressed&&(!changed.length||changed.some(t=>t.identifier==null))){
          // No contact can be identified as an intentional release.
          if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)controls.cancel()
          zones?.cancel()
          if(GDMINI_TOUCH)for(const [id,p] of active)dispatch(new InputEventScreenTouch(p,id,false,true))
          active.clear();samples?.clear()
          return
        }
        for(const t of changed){
          const id=t.identifier
          // The IDE may report two starts for the same contact. Only an end
          // or cancel can re-arm its ID. Other fingers are independent.
          if(id==null||pressed&&active.has(id))continue
          const x=t.clientX??t.x,y=t.clientY??t.y,valid=Number.isFinite(x)&&Number.isFinite(y)
          if(zones){
            if(pressed&&valid)zones.update(id,x/rect.width,y/rect.height,true)
            else zones.end(id)
          }
          if(!GDMINI_TOUCH)continue
          const p=valid?sink.mapping().fromClient(x,y,rect):active.get(id)
          if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS){
            if(pressed?valid&&controls.begin(id,p):controls.end(id,p,canceled))continue
          }
          if(!p||pressed&&!valid)continue
          if(pressed){active.set(id,p);samples?.begin(id,event)}
          else if(!active.delete(id))continue
          else samples?.end(id)
          dispatch(new InputEventScreenTouch(p,id,pressed,canceled))
        }
      }
      sdk.onTouchStart(event=>touches(event,true))
      const drag=typeof GDMINI_MOUSE_INPUT!=='undefined'&&GDMINI_MOUSE_INPUT
      if((zones||drag)&&typeof sdk.onTouchMove==='function')sdk.onTouchMove(event=>{
        if(hidden)return
        for(const t of event.changedTouches??event.touches??[]){
          const previous=active.get(t.identifier)
          const x=t.clientX??t.x,y=t.clientY??t.y,valid=Number.isFinite(x)&&Number.isFinite(y)
          if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS){
            if(controls.move(t.identifier,valid?sink.mapping().fromClient(x,y,rect):undefined))continue
          }
          if(!valid)continue
          zones?.update(t.identifier,x/rect.width,y/rect.height)
          if(!drag||!previous)continue
          const p=sink.mapping().fromClient(x,y,rect)
          active.set(t.identifier,p)
          const delta=p.minus(previous)
          if(buffered)sendDrag(t.identifier,p,delta,t,event)
          else if(!movedInFrame.has(t.identifier)){
            movedInFrame.add(t.identifier)
            sendDrag(t.identifier,p,delta,t,event)
          }else{
            const queued=pendingDrags.get(t.identifier)
            pendingDrags.set(t.identifier,{p,relative:queued?queued.relative.plus(delta):delta,t,event})
          }
        }
      })
      sdk.onTouchEnd(event=>touches(event,false))
      sdk.onTouchCancel(event=>touches(event,false,true))
      cancel=()=>{
        pendingDrags.clear();movedInFrame.clear();samples?.clear()
        if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)controls.cancel()
        zones?.cancel()
        if(GDMINI_TOUCH)for(const [id,p] of active)dispatch(new InputEventScreenTouch(p,id,false,true))
        active.clear();input.reset()
      }
    }
    const pause=clock(fn=>requestAnimationFrame(fn),dt=>{flushDrags();return frame(dt)})
    sdk.onHide(()=>{
      if(hidden)return
      hidden=true;pause(true);sensors?.pause(true);cancel()
      events?.visible(false)
      if(typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT)platform.textInput?.dismiss()
    })
    sdk.onShow(()=>{resize();hidden=false;pause(false);sensors?.pause(false);events?.visible(true)})
  }}
}
