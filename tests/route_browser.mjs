import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createRequire} from 'node:module'

// No project hooks: run the shipping bundle, tap the real pointer controls,
// and inspect the rendered surface after each stable action.
const require=createRequire(import.meta.url)
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')
const chrome=process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'
const {buttons,photos}=JSON.parse(fs.readFileSync(new URL('route_steps.json',import.meta.url)))
const browser=await chromium.launch({headless:true,executablePath:chrome,
  args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']})
const runs={}
try{
  for(const job of process.argv.slice(2)){
    const backend=path.basename(job)
    const dest=path.join(job,'shots')
    fs.mkdirSync(dest,{recursive:true})
    const page=await browser.newPage({viewport:{width:800,height:448},hasTouch:true,deviceScaleFactor:1})
    const errors=[],requests=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route('**/*',async route=>{
      const url=new URL(route.request().url())
      const key=url.pathname.slice(1)
      if(url.origin!=='https://route.test'||!/^(?:index\.html|game\.js|assets\/[0-9a-f]{64}\.png)$/.test(key)){
        errors.push(url.href)
        return route.abort()
      }
      requests.push(key)
      await route.fulfill({path:path.join(job,'payload',key)})
    })
    await page.addInitScript(()=>{
      let callbacks=[],now=0
      window.requestAnimationFrame=fn=>callbacks.push(fn)
      window.ready=()=>callbacks.length>0||document.querySelector('pre')?.hidden===false
      window.runToRest=n=>{
        const message=document.querySelector('pre')?.textContent
        if(message)throw Error(message)
        for(let i=0;i<n;i++){
          const active=callbacks
          callbacks=[]
          if(active.length!==1)throw Error('Expected a single animation loop, got '+active.length)
          active[0](now)
          now+=50
        }
      }
    })
    await page.goto('https://route.test/index.html')
    await page.waitForFunction(()=>window.ready(),undefined,{polling:25,timeout:15000})
    for(const [name,button,wait] of photos){
      if(button)await page.touchscreen.tap(...buttons[button])
      const png=await page.evaluate(({backend,wait})=>{
        const canvas=document.querySelector('canvas')
        window.runToRest(wait)
        const gl=backend==='webgl2'?canvas.getContext('webgl2'):null
        if(gl?gl.getError()!==gl.NO_ERROR:backend!=='canvas2d'||!canvas.getContext('2d')){
          throw Error('Invalid renderer or GL error: '+backend)
        }
        return canvas.toDataURL('image/png').split(',')[1]
      },{backend,wait})
      fs.writeFileSync(path.join(dest,name+'.png'),Buffer.from(png,'base64'))
    }
    assert.deepEqual(errors,[])
    runs[backend]={requests,shots:photos.length}
    await page.close()
  }
  console.log(JSON.stringify({browser:browser.version(),runs}))
}finally{
  await browser.close()
}
