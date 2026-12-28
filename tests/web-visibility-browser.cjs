// A fixed CanvasLayer marker shows the two screen flags and the target's
// can_process result on the next frame. Both renderers run the shipped payload.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')
const {jobs,samples}=JSON.parse(readFileSync(process.argv[2],'utf8'))

async function check(browser,{dir,renderer}){
  const page=await browser.newPage({viewport:{width:160,height:100},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.stack))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://visibility.invalid')return route.abort()
      if(key==='favicon.ico')return route.fulfill({status:204,body:''})
      if(key!=='index.html'&&key!=='game.js')return route.abort()
      return route.fulfill({path:resolve(dir,key)})
    })
    await page.addInitScript(()=>{
      const frames=[]
      window.requestAnimationFrame=fn=>frames.push(fn)
      window.ready=()=>frames.length===1
      window.step=time=>{
        if(frames.length!==1)throw Error('Expected one animation frame')
        frames.shift()(time)
      }
    })
    await page.goto('https://visibility.invalid/index.html')
    await page.waitForFunction(()=>window.ready()||document.querySelector('pre:not([hidden])')?.innerText,
      null,{polling:25,timeout:9000})
    assert.deepEqual(errors,[])
    const pixels=await page.evaluate(({renderer,count})=>{
      window.step(0)
      const canvas=document.querySelector('canvas')
      const gl=renderer==='webgl2'?canvas.getContext('webgl2'):null
      const context=gl?null:canvas.getContext('2d')
      if(!gl&&!context)throw Error('Expected '+renderer)
      const rows=[]
      for(let i=1;i<=count;i++){
        window.step(i*1000/60)
        // The host presents one zero-delta frame before the first _process.
        if(i===1)continue
        const pixel=new Uint8Array(4)
        if(gl){
          gl.readPixels(4,canvas.height-5,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
          if(gl.getError()!==gl.NO_ERROR||gl.isContextLost())throw Error('WebGL readback failed')
        }else pixel.set(context.getImageData(4,4,1,1).data)
        rows.push([pixel[0]>127,pixel[1]>127,pixel[2]>127])
      }
      return rows
    },{renderer,count:samples.length})
    assert.deepEqual(errors,[])
    assert.deepEqual(pixels,samples.slice(1),renderer)
    assert.equal((await page.locator('pre').allTextContents()).join(''),'')
    console.log('PASS',renderer,pixels.length,'screen state and processing indicator frames')
  }finally{await page.close()}
}

async function main(){
  const browser=await launch()
  try{for(const job of jobs)await check(browser,job)}finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
