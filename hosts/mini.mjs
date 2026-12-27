import {InputEventScreenTouch,InputEventScreenDrag} from '@gdmini/engine2d'
import {douyinAudio} from './audio-douyin.mjs'
import {saveStorage} from './storage.mjs'
import {safePixels,haptics} from './handheld.mjs'
import {zoneInput} from './zones.mjs'
import {touchControls} from './touch-controls.mjs'
import {canvasTarget,clock} from './canvas.mjs'
export function miniHost(config,sdk){
  const canvas=sdk.createCanvas()
  const platform={touchscreen:true}
  if(typeof GDMINI_USER_STORAGE==='undefined'||GDMINI_USER_STORAGE)platform.storage=saveStorage(sdk)
  if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD)platform.vibrate=haptics(sdk)
  let rect,locale,controls
  function resize(event={}){
    const info=typeof sdk.getWindowInfo==='function'?sdk.getWindowInfo():sdk.getSystemInfoSync()
    if(typeof GDMINI_TRANSLATION!=='undefined'&&GDMINI_TRANSLATION&&!locale)
      locale=info.language||sdk.getAppBaseInfo?.()?.language||sdk.getSystemInfoSync?.()?.language
    const width=event.windowWidth??info.windowWidth,height=event.windowHeight??info.windowHeight
    const d=event.pixelRatio??info.pixelRatio??1
    if(!(width>0&&height>0&&d>0))throw Error('Invalid host surface')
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
  }
  resize()
  if(typeof sdk.onWindowResize==='function')sdk.onWindowResize(resize)
  const sysInfo=typeof sdk.getSystemInfoSync==='function'?sdk.getSystemInfoSync():{}
  const plat=(sysInfo?.platform||'').toLowerCase()
  platform.features=['mobile',...(plat.includes('ios')?['ios']:plat.includes('android')?['android']:[])]
  const sink=canvasTarget(canvas,()=>sdk.createImage(),config,()=>sdk.createCanvas(),undefined,locale,platform)
  if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)
    controls=touchControls(sink,config.touch_controls,true)
  return {...sink,audio:typeof GDMINI_AUDIO!=='undefined'&&GDMINI_AUDIO?douyinAudio(sdk,config.sync_looping_audio):undefined,
    ...(typeof GDMINI_PACKAGES!=='undefined'&&GDMINI_PACKAGES?{onMemoryWarning:fn=>sdk.onMemoryWarning?.(fn)}:{}),
    start(frame,input,dispatch,scene){
    if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)frame=controls.attach(dispatch,scene,frame)
    let hidden=false,cancel=()=>input.reset(),flushDrags=()=>{}
    if(GDMINI_TOUCH||GDMINI_ZONES){
      const zones=GDMINI_ZONES?zoneInput(config.zones,input):null
      const active=new Map(),pendingDrags=new Map(),movedInFrame=new Set()
      flushDrags=()=>{
        movedInFrame.clear()
        if(!pendingDrags.size)return
        for(const [id,d] of pendingDrags){
          pendingDrags.delete(id)
          if(active.has(id))dispatch(new InputEventScreenDrag(d.p,id,d.relative))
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
          active.clear()
          return
        }
        for(const t of changed){
          const id=t.identifier
          // The IDE may report two starts for the same contact. Only an end
          // or cancel can re-arm its ID. Other fingers are independent.
          if(id==null||pressed&&active.has(id))continue
          const valid=Number.isFinite(t.clientX)&&Number.isFinite(t.clientY)
          if(zones){
            if(pressed&&valid)zones.update(id,t.clientX/rect.width,t.clientY/rect.height,true)
            else zones.end(id)
          }
          if(!GDMINI_TOUCH)continue
          const p=valid?sink.mapping().fromClient(t.clientX,t.clientY,rect):active.get(id)
          if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS){
            if(pressed?valid&&controls.begin(id,p):controls.end(id,p,canceled))continue
          }
          if(!p||pressed&&!valid)continue
          if(pressed)active.set(id,p)
          else if(!active.delete(id))continue
          dispatch(new InputEventScreenTouch(p,id,pressed,canceled))
        }
      }
      sdk.onTouchStart(event=>touches(event,true))
      const drag=typeof GDMINI_MOUSE_INPUT!=='undefined'&&GDMINI_MOUSE_INPUT
      if((zones||drag)&&typeof sdk.onTouchMove==='function')sdk.onTouchMove(event=>{
        if(hidden)return
        for(const t of event.changedTouches??event.touches??[]){
          const previous=active.get(t.identifier)
          if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS){
            const valid=Number.isFinite(t.clientX)&&Number.isFinite(t.clientY)
            if(controls.move(t.identifier,valid?sink.mapping().fromClient(t.clientX,t.clientY,rect):undefined))continue
          }
          zones?.update(t.identifier,t.clientX/rect.width,t.clientY/rect.height)
          if(!drag||!previous||!Number.isFinite(t.clientX)||!Number.isFinite(t.clientY))continue
          const p=sink.mapping().fromClient(t.clientX,t.clientY,rect)
          active.set(t.identifier,p)
          const delta=p.minus(previous)
          if(!movedInFrame.has(t.identifier)){
            movedInFrame.add(t.identifier)
            dispatch(new InputEventScreenDrag(p,t.identifier,delta))
          }else{
            const queued=pendingDrags.get(t.identifier)
            pendingDrags.set(t.identifier,{p,relative:queued?queued.relative.plus(delta):delta})
          }
        }
      })
      sdk.onTouchEnd(event=>touches(event,false))
      sdk.onTouchCancel(event=>touches(event,false,true))
      cancel=()=>{
        pendingDrags.clear();movedInFrame.clear()
        if(typeof GDMINI_TOUCH_CONTROLS!=='undefined'&&GDMINI_TOUCH_CONTROLS)controls.cancel()
        zones?.cancel()
        if(GDMINI_TOUCH)for(const [id,p] of active)dispatch(new InputEventScreenTouch(p,id,false,true))
        active.clear();input.reset()
      }
    }
    const pause=clock(fn=>requestAnimationFrame(fn),dt=>{flushDrags();frame(dt)})
    sdk.onHide(()=>{hidden=true;pause(true);cancel()})
    sdk.onShow(()=>{resize();hidden=false;pause(false)})
  }}
}
