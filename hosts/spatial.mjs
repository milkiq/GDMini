import {SpatialRenderer} from '../dist/spatial/renderer.js'
import {ViewportMapping} from '../dist/viewport.js'
import {intervalSeconds} from './canvas.mjs'
import {spatialAssets} from './spatial-assets.mjs'
import {spatialAudio} from './spatial-audio.mjs'
import {spatialInput} from './spatial-input.mjs'
import {InputEventKey} from '../dist/ports.js'
import {keyParams} from './keyboard.mjs'
import {webFeatures,miniFeatures,miniInfo,windowEvents} from './window-events.mjs'
import {browserArea,safePixels} from './handheld.mjs'
import {bufferMotion} from './pointer-details.mjs'
import {pollGamepads} from './gamepads.mjs'
import {browserSensors,miniSensors} from './sensors.mjs'
import {browserMIDI} from './midi.mjs'
import {networkPort} from './network.mjs'
import {saveStorage} from './storage.mjs'


// The system safe area already uses framebuffer pixels. Some SDK versions
// expose only a bottom coordinate while the full menu rectangle is pending.
function avoidMenu(sdk,area,canvas,rect){
  try{
    const menu=sdk.getMenuButtonBoundingClientRect?.()
    if(!menu)return area
    const {top,bottom,left,right,width,height}=menu
    if(!Number.isFinite(bottom)||bottom<=0||bottom>rect.height||
       top!=null&&!(Number.isFinite(top)&&top>=0&&top<bottom)||
       left!=null&&!(Number.isFinite(left)&&left>=0&&left<rect.width)||
       right!=null&&!(Number.isFinite(right)&&right>(left??0)&&right<=rect.width)||
       width!=null&&!(Number.isFinite(width)&&width>0&&width<=rect.width)||
       height!=null&&!(Number.isFinite(height)&&height>0&&height<=bottom))return area
    const y=Math.round(bottom*canvas.height/rect.height)
    const end=area.top+area.height
    if(y>area.top&&y<end)return {...area,top:y,height:end-y}
  }catch{/* Menu geometry can be unavailable until the next resize or show. */}
  return area
}

function context(canvas){
  let gl
  try{
    gl=canvas.getContext('webgl2',{alpha:false,depth:true,antialias:true,stencil:false,preserveDrawingBuffer:false})
  }catch(error){throw Error('WebGL2 context creation failed: '+error)}
  if(!gl?.createVertexArray||!gl.drawElementsInstanced||!gl.createSampler)
    throw Error('This 3D game requires WebGL2. Enable hardware acceleration or update the browser or mini-game client.')
  return gl
}

function settings(sdk){
  if(sdk)return {locale:miniInfo(sdk,'getAppBaseInfo')?.language||miniInfo(sdk,'getWindowInfo')?.language||
    miniInfo(sdk,'getSystemInfoSync')?.language||'en',mobile:true}
  const query=new URLSearchParams(window.location.search),args=[]
  const level=query.get('level')
  if(level&&/^[1-9]\d*$/.test(level))args.push('--level',level)
  for(const name of ['home','no-save'])if(query.get(name)==='1')args.push('--'+name)
  const locale=query.get('lang')||window.navigator.language||'en'
  return {args,locale,mobile:false,debug:query.get('gdmini_debug')==='1'}
}

function showSplash(data,canvas,sdk,locale){
  if(sdk){
    if(data.startup?.length&&sdk.showLoading&&sdk.hideLoading){
      sdk.showLoading({title:locale.startsWith('zh')?'加载中':'Loading',mask:true})
      return ()=>sdk.hideLoading()
    }
    return
  }
  const file=data.textures[data.project.splash]?.file
  if(!file||!canvas.style||!document.body?.style)return
  const style=document.body.style,background=style.background,opacity=canvas.style.opacity
  style.background='center / cover no-repeat url('+JSON.stringify(file)+')'
  canvas.style.opacity='0'
  return ()=>{style.background=background;canvas.style.opacity=opacity}
}

// Godot Node.NOTIFICATION_APPLICATION_PAUSED / RESUMED. Snapshot children
// through get_children() because a script can change the tree on notification.
function notify(node,what){
  node._notification?.(what)
  for(const child of node.get_children())notify(child,what)
}

