import {packageHost} from './packages.mjs'
import {GlyphCache} from '../dist/ports.js'

function decodeImage(file,sdk,src=file){
  return new Promise((resolve,reject)=>{
    const image=sdk?sdk.createImage():new Image()
    const timer=typeof setTimeout==='function'?setTimeout(()=>fail('timeout'),30000):undefined
    function finish(){
      if(timer!==undefined)clearTimeout(timer)
      image.onload=image.onerror=null
    }
    function fail(reason){
      finish()
      reject(Error('Texture not loaded: '+file+' ('+(reason?.errMsg??reason?.message??reason?.type??reason)+')'))
    }
    image.onload=()=>{finish();resolve(image)}
    image.onerror=fail
    try{image.src=src}catch(error){fail(error)}
  })
}

async function loadImage(file,sdk){
  try{return await decodeImage(file,sdk)}
  catch(error){
    const fs=sdk?.getFileSystemManager?.()
    if(!fs?.readFile||!/\.(?:jpe?g|png)$/i.test(file))throw error
    // Distinguish missing packaged files from a path rejected by Image.src.
    const base64=await new Promise((resolve,reject)=>{
      const fail=e=>reject(Error('Cannot read packaged texture '+file+': '+(e?.errMsg??e?.message??e)))
      fs.readFile({filePath:file,encoding:'base64',fail,success:res=>{
        if(typeof res.data==='string'&&res.data)resolve(res.data)
        else fail('expected base64 data')
      }})
    })
    const mime=file.toLowerCase().endsWith('.png')?'png':'jpeg'
    return decodeImage(file,sdk,'data:image/'+mime+';base64,'+base64)
  }
}

const imageKey=(file,alpha)=>alpha?file+'|'+alpha:file

async function loadFonts(files,sdk){
  const families=[]
  for(const file of files){
    try{
      let family
      if(sdk)family=await sdk.loadFont?.(file)
      else{
        family='GDMini'+families.length
        const face=new FontFace(family,'url('+JSON.stringify(file)+')')
        document.fonts.add(await face.load())
      }
      if(family)families.push(JSON.stringify(family))
      else console.warn('Using system font for',file)
    }catch(error){console.warn('Font not loaded',file,error)}
  }
  return [...families,'"PingFang SC"','"Microsoft YaHei"','"Noto Sans SC"','sans-serif'].join(',')
}

export async function spatialAssets(data,sdk){
  if(sdk&&data.startup?.length){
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
  const catalog=Object.values(data.catalog)
  const fonts=new Set(catalog.filter(item=>item.kind==='FontFile'&&item.file).map(item=>item.file))
  const [fontFamily]=await Promise.all([loadFonts(fonts,sdk),...Array.from({length:Math.min(sdk?3:6,files.length)},worker)])
  if(scratch){scratch.width=scratch.height=1;scratch=undefined}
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
  const widths=new GlyphCache()
  return {surface,fontFamily,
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
