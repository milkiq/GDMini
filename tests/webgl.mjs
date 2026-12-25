// Pixel and resource checks against a real WebGL2 context. All inputs are local.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {dirname,resolve} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'

const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const dist=resolve(process.env.GDMINI_GL_DIST||resolve(home,'dist'))
const bundle=buildSync({
  stdin:{resolveDir:dist,contents:`
    import {WebGL2Renderer} from './webgl.js'
    import {ViewportMapping} from './viewport.js'
    window.glSuite={WebGL2Renderer,ViewportMapping}
  `},
  platform:'browser',format:'iife',bundle:true,target:'es2020',write:false
}).outputFiles[0].text

async function check(){
  const {WebGL2Renderer,ViewportMapping}=window.glSuite
  const assert=(ok,msg)=>{if(!ok)throw Error(msg)}
  const canvas=document.createElement('canvas')
  canvas.width=72;canvas.height=40
  const gl=canvas.getContext('webgl2',{depth:false,stencil:false,antialias:false,alpha:false})
  assert(gl,'WebGL2 unavailable')
  const red=[255,0,0,255],green=[0,255,0,255],blue=[0,0,255,255],yellow=[255,255,0,255]
  const black=[0,0,0,255],white=[255,255,255,255],cyan=[0,255,255,255],magenta=[255,0,255,255]
  const bar=[16,24,32,255]
  const grid=new ViewportMapping(64,40,72,40)
  const vec=(x,y)=>({x,y})
  const solid=([r,g,b,a])=>({r:r/255,g:g/255,b:b/255,a:a/255})
  const rect=(x,y,w,h,c,extra={})=>({kind:'rect',color:solid(c),size:vec(w,h),transform:[1,0,0,1,x,y],...extra})
  const image=(x,y,w,h,extra={})=>({kind:'image',transform:[1,0,0,1,x,y],
    offset:vec(0,0),texture:{asset:'atlas',width:4,height:2},size:vec(w,h),sampling:'nearest',...extra})
  function surface(w,h,pixels){
    const c=document.createElement('canvas')
    c.width=w;c.height=h
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.flat()),w,h),0,0)
    return c
  }
  const sources={atlas:surface(4,2,[red,green,blue,yellow,cyan,magenta,white,black]),
                 alpha:surface(1,1,[[255,255,255,128]])}
  const requests=[]
  const load=key=>{requests.push(key);if(!sources[key])throw Error('Missing texture '+key);return sources[key]}
  const renderer=new WebGL2Renderer(gl,load,[0,0,0,1])
  const checked=[]
  function frame(label,commands,viewport=grid){
    renderer.present(viewport,commands)
    const rgba=new Uint8Array(canvas.width*canvas.height*4)
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
    const err=gl.getError()
    assert(err===gl.NO_ERROR,label+' GL error '+err)
    const record={label,checks:0,...renderer.stats}
    checked.push(record)
    return (x,y,expected,epsilon=0)=>{
      const index=((canvas.height-y-1)*canvas.width+x)*4
      const actual=rgba.subarray(index,index+4)
      assert(expected.every((v,i)=>Math.abs(v-actual[i])<=epsilon),
        label+' at '+x+','+y+' expected '+expected+' got '+actual)
      ++record.checks
    }
  }
  let pixel=frame('bars and logical clip',[
    rect(-20,0,120,20,red),rect(0,0,64,22,green,{clip:[2,2,5,6]}),
    rect(0,0,64,22,blue,{clip:[64,0,5,6]})])
  pixel(3,1,bar);pixel(4,1,red);pixel(5,2,red);pixel(6,2,green);pixel(10,7,green)
  pixel(11,7,red);pixel(10,8,red);pixel(68,3,bar);pixel(4,20,black)
  pixel=frame('painter order',[
    rect(0,0,64,40,red),image(0,0,32,16),rect(0,0,16,16,[0,0,255,128])])
  pixel(15,1,[0,127,128,255],1);pixel(5,2,[127,0,128,255],1);pixel(41,1,red)
  assert(renderer.stats.drawCalls===3,'Painter order crossed texture boundaries')
  pixel=frame('uv orientation and flip',[
    image(0,0,16,8),image(16,0,16,8,{flipH:true}),image(32,0,16,8,{flipV:true}),
    image(48,0,16,8,{flipH:true,flipV:true})])
  pixel(4,0,red);pixel(19,0,yellow);pixel(4,7,cyan);pixel(20,0,yellow)
  pixel(36,0,cyan);pixel(52,0,black);pixel(67,7,red)
  assert(renderer.stats.drawCalls===1&&renderer.stats.uploads===0,'Adjacent sprites were not batched')
  const region=(x,y,w,h)=>({asset:'atlas',width:w,height:h,source:[x,y,w,h]})
  pixel=frame('atlas clamp and filtering',[
    image(0,0,20,12,{texture:region(1,0,1,1),sampling:'linear'}),
    image(20,0,20,12,{texture:region(1,0,2,1),sampling:'linear'}),
    image(40,0,20,12,{texture:region(1,0,2,1)})])
  for(const x of [4,5,11,22,23,24])for(const y of [0,1,10,11])pixel(x,y,green)
  pixel(33,5,[0,140,115,255],2);pixel(43,0,blue);pixel(53,2,green);pixel(54,2,blue)
  assert(renderer.stats.drawCalls===2,'Sampling change requires a new batch')
  pixel=frame('explicit neighbouring texels',[
    image(0,0,20,1,{texture:{...region(1,0,1,1),filterClip:false},sampling:'linear'}),
    image(20,0,20,1,{texture:region(1,0,1,1),sampling:'linear'}),
    image(40,0,20,1,{texture:{...region(0,0,1,1),filterClip:false},sampling:'linear'})])
  pixel(4,0,[121,134,0,255],2);pixel(23,0,[0,134,121,255],2)
  pixel(24,0,green);pixel(43,0,green);pixel(44,0,red)
  assert(renderer.stats.drawCalls===1,'Clip limits are per-vertex')
  const alpha={asset:'alpha',width:1,height:1}
  pixel=frame('source and tint alpha',[
    rect(0,0,16,16,blue),image(0,0,16,16,{texture:alpha,tint:solid([255,0,0,128])}),
    image(16,0,16,16,{texture:alpha,tint:solid([0,255,0,255])})])
  pixel(4,0,[64,0,191,255],2);pixel(20,0,[0,128,0,255],1)
  assert(renderer.stats.textureBytes===36&&renderer.stats.textures===2,'Texture cache size')
  pixel=frame('affine and snap',[
    image(0,0,8,4,{transform:[0,1,-1,0,10,5],offset:vec(1,2)}),
    rect(16,0,4,3,white,{transform:[1,0,0,1,16.5,3.5],snap:true})])
  pixel(8,6,cyan);pixel(11,6,red);pixel(11,13,yellow);pixel(7,6,black)
  pixel(20,4,black);pixel(21,3,black);pixel(21,4,white);pixel(24,6,white);pixel(25,4,black)
  const shape=[vec(0,0),vec(10,0),vec(20,0),vec(20,5),vec(5,5),vec(5,20),vec(0,20),vec(0,0)]
  const polygon=(x,points)=>({kind:'polygon',transform:[1,0,0,1,x,0],color:solid(green),points})
  pixel=frame('concave polygons', [polygon(0,shape),polygon(24,[...shape].reverse())])
  for(const x of [4,28]){pixel(x,0,green);pixel(x+19,4,green);pixel(x+4,19,green);pixel(x+5,5,black)}
  shape[2]=vec(14,0);shape[3]=vec(14,5)
  pixel=frame('mutable shape', [polygon(0,shape)])
  pixel(17,2,green);pixel(18,2,black)
  pixel=frame('logical resize', [rect(0,0,36,20,red,{clip:[1,1,2,2]})],new ViewportMapping(36,20,72,40))
  pixel(1,2,black);pixel(2,2,red);pixel(5,5,red);pixel(6,5,black)
  frame('empty clip skips image acquisition',[image(0,0,1,1,{texture:{asset:'not-loaded',width:1,height:1},clip:[8,8,0,0]})])(4,0,black)
  const culled={asset:'beyond-view',width:1,height:1}
  pixel=frame('cull before upload',[
    image(64,2,3,4,{texture:culled}),image(0,0,2,3,{texture:culled,transform:[0,-1,1,0,0,0]}),
    image(34,3,2,3,{texture:culled,clip:[42,3,8,8]}),
    image(0,0,4,4,{texture:region(1,0,1,1),transform:[-1,0,0,1,66,0]})])
  pixel(65,1,black);pixel(66,1,green);pixel(67,1,green);pixel(68,1,bar)
  assert(renderer.stats.triangles===2,'Invisible geometry reached the GPU')
  assert(requests.join(',')==='atlas,alpha','Unexpected texture callbacks: '+requests)
  renderer.releaseTexture('alpha')
  assert(renderer.stats.textures===1&&renderer.stats.textureBytes===32,'Eviction failed')
  renderer.releaseTexture('alpha')
  frame('reacquire', [image(0,0,3,3,{texture:alpha})])(4,0,[128,128,128,255],1)
  assert(renderer.stats.uploads===1,'Texture was not reuploaded')
  let rejected=false
  try{renderer.present(grid,[image(0,0,8,8,{texture:region(3,0,2,1)})])}
  catch(e){rejected=/source|region/i.test(e.message)}
  assert(rejected,'Invalid atlas rect accepted')
  assert(gl.getParameter(gl.VERTEX_ARRAY_BINDING)===null,'Failed draw leaked vertex array state')
  const rows=Array.from({length:2049},(_,i)=>image(i%64,Math.floor(i/64),1,1,{texture:region(i%4,0,1,1)}))
  pixel=frame('bounded batch',rows)
  pixel(4,0,red);pixel(67,31,yellow);pixel(4,32,red);pixel(5,32,black)
  assert(renderer.stats.triangles===rows.length*2&&renderer.stats.drawCalls<=4,'Batch size or count')
  const stress={...renderer.stats,quads:rows.length}
  const times=[]
  for(let i=0;i<14;i++){
    const begin=performance.now()
    renderer.present(grid,rows)
    gl.finish()
    if(i>=4)times.push(performance.now()-begin)
  }
  times.sort((a,b)=>a-b)
  stress.medianMs=times[Math.floor(times.length/2)]
  stress.samples=times.length
  const ext=gl.getExtension('WEBGL_lose_context')
  assert(ext,'Context loss extension unavailable')
  const wait=name=>new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Timeout waiting for '+name)),6000)
    canvas.addEventListener(name,e=>{e.preventDefault();clearTimeout(timer);resolve()},{once:true})
  })
  const lost=wait('webglcontextlost')
  ext.loseContext()
  await lost
  renderer.contextLost()
  renderer.present(grid,rows)
  assert(renderer.stats.textures===0&&renderer.stats.drawCalls===0,'Lost context retained active resources')
  // The loss event must finish dispatch before restoration may be requested.
  await new Promise(done=>setTimeout(done,0))
  const restored=wait('webglcontextrestored')
  ext.restoreContext()
  await restored
  renderer.contextRestored()
  frame('restore and upload', [image(0,0,16,8)])(4,0,red)
  assert(renderer.stats.uploads===1&&renderer.stats.textures===1,'Restore did not refresh the texture')
  renderer.dispose();renderer.dispose()
  assert(renderer.stats.textures===0&&renderer.stats.bufferBytes===0,'Dispose did not clear resident bytes')
  let closed=false
  try{renderer.present(grid,[])}catch(e){closed=/disposed/i.test(e.message)}
  assert(closed,'Disposed context accepted drawing')
  return {passed:true,version:gl.getParameter(gl.VERSION),checked,stress,requests,restored:true,
          checks:checked.reduce((n,s)=>n+s.checks,0)}
}

const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-angle=swiftshader','--disable-background-networking']})
try{
  const page=await browser.newPage()
  const errors=[]
  page.on('console',msg=>{if(msg.type()==='error'||msg.text().includes('INVALID_'))errors.push(msg.text())})
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>route.abort())
  await page.addScriptTag({content:bundle})
  const evidence=await page.evaluate(check)
  if(errors.length)throw Error(errors.join('\n'))
  const report={...evidence,chrome:browser.version(),driver:'ANGLE SwiftShader',scope:'Synthetic WebGL2 readPixels checks and cache accounting. Timings are informational.'}
  if(process.argv[2]){
    const out=resolve(process.argv[2])
    mkdirSync(dirname(out),{recursive:true})
    writeFileSync(out,JSON.stringify(report,null,2)+'\n')
  }
  console.log('PASS WebGL2',report.checks,'pixel samples,',report.checked.length,'draw lists, restoration and disposal',report.stress)
}finally{await browser.close()}
