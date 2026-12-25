// Test-only browser driver. esbuild removes the unused backend.
import {Canvas2DRenderer,ViewportMapping,WebGL2Renderer} from '../dist/index.js'

const webgl=BENCH_GL
const assert=(condition,message)=>{if(!condition)throw Error(message)}

function drawList(s,event,keys,layout){
  const list=[]
  const {width,height,cell,pageSize,bands}=s
  const zero={x:0,y:0}
  for(let layer=0;layer<s.layers.length;layer++){
    const [dx,dy]=s.layers[layer]
    for(let row=0;row<height/cell;row++){
      const page=layer*bands+(Math.floor(row/(height/cell/bands))+event.palette)%bands
      for(let col=0;col<width/cell;col++){
        const source=[((col+event.shift)%(pageSize/cell))*cell,(row*cell)%pageSize,cell,cell]
        const transform=[1,0,0,1,col*cell+dx*width,row*cell+dy*height]
        const texture={asset:keys[page],width:cell,height:cell,source}
        list.push({kind:'image',transform,texture,offset:zero,sampling:'nearest'})
      }
    }
  }
  if(layout==='grouped')return list
  assert(layout==='interleaved','Invalid order')
  // All quads are disjoint. Interleave bands within each layer while retaining
  // exactly the same command objects, pixels and event states.
  const span=width*height/(cell*cell),group=span/bands
  return list.map((_,i)=>list[i-i%span+(i%bands)*group+Math.floor(i%span/bands)])
}

// Install only on proof pages. The timer pages use unwrapped driver methods.
function meter(ctx){
  let row
  const wrap=(name,observe)=>{
    const call=ctx[name].bind(ctx)
    ctx[name]=(...args)=>{observe(...args);return call(...args)}
  }
  if(webgl){
    wrap('drawArrays',(_mode,_first,count)=>{row.draws++;row.vertices+=count})
    wrap('bufferData',(_target,n)=>{row.reservedBytes=typeof n==='number'?n:n.byteLength})
    wrap('bufferSubData',(_target,_offset,src)=>{row.writes++;row.vertexBytes+=src.byteLength})
    wrap('texImage2D',(...args)=>{
      row.uploads++
      const [w,h]=args.length===6?[args[5].width,args[5].height]:[args[3],args[4]]
      row.uploadBytes+=w*h*4
    })
    wrap('deleteTexture',()=>{row.deletes++})
  }else{
    wrap('drawImage',()=>{row.drawImage++})
    wrap('fillRect',()=>{row.fillRect++})
  }
  return ()=>row=webgl?{draws:0,vertices:0,writes:0,vertexBytes:0,reservedBytes:0,uploads:0,uploadBytes:0,deletes:0}:
    {drawImage:0,fillRect:0}
}

function encoded(rgba,width,height){
  // Normalize bottom-up GL rows outside all timing regions.
  const stride=width*4
  let data=''
  for(let row=0;row<height;row++){
    const start=(webgl?height-1-row:row)*stride
    data+=String.fromCharCode(...rgba.subarray(start,start+stride))
  }
  return btoa(data)
}
function tick(){return new Promise(resolve=>requestAnimationFrame(resolve))}

window.runBench=async function(stage,mode,job){
  assert(webgl===mode.gl,'Wrong benchmark bundle')
  const {width,height,events,bands,layers}=stage
  const keys=Array.from({length:layers.length*bands},(_,i)=>'atlas-'+i+'.png')
  const images=new Map()
  await Promise.all(keys.map(async name=>{
    const image=new Image()
    image.src=name
    await image.decode()
    assert(image.width===stage.pageSize&&image.height===stage.pageSize,'Invalid atlas')
    images.set(name,image)
  }))
  const lists=events.map(e=>drawList(stage,e,keys,job.layout))
  const view=new ViewportMapping(width,height,width,height)
  const canvas=document.querySelector('canvas')
  canvas.width=width;canvas.height=height
  const ctx=webgl?canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,
    stencil:false,preserveDrawingBuffer:false}):canvas.getContext('2d')
  assert(ctx&&ctx.canvas===canvas&&document.elementFromPoint(width/2,height/2)===canvas,'Missing visible surface')
  const attrs=ctx.getContextAttributes?.()
  const ext=webgl&&ctx.getExtension('WEBGL_debug_renderer_info')
  const env={type:webgl?'webgl2':'canvas2d',layout:job.layout,attrs,width,height,dpr:devicePixelRatio,
    isolated:crossOriginIsolated,clock:'performance.now',language:navigator.language,
    gpu:webgl?ctx.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:ctx.RENDERER):null,
    version:webgl?ctx.getParameter(ctx.VERSION):null}
  const proof=job.path==='proof'
  const reset=proof?meter(ctx):null
  const init=reset?.()
  const load=name=>images.get(name)
  const clear=[0,0,0,1]
  const renderer=BENCH_GL?new WebGL2Renderer(ctx,load,clear):new Canvas2DRenderer(ctx,load,clear)
  const read=()=>{
    if(!webgl)return ctx.getImageData(0,0,width,height).data
    const bytes=new Uint8Array(width*height*4)
    ctx.readPixels(0,0,width,height,ctx.RGBA,ctx.UNSIGNED_BYTE,bytes)
    return bytes
  }
  const rows=[],shots=[]
  const drop=mode.evict?keys.slice(0,mode.unculled?keys.length:bands):null
  const warmup=proof?0:job.warmup
  const count=proof?events.length:job.samples
  let last,firstStats,firstSubmit
  for(let i=0;i<warmup+count;i++){
    const now=await tick()
    const index=i%events.length
    const commands=lists[index]
    const counters=reset?.()
    const start=performance.now()
    if(drop)for(const key of drop)renderer.releaseTexture(key)
    const before=drop?performance.now():start
    renderer.present(view,commands)
    const done=performance.now()
    const sync=job.path==='readback'
    const data=sync?read():null
    const end=sync?performance.now():done
    const stats=webgl?renderer.stats:null
    if(!i){firstStats=stats;firstSubmit=done-start}
    if(i>=warmup){
      rows.push({index,commands:commands.length,event:events[index].name,stats,counters,
        ...(proof?{}:{present:done-before,eviction:before-start,submit:done-start,
          interval:now-last,...(sync?{read:end-done,completed:end-start}:{})})})
      // One untimed witness at the end of every timing pass. Never force a
      // readback between timed samples of the normal submission run.
      if(proof||i===warmup+count-1)shots.push({index,data:encoded(data??read(),width,height)})
    }
    last=now
  }
  if(proof){
    // Deliberately move the first hidden tile one column into the viewport.
    const index=stage.width*stage.height/stage.cell**2
    const wrong=lists[0].slice()
    wrong[index]={...wrong[index],transform:[1,0,0,1,width-1,0]}
    reset()
    renderer.present(view,wrong)
    shots.push({index:-1,data:encoded(read(),width,height)})
  }
  if(webgl){
    assert(!ctx.isContextLost()&&ctx.getError()===ctx.NO_ERROR,'GL error or lost context')
    assert(ctx.getParameter(ctx.DRAW_FRAMEBUFFER_BINDING)===null,'Unexpected framebuffer')
    renderer.dispose()
    assert(!renderer.stats.textures&&!renderer.stats.bufferBytes,'Failed release')
  }
  return {env,init,firstStats,firstSubmit,rows,shots}
}
