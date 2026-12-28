const assert=require('node:assert/strict')
const {writeFileSync}=require('node:fs')
const {resolve}=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')

// Read before the WebGL drawing buffer is discarded. Return top-down RGBA
// for comparison with both Compatibility and an integer-edged reference.
function prepare(){
  const frames=[]
  window.requestAnimationFrame=fn=>frames.push(fn)
  window.ready=()=>frames.length>0
  window.inspectFrame=renderer=>{
    for(const ms of [0,17,34]){
      if(frames.length!==1)throw Error('Expected one scheduled frame')
      frames.shift()(ms)
    }
    const canvas=document.querySelector('canvas'),w=320,h=180
    if(canvas.width!==w||canvas.height!==h)throw Error('Unexpected parallax framebuffer dimensions')
    let bytes
    if(renderer==='webgl2'){
      const gl=canvas.getContext('webgl2'),src=new Uint8Array(w*h*4)
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,src)
      if(gl.isContextLost()||gl.getError()!==gl.NO_ERROR)throw Error('WebGL readback error')
      bytes=new Uint8Array(src.length)
      for(let y=0;y<h;y++)bytes.set(src.subarray(y*w*4,(y+1)*w*4),(h-1-y)*w*4)
    }else bytes=canvas.getContext('2d').getImageData(0,0,w,h).data
    let s=''
    for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384))
    return btoa(s)
  }
}

async function render(browser,renderer){
  const dir=resolve(process.argv[2],renderer)
  const page=await browser.newPage({viewport:{width:320,height:180},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.stack))
  page.on('console',m=>{if(m.type()==='error'||/GL_INVALID_|WebGL: INVALID_/.test(m.text()))errors.push(m.text())})
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!=='https://parallax.invalid')return route.abort()
      if(url.pathname==='/favicon.ico')return route.fulfill({status:204,body:''})
      if(!['/index.html','/game.js'].includes(url.pathname))return route.abort()
      return route.fulfill({path:resolve(dir,'payload',url.pathname.slice(1))})
    })
    await page.addInitScript(prepare)
    await page.goto('https://parallax.invalid/index.html')
    await page.waitForFunction(()=>window.ready()||document.querySelector('pre:not([hidden])')?.innerText,
      null,{polling:25,timeout:10000})
    assert.deepEqual(errors,[])
    const rgba=await page.evaluate(r=>window.inspectFrame(r),renderer)
    assert.deepEqual(errors,[])
    assert.equal((await page.locator('pre').allTextContents()).join(''),'')
    writeFileSync(resolve(dir,'frame.rgba'),Buffer.from(rgba,'base64'))
  }finally{await page.close()}
}

async function run(){
  const browser=await launch()
  try{for(const renderer of ['canvas2d','webgl2'])await render(browser,renderer)}
  finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
