import {tintCache,filterCache} from './tint.mjs'
import {createWebGL} from './webgl.mjs'
import {Canvas2DRenderer,GlyphCache,ViewportMapping,setTextMeasurer} from '@gdmini/engine2d'

// A host owns its surface, image I/O and presentation clock. Geometry is
// derived from the actual backing store, including fractional DPR rounding.
function createCanvas2D(canvas,lookup,clear,createSurface){
  const ctx=canvas.getContext('2d')
  if(!ctx)throw Error('Canvas2D unavailable')
  const shade=(typeof GDMINI_TINT==='undefined'||GDMINI_TINT)&&tintCache(createSurface)
  const filter=(typeof GDMINI_FILTER==='undefined'||GDMINI_FILTER)&&createSurface?
    filterCache(createSurface):undefined
  const offscreen=typeof GDMINI_SUBVIEWPORTS==='undefined'||GDMINI_SUBVIEWPORTS
  const surfaces=offscreen?new Map():null
  const live=typeof GDMINI_GRADIENT_TEXTURE==='undefined'||GDMINI_GRADIENT_TEXTURE
  const dynamic=live?new Map():null
  const resolve=(key,color,pixels)=>{
    if(live&&pixels){
      const {id,width,height,data}=pixels
      let state=dynamic.get(id)
      if(state?.pixels!==pixels){
        if(!createSurface)throw Error('A runtime texture requires an offscreen surface')
        const image=state?.image??createSurface()
        image.width=width;image.height=height
        const ctx=image.getContext('2d')
        if(!ctx?.putImageData)throw Error('A runtime texture requires Canvas2D pixel access')
        const frame=ctx.createImageData?.(width,height)??ctx.getImageData(0,0,width,height)
        frame.data.set(data)
        ctx.putImageData(frame,0,0)
        state={pixels,image,key}
        dynamic.set(id,state)
        shade?.release?.(id)
        filter?.clear?.()
      }
      if(pixels.transient)state.used=true
      return shade&&color?shade(id,state.image,color):state.image
    }
    const image=offscreen&&surfaces.has(key)?surfaces.get(key).canvas:lookup(key)
    return shade&&color?shade(key,image,color):image
  }
  const renderer=new Canvas2DRenderer(ctx,resolve,clear,filter,createSurface)
  if(typeof GDMINI_FONTS==='undefined'||GDMINI_FONTS)renderer.releaseGlyph=shade?.release
  if(offscreen){
    const draw=renderer.present.bind(renderer)
    renderer.present=(view,items)=>{
      const used=new Set()
      for(const pass of items.passes??[]){
        if(pass.samples!==1)throw Error('SubViewport MSAA requires WebGL2')
        let entry=surfaces.get(pass.asset)
        if(!entry||entry.canvas.width!==pass.width||entry.canvas.height!==pass.height){
          const surface=createSurface()
          surface.width=pass.width
          surface.height=pass.height
          entry={canvas:surface,view:new ViewportMapping(pass.width,pass.height,pass.width,pass.height),
            renderer:new Canvas2DRenderer(surface.getContext('2d'),resolve,clear,filter,createSurface)}
          surfaces.set(pass.asset,entry)
        }
        used.add(pass.asset)
        // A viewport is mutable even when its resource identity is stable.
        shade?.release?.(pass.asset)
        filter?.clear?.()
        entry.renderer.present(entry.view,pass.items,pass.transparent)
      }
      for(const key of surfaces.keys())if(!used.has(key)){
        shade?.release?.(key)
        surfaces.delete(key)
      }
      return draw(view,items)
    }
  }
  if((typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE)&&dynamic){
    const draw=renderer.present.bind(renderer)
    renderer.present=(view,items)=>{
      draw(view,items)
      for(const [id,entry] of dynamic)if(entry.pixels.transient){
        if(entry.used){entry.used=false;continue}
        dynamic.delete(id)
        shade?.release?.(id)
        filter?.clear?.()
      }
    }
  }
  if(typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES){
    renderer.releaseTexture=key=>{
      shade?.release?.(key);filter?.clear?.()
      if(live)for(const [id,entry] of dynamic){
        if(entry.key===key){dynamic.delete(id);shade?.release?.(id)}
      }
    }
  }
  return renderer
}
function createGlyphs(createSurface,release){
  // WebGL retains the uploaded pixels itself. Reuse one staging canvas within
  // a frame instead of keeping a second copy of each resident texture.
  const glyphCache=typeof GDMINI_WEBGL2==='undefined'||!GDMINI_WEBGL2?new GlyphCache(release):null
  const widths=new GlyphCache()
  let staging,mctx,unregister
  const fontFamily='600 {size}px "PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif'
  if(createSurface){
    unregister=setTextMeasurer((ch,size)=>{
      const k=size+':'+ch
      const hit=widths.get(k)
      if(hit!==undefined)return hit
      if(!mctx){
        const s=createSurface()
        s.width=4;s.height=4
        mctx=s.getContext('2d')
      }
      if(!mctx?.measureText)return 0
      mctx.font=fontFamily.replace('{size}',String(size))
      const w=mctx.measureText(ch).width
      widths.set(k,w)
      return w
    },true)
  }
  function glyphImage(key){
    const hit=glyphCache?.get(key)
    if(hit)return hit
    if(!createSurface)throw Error('Dynamic font requires an offscreen canvas')
    const p1=key.indexOf(':',3),p2=key.indexOf(':',p1+1),p3=key.indexOf(':',p2+1),
      p4=key.indexOf(':',p3+1),p5=key.indexOf(':',p4+1),p6=key.indexOf(':',p5+1)
    const size=Number(key.slice(3,p1)),stroke=Number(key.slice(p1+1,p2)),
      w=Number(key.slice(p2+1,p3)),h=Number(key.slice(p3+1,p4)),
      pad=Number(key.slice(p4+1,p5)),baseline=Number(key.slice(p5+1,p6)),
      ch=key.slice(p6+1)
    const surface=glyphCache?createSurface():(staging??=createSurface())
    surface.width=w;surface.height=h
    const ctx=surface.getContext('2d')
    if(!ctx)throw Error('Dynamic font requires Canvas2D context')
    ctx.font=fontFamily.replace('{size}',String(size))
    ctx.textBaseline='alphabetic'
    ctx.textAlign='left'
    if(stroke>0){
      ctx.strokeStyle='#ffffff'
      ctx.lineWidth=stroke
      ctx.lineJoin='round'
      ctx.miterLimit=2
      ctx.strokeText(ch,pad,pad+baseline)
    }else{
      ctx.fillStyle='#ffffff'
      ctx.fillText(ch,pad,pad+baseline)
    }
    glyphCache?.set(key,surface,w*h)
    return surface
  }
  return {glyphImage,
    endFrame(){staging=undefined;glyphCache?.trim()},
    dispose(){
      unregister?.()
      unregister=mctx=staging=undefined
      widths.clear()
      glyphCache?.clear()
    }}
}
export function canvasTarget(canvas,createImage,config,createSurface,images,locale,platform){
  const cache=new Map()
  // Keep both gates inline so the bundler drops unused renderers and fonts.
  const renderer=typeof GDMINI_WEBGL2!=='undefined'&&GDMINI_WEBGL2
    ? createWebGL(canvas,lookup,config.background.v)
    : createCanvas2D(canvas,lookup,config.background.v,createSurface)
  const glyphs=typeof GDMINI_FONTS==='undefined'||GDMINI_FONTS?createGlyphs(createSurface,renderer.releaseGlyph):null
  function lookup(key){
    if(glyphs&&key.startsWith('\0g:'))return glyphs.glyphImage(key)
    const entry=cache.get(key)
    if(!entry)throw Error('Texture not loaded: '+key)
    return entry.image
  }
  let current,readback
  function mapping(){
    if(!current||current.pixelWidth!==canvas.width||current.pixelHeight!==canvas.height){
      current=new ViewportMapping(config.width,config.height,canvas.width,canvas.height,config.aspect,config.stretch_rounding==='integer')
      if((typeof GDMINI_IMAGE_TEXTURE==='undefined'||GDMINI_IMAGE_TEXTURE)&&createSurface)
        current.readPixels=key=>{
          const source=cache.get(key)?.image
          if(!source)return undefined
          const surface=readback??=createSurface()
          surface.width=source.width;surface.height=source.height
          const ctx=surface.getContext('2d')
          if(!ctx?.getImageData)return undefined
          ctx.drawImage(source,0,0)
          return ctx.getImageData(0,0,surface.width,surface.height)
        }
      if(typeof GDMINI_PLATFORM_LOCALE==='undefined'||GDMINI_PLATFORM_LOCALE)current.locale=locale
      if(platform){
        if(typeof GDMINI_WINDOW_EVENTS==='undefined'||GDMINI_WINDOW_EVENTS)current.windowState=platform.windowState
        current.touchscreen=!!platform.touchscreen
        if(typeof GDMINI_UI_LINK_BUTTON==='undefined'||GDMINI_UI_LINK_BUTTON)current.openURI=platform.openURI
        if(typeof GDMINI_TEXT_INPUT==='undefined'||GDMINI_TEXT_INPUT)current.textInput=platform.textInput
        current.platformFeatures=platform.features
        if(typeof GDMINI_MIDI_BROWSER!=='undefined'&&GDMINI_MIDI_BROWSER)current.midi=platform.midi
        if((typeof GDMINI_SCRIPT_TIME==='undefined'||GDMINI_SCRIPT_TIME)&&typeof performance!=='undefined'&&performance.now)
          current.now=()=>performance.now()
        if(typeof GDMINI_USER_STORAGE==='undefined'||GDMINI_USER_STORAGE)current.storage=platform.storage
        if(typeof GDMINI_NETWORK==='undefined'||GDMINI_NETWORK)current.network=platform.network
        if(typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD)current.vibrate=platform.vibrate
      }
    }
    if((typeof GDMINI_HANDHELD==='undefined'||GDMINI_HANDHELD)&&platform){
      current.safeArea=platform.safeArea
      current.dpi=platform.dpi
    }
    return current
  }
  function point(u,v){
    const p=mapping().fromClient(u,v,{left:0,top:0,width:1,height:1})
    return [p.x,p.y]
  }
  function loadImage(key,source){
    const prior=cache.get(key)
    if(prior)return prior.ready
    const image=createImage()
    const ready=new Promise((resolve,reject)=>{
      image.onload=()=>resolve()
      image.onerror=()=>reject(Error('Texture not loaded: '+key))
      image.src=typeof source==='string'?source:images?.[key]??key
    }).then(()=>{
      // Keep the decoded source available for context restoration. Large
      // games can defer GPU allocation until the first draw of each asset.
      if(!config.defer_texture_uploads)renderer.preloadTexture?.(key)
    },err=>{if(cache.get(key)?.image===image)cache.delete(key);throw err})
    cache.set(key,{image,ready})
    return ready
  }
  return {point,mapping,loadImage,
    present(items){
      try{return renderer.present(mapping(),items)}
      finally{glyphs?.endFrame()}
    },
    releaseImage:typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES?
      key=>{cache.delete(key);renderer.releaseTexture?.(key)}:undefined,
    dispose(){
      glyphs?.dispose()
      cache.clear()
      renderer.dispose?.()
    }}
}
// Recover an exact integral refresh rate only when timestamp subtraction is
// indistinguishable from it at the precision of the *original* milliseconds.
// Multiplying a 59.94 Hz or genuinely jittery interval by a guessed rate drifts.
export function intervalSeconds(previous,now){
  if(previous===undefined||now<=previous)return 0
  const ms=now-previous
  const hz=Math.round(1000/ms)
  const error=4*Number.EPSILON*Math.max(1,Math.abs(now),Math.abs(previous))
  if(hz>0&&hz<=1000&&Math.abs(1000/hz-ms)<=error)return 1/hz
  return ms/1000
}
export function clock(schedule,frame){
  let prev,paused=false
  function step(now){
    if(!paused){
      const t=Number.isFinite(now)?now:Date.now()
      if(frame(intervalSeconds(prev,t))===false)return
      prev=t
    }
    schedule(step)
  }
  schedule(step)
  return value=>{prev=undefined;paused=value}
}
