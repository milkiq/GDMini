// Exercise the unmodified, linked payloads on a 3x2 texture. Include the GL1
// path where REPEAT and MIRRORED_REPEAT cannot be set on an NPOT sampler.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')
const {jobs,pixels}=JSON.parse(readFileSync(process.argv[2],'utf8'))
const ys=[4,8,12,16,20,24,28,32,36,40,41,42,43,44,45,48,52,56,57,59]
const palette=['ff0000','00ff00','0000ff','00ffff','ff00ff','ffff00']
function sample(i,n,mode){
  const q=Math.floor(i/n),r=i-q*n
  if(mode===1)return Math.max(0,Math.min(i,n-1))
  return mode===3&&q%2!==0?n-r-1:r
}
const expected=ys.map(y=>Array.from({length:12},(_,x)=>{
  if(y>=56)return palette[y===57&&x!==0&&x!==11?3:4]
  if(y===52)return ['bf0040','bf4000','40bf00','00bf40','0040bf','4000bf'][x%6]
  const mode=y===12?1:[4,16,24,32,48].includes(y)?2:3
  const u=y===48?10-x:y<=20||y===28?x-1:x
  const v=y>=40&&y<46?y-42:0
  return palette[3*sample(v,2,mode)+sample(u,3,mode)]
}))
function compare(rows,name){
  assert.equal(rows.length,ys.length)
  for(const [i,row] of rows.entries()){
    if(ys[i]===52){
      for(const [x,color] of row.entries())for(const start of [0,2,4]){
        const channel=c=>parseInt(c.slice(start,start+2),16)
        // Canvas2D may quantize interpolation weights to 1/16. A clamped
        // edge differs by 64 and will still fail at both repeat seams.
        const tolerance=name.includes(' 2d')?Math.ceil(255/16)+1:1
        assert.ok(Math.abs(channel(color)-channel(expected[i][x]))<=tolerance,name+' linear x='+x+' '+row.join(' '))
      }
    }else assert.deepEqual(row,expected[i],name+' y='+ys[i])
  }
}
function setup({sdkName,mode,ys,manual}){
  const frames=[]
  window.requestAnimationFrame=fn=>frames.push(fn)
  window.ready=()=>frames.length>0
  if(mode==='webgl'){
    const old=HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:old.call(this,type,...args)
    }
  }
  if(manual)CanvasRenderingContext2D.prototype.createPattern=undefined
  window.step=time=>{
    if(frames.length!==1)throw Error('Expected a single scheduled frame')
    frames.shift()(time)
    const canvas=document.querySelector('canvas')
    if(canvas.width!==96||canvas.height!==64)throw Error('Unexpected framebuffer dimensions')
    const gl=mode!=='2d'&&canvas.getContext(mode)
    const data=new Uint8Array(96*64*4)
    if(gl){
      gl.readPixels(0,0,96,64,gl.RGBA,gl.UNSIGNED_BYTE,data)
      if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('WebGL drawing error')
    }else data.set(canvas.getContext('2d').getImageData(0,0,96,64).data)
    return ys.map(y=>Array.from({length:12},(_,i)=>{
      const at=((gl?63-y:y)*96+4+i)*4
      return Array.from(data.slice(at,at+3),v=>v.toString(16).padStart(2,'0')).join('')
    }))
  }
  if(!sdkName)return
  const info=()=>({windowWidth:96,windowHeight:64,pixelRatio:1,platform:'devtools',language:'en'})
  let first=true
  const sdk=window[sdkName]={getWindowInfo:info,getSystemInfoSync:info,createImage:()=>new Image(),
    createCanvas(){
      if(!first)return document.createElement('canvas')
      first=false
      return document.querySelector('canvas')
    }}
  for(const key of ['WindowResize','TouchStart','TouchMove','TouchEnd','TouchCancel','Hide','Show'])
    sdk['on'+key]=()=>{}
}
async function exercise(browser,{dir,target},mode,manual=false){
  const sdkName={wechat:'wx',douyin:'tt',taptap:'tap'}[target]
  const page=await browser.newPage({viewport:{width:96,height:64},serviceWorkers:'block'})
  const errors=[]
  const name=[target,mode,manual?'drawImage':''].join(' ').trim()
  page.on('pageerror',e=>errors.push(e.stack))
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|WebGL: INVALID_/.test(m.text()))errors.push(m.text())})
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://items.invalid')return route.abort()
      if(key==='favicon.ico')return route.fulfill({status:204,body:''})
      if(sdkName&&key==='index.html')return route.fulfill({contentType:'text/html',
        body:'<canvas></canvas><script src="game.js"></script>'})
      if(!/^(index\.html|game\.js|assets\/[\w.-]+\.png)$/.test(key))return route.abort()
      return route.fulfill({path:resolve(dir,'payload',key)})
    })
    await page.addInitScript(setup,{sdkName,mode,ys,manual})
    await page.goto('https://items.invalid/index.html')
    await page.waitForFunction(()=>window.ready()||document.querySelector('pre:not([hidden])')?.innerText,
      null,{polling:25,timeout:9000})
    assert.deepEqual(errors,[])
    await page.evaluate(()=>window.step(0))
    for(const time of [20,40])compare(await page.evaluate(t=>window.step(t),time),name)
    assert.deepEqual(errors,[])
    assert.equal((await page.locator('pre').allTextContents()).join(''),'')
    console.log('PASS',name,'repeat, mirror, clamp, tile and polygon pixels')
  }catch(e){
    console.error({name,errors,notice:await page.locator('pre').allTextContents()})
    throw e
  }finally{await page.close()}
}
async function main(){
  if(pixels)compare(pixels,'Godot Compatibility')
  const browser=await launch()
  try{
    for(const job of jobs){
      const mode=job.renderer==='canvas2d'?'2d':'webgl2'
      await exercise(browser,job,mode)
      if(job.target==='browser')await exercise(browser,job,mode==='2d'?'2d':'webgl',mode==='2d')
    }
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
