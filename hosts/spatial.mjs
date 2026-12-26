import {SpatialRenderer} from '../dist/spatial/renderer.js'
import {ViewportMapping} from '../dist/viewport.js'
import {intervalSeconds} from './canvas.mjs'
import {spatialAssets} from './spatial-assets.mjs'
import {spatialAudio} from './spatial-audio.mjs'
import {spatialInput} from './spatial-input.mjs'

function context(canvas){
  let gl
  try{
    gl=canvas.getContext('webgl2',{alpha:false,depth:true,antialias:true,stencil:false,preserveDrawingBuffer:false})
  }catch(error){throw Error('WebGL2 context creation failed: '+error)}
  if(!gl?.createVertexArray||!gl.drawElementsInstanced||!gl.createSampler)
    throw Error('This 3D game requires WebGL2. Enable hardware acceleration or update the browser or mini-game client.')
  return gl
}

function storage(sdk){
  let disabled=false
  function access(fn){
    if(!disabled)try{return fn()}catch(error){
      disabled=true
      console.warn('Save storage unavailable, using session memory',error)
    }
    return null
  }
  return {
    read:key=>access(()=>sdk?sdk.getStorageSync(key)||null:window.localStorage.getItem(key)),
    write:(key,value)=>access(()=>{
      if(sdk)return value==null?sdk.removeStorageSync(key):sdk.setStorageSync(key,value)
      if(value==null)window.localStorage.removeItem(key)
      else window.localStorage.setItem(key,value)
    })
  }
}

function settings(sdk){
  if(sdk)return {locale:sdk.getAppBaseInfo?.()?.language||sdk.getWindowInfo?.()?.language||
    sdk.getSystemInfoSync?.()?.language||'en',mobile:true}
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
  let canvas,gl,renderer,game,host,sound,rect,mapping,cancel,debug,packages
  let stopped=false,hidden=false,lost=false,previous,pending,dismiss
  function clearSplash(){dismiss?.();dismiss=undefined}
  function unschedule(){
    if(pending?.id!==undefined&&typeof cancelAnimationFrame==='function')cancelAnimationFrame(pending.id)
    pending=undefined
  }
  function dispose(){
    if(stopped)return
    stopped=true
    unschedule()
    clearSplash()
    for(const remove of off)remove()
    packages?.dispose()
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
    const info=sdk&&(sdk.getWindowInfo?.()??sdk.getSystemInfoSync())
    rect=sdk?{left:0,top:0,width:event.windowWidth??info.windowWidth,height:event.windowHeight??info.windowHeight}:
      canvas.getBoundingClientRect()
    const ratio=(sdk?event.pixelRatio??info.pixelRatio:window.devicePixelRatio)||1
    if(!(rect.width>0&&rect.height>0)){
      if(mapping)return
      throw Error('Invalid host canvas dimensions')
    }
    const w=Math.max(1,Math.round(rect.width*ratio)),h=Math.max(1,Math.round(rect.height*ratio))
    if(canvas.width!==w)canvas.width=w
    if(canvas.height!==h)canvas.height=h
    const width=gl.drawingBufferWidth||w,height=gl.drawingBufferHeight||h
    const safe=event.safeArea??info?.safeArea,prior=host.safeArea
    host.safeArea=safe?{
      left:Math.round(safe.left*width/rect.width),top:Math.round(safe.top*height/rect.height),
      width:Math.round((safe.width??safe.right-safe.left)*width/rect.width),
      height:Math.round((safe.height??safe.bottom-safe.top)*height/rect.height)
    }:undefined
    if(mapping?.pixelWidth===width&&mapping.pixelHeight===height&&
      ['left','top','width','height'].every(k=>prior?.[k]===host.safeArea?.[k]))return
    cancel?.()
    mapping=new ViewportMapping(config.width,config.height,width,height,config.aspect,config.stretch_rounding==='integer')
    mapping.touchscreen=!!sdk||window.navigator.maxTouchPoints>0
    game.resize(mapping)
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
    request.id=requestAnimationFrame(now=>{if(pending===request)frame(now)})
  }
  function frame(now){
    pending=undefined
    if(stopped||hidden||lost)return
    try{
      const t=Number.isFinite(now)?now:Date.now()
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
    sound?.pause(hidden||lost)
    schedule()
  }
  function visibility(value){
    if(hidden===value)return
    hidden=value
    if(!game)return
    if(!hidden)resize()
    syncPlayback()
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
    if(Object.values(data.catalog).some(item=>item.file&&item.kind.startsWith('AudioStream')))
      sound=spatialAudio(sdk)
    const assets=await spatialAssets(data,sdk,sound,manager=>{
      packages=manager
      if(sdk)on(sdk,'MemoryWarning',()=>manager.lowMemory())
    })
    if(stopped)return
    sound?.pause(hidden||lost)
    // Preserve the font family getter as late packages are mounted or evicted.
    host=Object.assign(assets,options,{storage:storage(sdk),audio:sound?.audio,
      log:(level,...args)=>console[level](...args),
      vibrate:ms=>sdk?sdk.vibrateShort?.({type:ms>=30?'heavy':ms>=15?'medium':'light'}):window.navigator.vibrate?.(ms)})
    game=createGame(host)
    resize()
    if(!lost)renderer=new SpatialRenderer(gl)
    game.startGame()
    if(sdk)on(sdk,'WindowResize',resize)
    else on(window,'resize',resize)
    function listenInput(target,name,fn){
      on(target,name,event=>{if(!hidden&&!lost)fn(event)})
    }
    cancel=spatialInput(canvas,sdk,listenInput,point,event=>game.dispatch(event))
    const session={game,host,canvas,gl,dispose,get renderer(){return renderer},get mapping(){return mapping}}
    if(options.debug)globalThis.__gdmini=debug=session
    schedule()
    return session
  }catch(error){if(!stopped)fail(error)}
}
