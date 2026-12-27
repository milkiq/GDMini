// Run the exported entry points without modifying their code. Use a controlled
// frame clock so the half-open boundary can be tested at exactly 0.5 seconds.
const assert=require('node:assert/strict')
const {readFileSync,writeFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')

function setup(sdkName){
  const frames=[]
  window.requestAnimationFrame=fn=>frames.push(fn)
  window.ready=()=>frames.length>0
  window.step=(time,glMode,save)=>{
    if(frames.length!==1)throw Error('Expected one scheduled frame')
    frames.shift()(time)
    const canvas=document.querySelector('canvas')
    const gl=glMode&&canvas.getContext('webgl2'),ctx=!glMode&&canvas.getContext('2d')
    if(!gl&&!ctx)throw Error('Missing rendering surface')
    if(canvas.width!==512||canvas.height!==352)throw Error('Unexpected framebuffer dimensions')
    const pixel=(x,y)=>{
      if(ctx)return [...ctx.getImageData(x,y,1,1).data]
      const rgb=new Uint8Array(4)
      gl.readPixels(x,canvas.height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgb)
      return Array.from(rgb)
    }
    const result={slice:pixel(24,214),before:pixel(80,214),after:pixel(146,214),
      hidden:pixel(196,214),change:pixel(335,215)}
    if(gl&&(gl.isContextLost()||gl.getError()!==gl.NO_ERROR))throw Error('WebGL drawing error')
    // Read before the browser discards the WebGL drawing buffer.
    if(save)result.png=canvas.toDataURL('image/png').split(',')[1]
    return result
  }
  if(!sdkName)return
  const info=()=>({windowWidth:512,windowHeight:352,pixelRatio:1,platform:'devtools',language:'en'})
  let first=true
  const sdk=window[sdkName]={getWindowInfo:info,getSystemInfoSync:info,createImage:()=>new Image(),
    createCanvas(){
      if(!first)return document.createElement('canvas')
      first=false
      return document.querySelector('canvas')
    }}
  const callbacks={}
  for(const key of ['WindowResize','TouchStart','TouchMove','TouchEnd','TouchCancel','Hide','Show'])
    sdk['on'+key]=fn=>{callbacks[key]=fn}
  window.tapBoard=()=>{
    const touch={identifier:1,x:25,y:35}
    for(const key of ['TouchStart','TouchEnd'])callbacks[key]({changedTouches:[touch]})
  }
}

async function exercise(browser,job){
  const {dir,target,renderer}=job
  const sdkName={wechat:'wx',douyin:'tt',taptap:'tap'}[target]
  const page=await browser.newPage({viewport:{width:512,height:352},hasTouch:true,serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.stack))
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|WebGL: INVALID_|GL_OUT_OF_MEMORY/.test(m.text()))errors.push(m.text())})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),key=url.pathname.slice(1)
    if(url.origin!=='https://draw.invalid')return route.abort()
    if(key==='favicon.ico')return route.fulfill({status:204,body:''})
    if(sdkName&&key==='index.html')return route.fulfill({contentType:'text/html',
      body:'<canvas></canvas><script src="game.js"></script>'})
    if(!/^(index\.html|game\.js|assets\/[\w.-]+\.png)$/.test(key)){
      errors.push('Unrecognized entry '+key)
      return route.abort()
    }
    return route.fulfill({path:resolve(dir,'payload',key)})
  })
  await page.addInitScript(setup,sdkName)
  const step=async(i,name)=>{
    const s=await page.evaluate(([time,gl,save])=>window.step(time,gl,save),[i*125,renderer==='webgl2',!!name])
    if(name)writeFileSync(resolve(dir,name+'.png'),Buffer.from(s.png,'base64'))
    delete s.png
    const red=i%8<4
    assert.ok(red?s.slice[0]>250&&s.slice[2]<32:s.slice[2]>250&&s.slice[0]<32,JSON.stringify({i,s}))
    assert.equal(s.before[1],red?0:255)
    assert.equal(s.after[1],red?255:0)
    assert.deepEqual(s.hidden,[0,0,0,255])
    return s
  }
  try{
    await page.goto('https://draw.invalid/index.html')
    await page.waitForFunction(()=>window.ready()||document.querySelector('pre:not([hidden])')?.innerText,
      null,{polling:25,timeout:10000})
    assert.deepEqual(errors,[])
    // The zero-delta startup tick sets the time origin. The first positive
    // tick flushes deferred draw notifications in the game loop.
    await page.evaluate(gl=>window.step(0,gl,false),renderer==='webgl2')
    for(let i=1;i<=8;i++){
      const s=await step(i,i===1?'red':i===4?'blue':null)
      assert.ok(s.change[0]<32&&s.change[1]===255)
    }
    const touch=()=>sdkName?page.evaluate(()=>window.tapBoard()):page.touchscreen.tap(25,35)
    await touch()
    assert.deepEqual((await step(9)).change,[255,255,0,255])
    await touch()
    assert.ok((await step(10)).change[0]<32)
    assert.deepEqual(errors,[])
    assert.equal((await page.locator('pre').allTextContents()).join(''),'')
    console.log('PASS',target,renderer,'timed slices, transforms and touch redraw')
  }catch(e){
    console.error({target,renderer,errors,notice:await page.locator('pre').allTextContents()})
    throw e
  }finally{await page.close()}
}

async function main(){
  const browser=await launch()
  try{
    console.log('Chrome',browser.version())
    for(const job of JSON.parse(readFileSync(process.argv[2],'utf8')))await exercise(browser,job)
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