export async function bootSpatial(data,createGame,sdk){
  const config=data.project,off=[]
  let canvas,gl,renderer,game,host,sound,rect,mapping,cancel,debug,packages,events
  let stopped=false,hidden=false,lost=false,previous,pending,dismiss,poll,sensors
  function clearSplash(){dismiss?.();dismiss=undefined}
  function unschedule(){
    const request=pending
    pending=undefined
    if(request?.timer!==undefined)clearTimeout(request.timer)
    else if(request?.id!==undefined&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(request.id)
  }
  function dispose(){
    if(stopped)return
    stopped=true
    unschedule()
    clearSplash()
    sensors?.dispose()
    if(typeof GDMINI_MIDI_BROWSER!=='undefined'&&GDMINI_MIDI_BROWSER)host?.midi?.close()
    for(const remove of off)remove()
    packages?.dispose()
    if(typeof GDMINI_NETWORK==='undefined'||GDMINI_NETWORK)host?.network?.dispose()
    sound?.dispose()
    renderer?.dispose()
    if(debug&&globalThis.__gdmini===debug)delete globalThis.__gdmini
  }
  function fail(error){
    const message=String(error?.message??error)
    console.error('GDMini 3D',error)
    if(sdk)sdk.showModal?.({title:'GDMini 3D',content:message,showCancel:false})
    else{
      const status=document.querySelector('pre')
      if(status){status.hidden=false;status.textContent=message;status.style.whiteSpace='pre-wrap'}
    }
    dispose()
  }
  function on(target,event,fn){
    const handler=e=>{
      if(stopped)return
      try{fn(e)}catch(error){fail(error)}
    }
    if(target===sdk){
      target['on'+event]?.(handler)
      off.push(()=>target['off'+event]?.(handler))
    }else{
      target.addEventListener?.(event,handler)
      off.push(()=>target.removeEventListener?.(event,handler))
    }
  }
  function resize(event={}){
    let fallback
    const system=()=>fallback??=miniInfo(sdk,'getSystemInfoSync')??{}
    const info=sdk&&(miniInfo(sdk,'getWindowInfo')??system())
    const valid=n=>Number.isFinite(n)&&n>0?n:undefined
    rect=sdk?{left:0,top:0,width:event.windowWidth??info?.windowWidth??system().windowWidth,
      height:event.windowHeight??info?.windowHeight??system().windowHeight}:
      canvas.getBoundingClientRect()
    const ratio=(sdk?valid(event.pixelRatio)??valid(info?.pixelRatio)??valid(system().pixelRatio):
      valid(window.devicePixelRatio))??1
    if(!(rect.width>0&&rect.height>0)){
      if(mapping)return
      throw Error('Invalid host canvas dimensions')
    }
    const w=Math.max(1,Math.round(rect.width*ratio)),h=Math.max(1,Math.round(rect.height*ratio))
    if(canvas.width!==w)canvas.width=w
    if(canvas.height!==h)canvas.height=h
    const width=gl.drawingBufferWidth||w,height=gl.drawingBufferHeight||h
    const size={width,height}
    if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD){
      host.safeArea=sdk?safePixels(size,rect,event.safeArea??info.safeArea):browserArea(window,size,rect)
      if(sdk&&(typeof GDMINI_WECHAT_MENU==='undefined'?config.avoid_wechat_menu:GDMINI_WECHAT_MENU))
        host.safeArea=avoidMenu(sdk,host.safeArea,size,rect)
      const dpi=event.dpi??info?.dpi
      host.dpi=sdk?Math.round(Number.isFinite(dpi)&&dpi>0?dpi:160*ratio):Math.max(96,Math.round(96*ratio))
    }
    const changed=mapping?.pixelWidth!==width||mapping.pixelHeight!==height
    if(changed){
      cancel?.()
      mapping=new ViewportMapping(config.width,config.height,width,height,config.aspect,config.stretch_rounding==='integer')
      mapping.touchscreen=host.touchscreen
      mapping.platformFeatures=host.platformFeatures
      mapping.windowState=host.windowState
    }
    mapping.safeArea=host.safeArea
    mapping.dpi=host.dpi
    if(changed)game.resize(mapping)
    events?.resize(size,ratio,{screenWidth:event.screenWidth??info?.screenWidth,
      screenHeight:event.screenHeight??info?.screenHeight},host.dpi)
  }
  function point(x,y){
    const bounds=sdk?rect:canvas.getBoundingClientRect()
    if(bounds.width>0&&bounds.height>0)return mapping.fromClient(x,y,bounds)
  }
  function schedule(){
    if(stopped||hidden||lost||pending||!game)return
    // Some mini-game queues keep an old callback through hide/show and do
    // not expose cancelAnimationFrame. Only the current request may advance.
    const request=pending={}
    let registering=true
    request.id=requestAnimationFrame(now=>{
      if(pending!==request)return
      if(!registering){frame(now);return}
      // A synchronous bridge must unwind before the next registration.
      request.timer=setTimeout(()=>{if(pending===request)frame(now)},0)
    })
    registering=false
  }
  function frame(now){
    pending=undefined
    if(stopped||hidden||lost)return
    try{
      const t=Number.isFinite(now)?now:Date.now()
      if((typeof GDMINI_GAMEPAD==='undefined'||GDMINI_GAMEPAD)&&poll&&
        (!game.tree.input.ignore_joypad_on_unfocused_application||(events?.state.focused??true)))poll(window.navigator.getGamepads())
      game.step(Math.min(.25,intervalSeconds(previous,t)),g=>renderer.render(g))
      clearSplash()
      previous=t
      if(game.tree.quitRequested){dispose();return}
      schedule()
    }catch(error){fail(error)}
  }
  function syncPlayback(){
    previous=undefined
    if(hidden||lost){unschedule();cancel?.()}
    sensors?.pause(hidden||lost)
    sound?.pause(hidden||lost)
    schedule()
  }
  function visibility(value){
    if(hidden===value)return
    hidden=value
    if(!game)return
    if(!hidden)resize()
    syncPlayback()
    events?.visible(!hidden)
    notify(game.root,hidden?2015:2014)
  }
  try{
    canvas=sdk?sdk.createCanvas():document.querySelector('canvas')
    if(!canvas)throw Error('Missing game canvas')
    gl=context(canvas)
    const options=settings(sdk)
    dismiss=showSplash(data,canvas,sdk,options.locale)
    on(canvas,'webglcontextlost',e=>{
      e?.preventDefault?.()
      lost=true
      syncPlayback()
      renderer?.dispose()
      renderer=undefined
    })
    on(canvas,'webglcontextrestored',()=>{
      if(!lost)return
      lost=false
      if(!game)return
      renderer=new SpatialRenderer(gl)
      resize()
      syncPlayback()
    })
    if(sdk){
      on(sdk,'Hide',()=>visibility(true))
      on(sdk,'Show',()=>visibility(false))
    }else{
      hidden=document.hidden
      on(document,'visibilitychange',()=>visibility(document.hidden))
      on(window,'pagehide',e=>{
        if(e.persisted)visibility(true)
        else{if(game)notify(game.root,1006);dispose()}
      })
      on(window,'pageshow',()=>visibility(document.hidden))
    }
    if((typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO)&&(data.lineage?.AudioStreamGenerator||
        Object.values(data.catalog).some(item=>item.file&&item.kind.startsWith('AudioStream'))))
      sound=spatialAudio(sdk,config.sync_looping_audio)
    const assets=await spatialAssets(data,sdk,sound,manager=>{
      packages=manager
      if(sdk)on(sdk,'MemoryWarning',()=>manager.lowMemory())
    })
    if(stopped)return
    sound?.pause(hidden||lost)
    sound?.unlock()
    // Preserve the font family getter as late packages are mounted or evicted.
    host=Object.assign(assets,options,{storage:saveStorage(sdk,true),audio:sound?.audio,
      log:(level,...args)=>console[level](...args),
      vibrate:ms=>sdk?sdk.vibrateShort?.({type:ms>=30?'heavy':ms>=15?'medium':'light'}):window.navigator.vibrate?.(ms)})
    if(typeof GDMINI_NETWORK==='undefined'||GDMINI_NETWORK)host.network=networkPort(sdk)
    if((typeof GDMINI_SCRIPT_TIME==='undefined'||GDMINI_SCRIPT_TIME)&&typeof performance!=='undefined'&&performance.now)
      host.now=()=>performance.now()
    host.touchscreen=!!sdk||window.navigator.maxTouchPoints>0
    host.platformFeatures=typeof GDMINI_HOST_FEATURES==='undefined'||GDMINI_HOST_FEATURES?
      sdk?miniFeatures(sdk):webFeatures(window.navigator):[sdk?'mobile':'web']
    if(typeof GDMINI_WINDOW_EVENTS==='undefined'||GDMINI_WINDOW_EVENTS){
      events=windowEvents(sdk?undefined:window,sdk,canvas)
      host.windowState=events.state
      if(hidden)events.visible(false)
    }
    if(typeof GDMINI_MIDI_BROWSER!=='undefined'&&GDMINI_MIDI_BROWSER&&!sdk)
      host.midi=browserMIDI(window.navigator,event=>game.dispatch(event))
    game=createGame(host)
    resize()
    events?.onWindowEvent(event=>{
      const code={focus_entered:1004,focus_exited:1005,mouse_entered:1002,mouse_exited:1003,
        size_changed:1008,dpi_changed:1009}[event]
      if(code)notify(game.root,code)
      if(code===1004||code===1005)notify(game.root,code===1004?2016:2017)
      if(event==='orientation_changed')game.viewport?.orientationChanged?.()
      game.viewport?.windowEvent?.(event)
    })
    if(!lost)renderer=new SpatialRenderer(gl)
    game.startGame()
    if(typeof GDMINI_SENSOR_FEEDS!=='undefined'&&GDMINI_SENSOR_FEEDS)
      sensors=GDMINI_SENSOR_BROWSER?browserSensors(game.tree.input,window,GDMINI_SENSOR_FEEDS,hidden||lost):
        miniSensors(game.tree.input,sdk,GDMINI_SENSOR_FEEDS,hidden||lost)
    if(sdk)on(sdk,'WindowResize',resize)
    else{
      on(window,'resize',resize)
      if(events){
        if(window.visualViewport)on(window.visualViewport,'resize',resize)
        if(window.screen?.orientation)on(window.screen.orientation,'change',resize)
        on(document,'fullscreenchange',resize)
        on(window,'focus',()=>events.focus(true))
        on(window,'blur',()=>{cancel?.();events.focus(false)})
        for(const kind of ['pointerenter','pointerleave'])on(canvas,kind,e=>{
          if(e.pointerType!=='touch')events.mouse(kind==='pointerenter')
        })
        if(window.ResizeObserver){
          const observer=new window.ResizeObserver(()=>{if(!stopped)resize()})
          observer.observe(canvas)
          off.push(()=>observer.disconnect())
        }
      }
    }
    function listenInput(target,name,fn){
      on(target,name,event=>{
        if(hidden||lost)return
        if(name==='TouchStart')sound?.unlock()
        fn(event)
      })
    }
    const dispatch=typeof GDMINI_BUFFERED_INPUT!=='undefined'&&GDMINI_BUFFERED_INPUT?
      bufferMotion(game.tree.input,event=>game.dispatch(event)):event=>game.dispatch(event)
    const stopPointer=spatialInput(canvas,sdk,listenInput,point,dispatch,()=>mapping)
    cancel=()=>{
      stopPointer()
      if(typeof GDMINI_ACTIONS==='undefined'||GDMINI_ACTIONS){
        const input=game.tree.input
        if(input.releaseWindowInput)input.releaseWindowInput()
        else input.reset?.()
      }
    }
    if((typeof GDMINI_ACTIONS==='undefined'||GDMINI_ACTIONS)&&!sdk){
      const input=game.tree.input
      for(const kind of ['keydown','keyup'])listenInput(window,kind,e=>{
        dispatch(new InputEventKey(...keyParams(e)))
      })
      if(!events)on(window,'blur',cancel)
      if((typeof GDMINI_GAMEPAD==='undefined'||GDMINI_GAMEPAD)&&typeof window.navigator.getGamepads==='function')
        poll=pollGamepads(input)
    }
    const session={game,host,canvas,gl,dispose,get renderer(){return renderer},get mapping(){return mapping}}
    if(options.debug)globalThis.__gdmini=debug=session
    schedule()
    return session
  }catch(error){if(!stopped)fail(error)}
}
