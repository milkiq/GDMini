// Actual Chromium input dispatch and both released canvas implementations.
// No devtools object handles, synthetic JS pointer events or game state access.
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')
const steps=JSON.parse(fs.readFileSync(path.join(__dirname,'p6_touch_steps.json'),'utf8'))

async function run(browser,backend){
  const folder=path.join(process.argv[2],'floating',backend==='canvas2d'?'browser':'webgl2')
  const page=await browser.newPage({viewport:{width:400,height:300},hasTouch:true,
    deviceScaleFactor:2,serviceWorkers:'block'})
  page.setDefaultTimeout(18000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  try{
    await page.addInitScript(()=>{
      const queue=[]
      window.contacts=[]
      for(const kind of ['pointerdown','pointermove','pointerup','pointercancel'])
        window.addEventListener(kind,e=>contacts.push([kind,e.pointerId,e.clientX,e.clientY]),true)
      window.requestAnimationFrame=f=>queue.push(f)
      window.ready=()=>queue.length>0
      window.render=(i,gl)=>{
        const canvas=document.querySelector('canvas')
        if(queue.length!==1||canvas.width!==800||canvas.height!==600)
          throw Error('Unexpected touch surface or clock')
        const ctx=canvas.getContext(gl?'webgl2':'2d')
        queue.shift()(i*1000/60)
        const png=canvas.toDataURL().split(',')[1]
        if(gl&&(ctx.isContextLost()||ctx.getError()!==ctx.NO_ERROR))throw Error('WebGL error')
        return png
      }
    })
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!['index.html','game.js'].includes(key)){
        errors.push(url.href)
        return route.abort()
      }
      return route.fulfill({path:path.join(folder,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    await page.waitForFunction(()=>window.ready()||!document.querySelector('pre').hidden,null,{polling:20})
    assert.equal(await page.locator('pre').innerText(),'')
    const driver=await page.context().newCDPSession(page),contacts=new Map()
    const capture=i=>page.evaluate(([n,gl])=>window.render(n,gl),[i,backend==='webgl2'])
    await capture(0)
    for(const [i,step] of steps.entries()){
      for(const [op,id,x,y] of step.screen){
        const start=await page.evaluate(()=>contacts.length)
        if(op==='up')contacts.delete(id)
        else contacts.set(id,{id,x,y:y+30})
        const type={down:'touchStart',move:'touchMove',up:'touchEnd'}[op]
        await driver.send('Input.dispatchTouchEvent',{type,touchPoints:op==='up'?[{id,x,y:y+30}]:[...contacts.values()]})
        // Chromium may coalesce moves before pointer dispatch. Advance the
        // game clock after the observed action, never on a fixed timeout.
        await page.waitForFunction(([n,kind,x,y])=>window.contacts.slice(n).some(
          ([k,,u,v])=>k===kind&&Math.abs(u-x)<.01&&Math.abs(v-y)<.01),
          [start,'pointer'+op,x,y+30],{polling:5,timeout:3000}).catch(async error=>{
            throw Error(error.message+' '+step.id+' '+JSON.stringify(await page.evaluate(()=>window.contacts)))
          })
      }
      const png=await capture(i+1)
      fs.writeFileSync(path.join(folder,'control-'+i+'.png'),Buffer.from(png,'base64'))
    }
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
  }finally{await page.close()}
}

async function main(){
  const browser=await launch()
  try{
    for(const backend of ['canvas2d','webgl2'])await run(browser,backend)
    console.log(JSON.stringify({browser:browser.version()}))
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
