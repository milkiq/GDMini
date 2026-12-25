// Exercise the actual browser package and the production pointer route.
// Clock steps choose a capture point only. State transitions come from taps.
'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')
const [root]=process.argv.slice(2)

function clock({gl,fault}){
  const queue=[]
  let ctx,draws,switches
  window.requestAnimationFrame=f=>queue.push(f)
  window.materialReady=()=>queue.length>0
  window.materialStep=n=>{
    const canvas=document.querySelector('canvas')
    if(canvas.width!==320||canvas.height!==180||document.elementFromPoint(160,90)!==canvas)
      throw Error('Unexpected canvas')
    if(!ctx){
      ctx=canvas.getContext(gl?'webgl2':'2d')
      if(!ctx)throw Error('Missing requested backend')
      if(gl){
        const blend=ctx.blendFunc.bind(ctx),draw=ctx.drawArrays.bind(ctx)
        ctx.blendFunc=(a,b)=>{
          if(a!==ctx.ONE||![ctx.ONE,ctx.ONE_MINUS_SRC_ALPHA].includes(b))throw Error('Invalid blend')
          switches.push(Number(b===ctx.ONE))
          blend(a,fault?ctx.ONE_MINUS_SRC_ALPHA:b)
        }
        ctx.drawArrays=(...args)=>{draws.push(switches.at(-1));draw(...args)}
      }else{
        for(const key of ['fillRect','drawImage','fill']){
          const call=ctx[key].bind(ctx)
          ctx[key]=(...args)=>{
            const mode=ctx.globalCompositeOperation
            if(!['lighter','source-over'].includes(mode))throw Error('Unknown blend')
            draws.push(Number(mode==='lighter'))
            call(...args)
          }
        }
      }
    }
    draws=[];switches=[]
    if(queue.length!==1)throw Error('Invalid RAF queue')
    queue.shift()(n*1000/60)
    const image=canvas.toDataURL().split(',')[1]
    if(gl){
      if(ctx.isContextLost()||ctx.getError()!==ctx.NO_ERROR||ctx.getParameter(ctx.DRAW_FRAMEBUFFER_BINDING)!==null||
         ctx.getContextAttributes().preserveDrawingBuffer)throw Error('Invalid GL context')
    }else if(ctx.globalCompositeOperation!=='source-over')throw Error('Canvas blend leaked')
    return {image,draws,switches,backend:gl?ctx.getParameter(ctx.VERSION):'2d'}
  }
}

async function capture(browser,renderer,fault=false){
  const gl=renderer==='webgl2'
  const base=path.join(root,renderer,'payload')
  const dest=path.join(root,fault?'fault':renderer)
  if(fault)fs.mkdirSync(dest)
  const page=await browser.newPage({viewport:{width:320,height:180},deviceScaleFactor:1,serviceWorkers:'block'})
  const rows=[],errors=[]
  page.setDefaultTimeout(18000)
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.addInitScript(clock,{gl,fault})
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^(?:index\.html|game\.js|assets\/[0-9a-f]{64}\.png)$/.test(key)){
        errors.push(url.href)
        return route.abort()
      }
      return route.fulfill({path:path.join(base,key)})
    })
    await page.goto('https://gdmini.test/index.html')
    await page.waitForFunction(()=>window.materialReady()||!document.querySelector('pre').hidden,null,{polling:20})
    assert.equal(await page.locator('pre').innerText(),'')
    for(let i=0;i<(fault?1:7);i++){
      if(i)await page.mouse.click(280,160)
      const {image,...proof}=await page.evaluate(n=>window.materialStep(n),i)
      assert.ok(proof.draws.length>0)
      if(gl)assert.match(proof.backend,/^WebGL 2\.0/)
      fs.writeFileSync(path.join(dest,'event-'+i+'.png'),Buffer.from(image,'base64'))
      rows.push(proof)
    }
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
    return rows
  }finally{await page.close()}
}

async function main(){
  const browser=await launch()
  try{
    const report={browser:browser.version()}
    for(const key of ['webgl2','canvas2d'])report[key]=await capture(browser,key)
    report.fault=await capture(browser,'webgl2',true)
    console.log(JSON.stringify(report))
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
