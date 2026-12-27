import {packageHost} from './packages.mjs'
import {GlyphCache} from '../dist/ports.js'
import {PackageManager} from '../dist/packages.js'

function decodeImage(file,sdk,src=file,signal){
  return new Promise((resolve,reject)=>{
    const image=sdk?sdk.createImage():new Image()
    let detach
    const timer=typeof setTimeout==='function'?setTimeout(()=>fail('timeout'),30000):undefined
    function finish(){
      if(timer!==undefined)clearTimeout(timer)
      detach?.()
      image.onload=image.onerror=null
    }
    function fail(reason){
      finish()
      reject(Error('Texture not loaded: '+file+' ('+(reason?.errMsg??reason?.message??reason?.type??reason)+')'))
    }
    image.onload=()=>{finish();resolve(image)}
    image.onerror=fail
    detach=signal?.onAbort(()=>fail('cancelled'))
    if(signal?.aborted)return
    try{image.src=src}catch(error){fail(error)}
  })
}

async function loadImage(file,sdk,bytes,signal){
  if(bytes&&!sdk){
    const ext=file.slice(file.lastIndexOf('.')+1)
    const url=URL.createObjectURL(new Blob([bytes],{type:'image/'+(ext==='jpg'?'jpeg':ext)}))
    try{return await decodeImage(file,sdk,url,signal)}
    finally{URL.revokeObjectURL(url)}
  }
  try{return await decodeImage(file,sdk,file,signal)}
  catch(error){
    const fs=sdk?.getFileSystemManager?.()
    if(signal?.aborted||!fs?.readFile||!/\.(?:jpe?g|png)$/i.test(file))throw error
    // Distinguish missing packaged files from a path rejected by Image.src.
    const base64=await new Promise((resolve,reject)=>{
      const fail=e=>reject(Error('Cannot read packaged texture '+file+': '+(e?.errMsg??e?.message??e)))
      fs.readFile({filePath:file,encoding:'base64',fail,success:res=>{
        if(typeof res.data==='string'&&res.data)resolve(res.data)
        else fail('expected base64 data')
      }})
    })
    const mime=file.toLowerCase().endsWith('.png')?'png':'jpeg'
    return decodeImage(file,sdk,'data:image/'+mime+';base64,'+base64,signal)
  }
}

const imageKey=(file,alpha)=>alpha?file+'|'+alpha:file

async function loadFont(file,index,sdk,bytes){
  try{
    if(sdk){
      const family=await sdk.loadFont?.(file)
      if(family)return {family}
      console.warn('Using system font for',file)
    }else{
      const family='GDMini'+index
      const face=new FontFace(family,bytes??'url('+JSON.stringify(file)+')')
      return {family,face:await face.load()}
    }
  }catch(error){console.warn('Font not loaded',file,error)}
}

// Decode a texture only once both verified files have arrived. Waiting for a
// sibling from inside a worker can deadlock when the first four jobs are all
// color planes. Keep encoded bytes while waiting, never four large bitmaps.
function spatialPackages(data,sdk,{unique,images,merge,reset,fonts,setFont,sound}){
  const manifest=data.package_manifest
  const owners=new Map(),uses=new Map(),encoded=new Map(),pending=new Map(),staged=new Map(),faces=new Map()
  for(const [name,group] of Object.entries(manifest.packages)){
    for(const key of group.assets)owners.set(manifest.assets[key].path,name)
  }
  for(const [key,item] of unique){
    for(const file of [item.file,item.alpha_file])if(file){
      if(!owners.has(file))throw Error('Missing packaged image '+file)
      if(!uses.has(file))uses.set(file,[])
      uses.get(file).push({key,item})
    }
  }
  function forget(path){
    // A shared plane may outlive a sibling group's eviction. Keep that
    // encoded source for a later merge without touching the live package.
    if(uses.get(path).every(({key,item})=>(images.has(key)||staged.has(key))&&(!item.alpha_file||
       owners.get(item.file)===owners.get(item.alpha_file))))encoded.delete(path)
  }
  async function loadVerified(_key,{kind,path},bytes,signal){
    if(kind==='audio')return sound?.load(path,bytes,signal)
    if(kind==='font'){
      const face=await loadFont(path,fonts.indexOf(path),sdk,bytes)
      if(!signal.aborted&&face)faces.set(path,face)
      return
    }
    encoded.set(path,bytes)
    for(const {key,item:{file,alpha_file,width,height}} of uses.get(path)??[]){
      if(signal.aborted)return
      if(images.has(key)||staged.has(key)||pending.has(key)||!encoded.has(file)||(alpha_file&&!encoded.has(alpha_file)))continue
      pending.set(key,signal)
      try{
        const rgb=await loadImage(file,sdk,encoded.get(file),signal)
        if(signal.aborted)return
        const alpha=alpha_file&&await loadImage(alpha_file,sdk,encoded.get(alpha_file),signal)
        if(signal.aborted)return
        staged.set(key,alpha?merge(rgb,alpha,width,height):rgb)
        forget(file)
        if(alpha_file)forget(alpha_file)
      }finally{if(pending.get(key)===signal)pending.delete(key)}
    }
  }
  const transport=packageHost({},sdk,{loadVerified})
  return new PackageManager(manifest,{
    ...transport,
    commit(name){
      reset()
      for(const id of manifest.packages[name].assets){
        const asset=manifest.assets[id]
        if(asset.kind==='font')setFont(asset.path,faces.get(asset.path))
        for(const {key} of uses.get(asset.path)??[])if(staged.has(key)){
          images.set(key,staged.get(key))
          staged.delete(key)
        }
      }
      for(const [path,tex] of Object.entries(data.textures)){
        if((manifest.resources[path]??'main')===name&&!images.has(imageKey(tex.file,tex.alpha_file)))
          throw Error('Incomplete packaged texture '+path)
      }
    },
    release(_key,{path,kind}){
      if(kind==='audio')sound?.release(path)
      if(kind==='font'){faces.delete(path);setFont(path)}
      if(kind==='image'){
        encoded.delete(path)
        for(const {key} of uses.get(path)??[]){pending.delete(key);staged.delete(key);images.delete(key)}
        reset()
      }
    }
  })
}

