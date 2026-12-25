// Browser-side negative controls. Exercise the actual instrumentation in Chrome.
'use strict'
const assert=require('node:assert/strict')
const {launch,environment}=require('../compat/p5_browser.cjs')

async function check(browser,which){
  const page=await browser.newPage({viewport:{width:64,height:48},deviceScaleFactor:1})
  try{
    await page.setContent('<canvas width="64" height="48"></canvas>')
    await page.evaluate(environment,{spec:{inputs:[],capture:[1],render_hz:60},fault:null})
    return await page.evaluate(kind=>{
      const main=document.querySelector('canvas')
      if(kind==='hidden')main.style.opacity='0'
      if(kind==='occluded')main.insertAdjacentHTML('afterend','<div style="position:fixed;inset:0"></div>')
      const canvas=kind==='detached'?document.createElement('canvas'):main
      if(kind==='canvas2d'){canvas.getContext('2d');return false}
      const gl=canvas.getContext('webgl2',{preserveDrawingBuffer:false})
      if(!gl)throw Error('Missing WebGL2')
      if(kind==='error')gl.enable(0)
      function loop(){
        if(kind!=='empty'){
          gl.clearColor(.4,.2,.9,1)
          gl.clear(gl.COLOR_BUFFER_BIT)
        }
        requestAnimationFrame(loop)
      }
      requestAnimationFrame(loop)
      window.p5Step(0)
      const shots=window.p5Step(1)
      return {...window.p5Proof(),shots:shots.length,png:shots[0]?.[1]?.slice(0,8)}
    },which)
  }finally{await page.close()}
}

async function main(){
  const browser=await launch()
  try{
    const result=await check(browser,'clear')
    assert.equal(result.type,'webgl2')
    assert.equal(result.attributes.preserveDrawingBuffer,false)
    assert.equal(result.shots,1)
    assert.equal(result.png,'iVBORw0K')
    assert.equal(result.presents,2)
    assert.equal(result.clears,2)
    await assert.rejects(check(browser,'canvas2d'),/Main canvas must use WebGL2/)
    await assert.rejects(check(browser,'empty'),/No default-framebuffer work/)
    await assert.rejects(check(browser,'detached'),/No WebGL2 drawing on the visible canvas/)
    await assert.rejects(check(browser,'hidden'),/hidden or obscured/)
    await assert.rejects(check(browser,'occluded'),/hidden or obscured/)
    await assert.rejects(check(browser,'error'),/GL error/)
    console.log('PASS WebGL2 and six rejected browser controls',result.renderer)
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
