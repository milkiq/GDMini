// Use the production host and its asset loader. Only RAF and local file
// delivery are controlled, and all state transitions are pointer events.
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')

async function capture(browser,renderer){
  const root=path.join(process.argv[2],renderer),errors=[]
  const page=await browser.newPage({viewport:{width:256,height:192},deviceScaleFactor:1,serviceWorkers:'block'})
  page.setDefaultTimeout(18000)
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.addInitScript(()=>{
      const queue=[]
      window.requestAnimationFrame=f=>queue.push(f)
      window.ready=()=>queue.length>0
      window.render=(frame,gl)=>{
        const canvas=document.querySelector('canvas')
        if(queue.length!==1||canvas.width!==256||canvas.height!==192)throw Error('Invalid presentation')
        const ctx=canvas.getContext(gl?'webgl2':'2d')
        queue.shift()(frame*1000/60)
        const png=canvas.toDataURL().split(',')[1]
        if(gl&&(ctx.isContextLost()||ctx.getError()!==ctx.NO_ERROR))throw Error('WebGL2 draw failed')
        if(!gl&&ctx.globalCompositeOperation!=='source-over')throw Error('Canvas blend leaked')
        return png
      }
    })
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^(?:index\.html|game\.js|assets\/[0-9a-f]{64}\.png)$/.test(key)){
        errors.push(url.href);return route.abort()
      }
      return route.fulfill({path:path.join(root,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    await page.waitForFunction(()=>window.ready()||!document.querySelector('pre').hidden,null,{polling:20})
    assert.equal(await page.locator('pre').innerText(),'')
    for(let i=0;i<5;i++){
      if(i)await page.mouse.click(248,168)
      const image=await page.evaluate(([n,gl])=>window.render(n,gl),[i,renderer==='webgl2'])
      fs.writeFileSync(path.join(root,'event-'+i+'.png'),Buffer.from(image,'base64'))
    }
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
  }finally{await page.close()}
}

async function main(){
  const browser=await launch()
  try{
    for(const name of ['webgl2','canvas2d'])await capture(browser,name)
    console.log(JSON.stringify({browser:browser.version()}))
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
