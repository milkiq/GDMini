// Run the exact shipping browser package. The clock is the only mocked host
// input. Neither the runtime nor the project exposes a test hook.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'

const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')
const [manifest,...jobs]=process.argv.slice(2)
const {size:[width,height],steps,shots}=JSON.parse(fs.readFileSync(manifest,'utf8'))
const chromiumPath=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const browser=await chromium.launch({headless:true,executablePath:chromiumPath,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
const runs={}
try{
  for(const job of jobs){
    const backend=path.basename(job)
    const payload=path.join(job,'payload')
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1})
    const errors=[]
    const reads=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      const key=url.pathname.slice(1)
      if(url.origin!=='https://sprites.test'||!/^(?:index\.html|game\.js|assets\/[0-9a-f]+\.png)$/.test(key)){
        errors.push(url.href)
        return route.abort()
      }
      reads.push(key)
      await route.fulfill({path:path.join(payload,key)})
    })
    await page.addInitScript(()=>{
      let callbacks=[]
      window.requestAnimationFrame=fn=>callbacks.push(fn)
      window.hasTick=()=>callbacks.length>0||document.querySelector('pre')?.hidden===false
      window.stepGame=now=>{
        const current=callbacks
        callbacks=[]
        if(current.length!==1)throw Error('Expected one clock callback, got '+current.length)
        current[0](now)
      }
    })
    await page.goto('https://sprites.test/index.html')
    await page.waitForFunction(()=>window.hasTick(),undefined,{polling:25,timeout:12000})
    const captures=await page.evaluate(({backend,shots,steps})=>{
      const message=document.querySelector('pre')?.textContent
      if(message)throw Error(message)
      const surface=document.querySelector('canvas')
      const gl=backend==='webgl2'?surface.getContext('webgl2'):null
      if(!(gl||backend==='canvas2d'&&surface.getContext('2d')))throw Error('Wrong renderer')
      const result={}
      for(let i=0;i<=steps;i++){
        window.stepGame(i*1000/60)
        if(shots[i])result[shots[i]]=surface.toDataURL('image/png').split(',')[1]
        if(gl&&gl.getError()!==gl.NO_ERROR)throw Error('WebGL error at step '+i)
      }
      return result
    },{backend,shots,steps})
    assert.deepEqual(errors,[])
    assert.equal(Object.keys(captures).length,Object.keys(shots).length)
    const folder=path.join(job,'shots')
    fs.mkdirSync(folder,{recursive:true})
    for(const [name,data] of Object.entries(captures))fs.writeFileSync(path.join(folder,name),Buffer.from(data,'base64'))
    runs[backend]={reads,shots:Object.keys(captures).length}
    await page.close()
  }
  console.log(JSON.stringify({chrome:browser.version(),runs}))
}finally{
  await browser.close()
}
