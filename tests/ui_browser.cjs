// Replay only gestures the production host can deliver. No game-side probe.
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {environment,launch}=require('../compat/p5_browser.cjs')
const steps=JSON.parse(fs.readFileSync(path.join(__dirname,'ui_steps.json')))
const count=steps.findIndex(([op])=>!['mount','touch','cancel'].includes(op))
const [root]=process.argv.slice(2)

function canvasClock(){
  const queue=[]
  window.requestAnimationFrame=f=>queue.push(f)
  window.p5Ready=()=>queue.length>0
  window.p5Step=n=>{
    if(queue.length!==1)throw Error('Unexpected frame queue')
    queue.shift()(n*1000/60)
    const canvas=document.querySelector('canvas')
    if(!canvas.getContext('2d'))throw Error('Expected Canvas2D')
    return [[n,canvas.toDataURL().split(',')[1]]]
  }
  window.p5Proof=()=>({type:'canvas2d'})
}

async function capture(browser,renderer){
  const dest=path.join(root,renderer)
  const page=await browser.newPage({viewport:{width:320,height:180},deviceScaleFactor:1,serviceWorkers:'block'})
  page.setDefaultTimeout(16000)
  const errors=[],reads=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    const spec={capture:Array.from({length:count},(_,i)=>i+1),render_hz:60,inputs:[]}
    await page.addInitScript(renderer==='webgl2'?environment:canvasClock,{spec,fault:null})
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      const key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^(?:index\.html|game\.js|assets\/[0-9a-f]{64}\.png)$/.test(key)){
        errors.push(url.href)
        return route.abort()
      }
      reads.push(key)
      return route.fulfill({path:path.join(dest,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    await page.waitForFunction(()=>window.p5Ready()||!document.querySelector('pre').hidden,null,{polling:20})
    assert.equal(await page.locator('pre').innerText(),'')
    await page.evaluate(()=>window.p5Step(0))
    for(let i=0;i<count;i++){
      const [op,x,y,pressed]=steps[i]
      if(op!=='mount'){
        await page.mouse.move(x,y)
        if(pressed)await page.mouse.down()
        else{
          if(op==='cancel'){
            await page.evaluate(([clientX,clientY])=>document.querySelector('canvas').dispatchEvent(
              new PointerEvent('pointercancel',{pointerId:1,clientX,clientY})),[x,y])
          }
          await page.mouse.up()
        }
      }
      const [[id,png]]=await page.evaluate(n=>window.p5Step(n),i+1)
      assert.equal(id,i+1)
      fs.writeFileSync(path.join(dest,'event-'+String(id).padStart(2,'0')+'.png'),Buffer.from(png,'base64'))
    }
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
    assert.equal(reads.filter(x=>x==='game.js').length,1)
    const evidence=await page.evaluate(()=>window.p5Proof())
    if(renderer==='webgl2'){
      assert.ok(evidence.draws>0&&evidence.version.startsWith('WebGL 2.0'))
      assert.equal(evidence.glError,0)
      assert.equal(evidence.attributes.preserveDrawingBuffer,false)
      assert.equal(evidence.contextLost,false)
    }
    assert.equal(evidence.type,renderer)
    return {evidence,count,reads}
  }finally{await page.close()}
}

async function main(){
  assert.ok(count>0)
  const browser=await launch()
  try{
    const report={browser:browser.version()}
    for(const backend of ['webgl2','canvas2d'])report[backend]=await capture(browser,backend)
    console.log(JSON.stringify(report))
  }finally{await browser.close()}
}
main().catch(err=>{console.error(err);process.exitCode=1})