export async function spatialAssets(data,sdk,sound,onPackages){
  const packaged=(typeof GDMINI_PACKAGES==='undefined'||GDMINI_PACKAGES)&&data.package_manifest
  if(!packaged&&sdk&&data.startup?.length){
    const packages=packageHost({},sdk)
    for(const name of data.startup)await packages.mount(name,{onAbort(){}})
  }
  // Image.get_image() is synchronous. Decode each unique file before mounting
  // the scene, with a bounded number of simultaneous native decoder requests.
  const images=new Map()
  const unique=new Map()
  for(const item of Object.values(data.textures))unique.set(imageKey(item.file,item.alpha_file),item)
  const files=[...unique]
  // Reuse a single scratch canvas for all JPEG + grayscale PNG pairs. Keep
  // straight RGBA8 for upload and context restoration, without retaining two
  // decoded images or a native canvas for every sprite.
  let scratch
  function merge(rgb,mask,width,height){
    if(rgb.width!==width||rgb.height!==height||mask.width!==width||mask.height!==height)
      throw Error('Color and alpha texture dimensions do not match')
    if(!scratch)scratch=surface(width,height)
    if(scratch.width<width)scratch.width=width
    if(scratch.height<height)scratch.height=height
    const ctx=scratch.getContext('2d')
    ctx.drawImage(rgb,0,0)
    const color=ctx.getImageData(0,0,width,height)
    ctx.drawImage(mask,0,0)
    const alpha=ctx.getImageData(0,0,width,height).data
    const rgba8=new Uint8Array(color.data.buffer,color.data.byteOffset,color.data.byteLength)
    for(let i=0;i<rgba8.length;i+=4)rgba8[i+3]=alpha[i]
    return {width,height,rgba8}
  }
  let next=0
  async function worker(){
    while(next<files.length){
      const [key,{file,alpha_file,width,height}]=files[next++]
      try{
        const image=await loadImage(file,sdk)
        images.set(key,alpha_file?merge(image,await loadImage(alpha_file,sdk),width,height):image)
      }
      catch(error){next=files.length;throw error}
    }
  }
  function reset(){
    if(scratch){scratch.width=scratch.height=1;scratch=undefined}
  }
  const catalog=Object.values(data.catalog)
  const fonts=[...new Set(catalog.filter(item=>item.kind==='FontFile'&&item.file).map(item=>item.file))]
  const installed=new Map(),widths=new GlyphCache()
  const fallback='"PingFang SC","Microsoft YaHei","Noto Sans SC",sans-serif'
  let fontFamily=fallback,packages
  function setFont(file,font){
    const old=installed.get(file)
    if(old?.face)document.fonts.delete(old.face)
    if(font){
      if(font.face)document.fonts.add(font.face)
      installed.set(file,font)
    }else installed.delete(file)
    fontFamily=fonts.filter(k=>installed.has(k)).map(k=>JSON.stringify(installed.get(k).family)+',').join('')+fallback
    widths.clear()
  }
  if(packaged){
    packages=spatialPackages(data,sdk,{unique,images,merge,reset,fonts,setFont,sound})
    try{onPackages?.(packages);await packages.start()}
    catch(error){packages.dispose();throw error}
  }else{
    async function loadFonts(){
      for(const file of fonts)setFont(file,await loadFont(file,fonts.indexOf(file),sdk))
    }
    const clips=(typeof GDMINI_AUDIO==='undefined'||GDMINI_AUDIO)&&sound?
      [...new Set(catalog.filter(item=>item.file&&item.kind.startsWith('AudioStream')).map(item=>item.file))]:[]
    await Promise.all([loadFonts(),...clips.map(file=>sound.load(file)),...Array.from({length:Math.min(sdk?3:6,files.length)},worker)])
    reset()
  }
  function surface(width,height){
    // Older SDKs expose only createCanvas(). After the screen canvas has
    // been created, subsequent calls return offscreen canvases.
    let canvas
    if(sdk){
      try{canvas=sdk.createOffscreenCanvas?.({type:'2d',width,height})}catch{/* Use the older API. */}
      canvas??=sdk.createCanvas()
    }else canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
    return canvas
  }
  const ctx=surface(4,4).getContext('2d')
  if(!ctx?.measureText)throw Error('Spatial text requires offscreen Canvas2D with measureText')
  return {surface,packages,get fontFamily(){return fontFamily},
    image:(file,alpha)=>images.get(imageKey(file,alpha)),
    measure(text,size){
      const key=size+':'+text
      const hit=widths.get(key)
      if(hit!==undefined)return hit
      ctx.font=size+'px '+fontFamily
      const width=ctx.measureText(text).width
      widths.set(key,width)
      return width
    }}
}
