'use strict'
// Reusable driver for immutable native event slices of small rendering cases.
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const {launch}=require('../p5_browser.cjs')
const origin='https://frames.gdmini.test/'
async function play(browser,job){
  const {root,dest,width,height,steps}=job
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,hasTouch:true,serviceWorkers:'block'})
  fs.mkdirSync(dest,{recursive:true})
  const errors=[]
  page.on('pageerror',ex=>errors.push(ex.stack))
  page.on('console',msg=>{
    if(msg.type()==='error'||/GL_INVALID_|WebGL: INVALID_|GL_OUT_OF_MEMORY/.test(msg.text()))errors.push(msg.text())
  })
  await page.addInitScript(()=>{
    window.drawCount=0
    const raf=window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame=fn=>raf(ts=>{fn(ts);window.drawCount++})
  })
  await page.route('**/*',async route=>{
    const url=route.request().url()
    if(!url.startsWith(origin))return route.abort()
    const key=decodeURIComponent(url.slice(origin.length))||'index.html'
    if(key==='favicon.ico')return route.fulfill({status:204,body:''})
    const file=path.join(root,key)
    if(key.includes('..')||!fs.existsSync(file)){errors.push('invalid asset '+key);return route.abort()}
    const type={'.js':'text/javascript','.png':'image/png','.html':'text/html','.wav':'audio/wav'}[path.extname(file)]
    return route.fulfill({body:fs.readFileSync(file),contentType:type||'application/octet-stream'})
  })
  try{
    await page.goto(origin)
    for(const {name,tap} of steps){
      if(tap)await page.touchscreen.tap(...tap)
      const count=await page.evaluate(()=>window.drawCount)
      await page.waitForFunction(n=>window.drawCount>=n||document.querySelector('pre:not([hidden])'),
        count+4,{timeout:9000,polling:18})
      const reason=await page.evaluate(()=>document.querySelector('pre:not([hidden])')?.innerText)
      if(reason)errors.push(reason)
      const driverError=await page.evaluate(()=>{
        const gl=document.querySelector('canvas')?.getContext('webgl2')
        return gl?.getError()??0
      })
      if(driverError)errors.push('WebGL error '+driverError)
      assert.deepEqual(errors,[])
      await page.screenshot({path:path.join(dest,name+'.png')})
    }
    assert.deepEqual(errors,[])
  }catch(error){
    await page.screenshot({path:path.join(dest,'failure.png')})
    console.error(job.root,errors)
    throw error
  }finally{await page.close()}
}
async function main(){
  const browser=await launch()
  try{for(const job of JSON.parse(fs.readFileSync(process.argv[2])))await play(browser,job)}
  finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
