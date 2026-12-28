// Optional pixel checks for python tests/web_stylebox_extra.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function check(browser,backend){
  const page=await browser.newPage({viewport:{width:160,height:112}})
  page.setDefaultTimeout(8000)
  const errors=[]
  page.on('pageerror',error=>errors.push(error.message))
  const points=[[7,6],[9,6],[15,6],[39,6],[41,6],[7,35],[24,17],
    [11,50],[47,50],[11,81],[68,14],[112,16],[113,16],[76,26],[107,28],[108,28],
    [71,48],[72,48],[72,69],[72,70],[150,100]]
  const texel=(x,y)=>[30+10*x,160+2*y,166],red=[255,0,0]
  try{
    await page.route('**/*',route=>{
      const {origin,pathname}=new URL(route.request().url())
      if(origin!=='https://gdmini.test'||!/^\/(?:[\w-]+\/)*[\w.-]+$/.test(pathname))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],backend,'payload',pathname.slice(1))})
    })
    await page.goto('https://gdmini.test/index.html')
    const pixels=await page.evaluate(([backend,points])=>new Promise(done=>{
      let tries=0
      const read=()=>{
        const canvas=document.querySelector('canvas')
        if(!canvas){if(++tries<120)requestAnimationFrame(read);else done([]);return}
        const gl=backend==='webgl2'?canvas.getContext('webgl2'):null
        const list=points.map(([x,y])=>{
          const rgba=new Uint8Array(4)
          if(gl)gl.readPixels(x,canvas.height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,rgba)
          else rgba.set(canvas.getContext('2d').getImageData(x,y,1,1).data)
          return [...rgba].slice(0,3)
        })
        if(list[0][0]===60&&list[0][2]===166||++tries>=120)done(list)
        else requestAnimationFrame(read)
      }
      requestAnimationFrame(read)
    }),[backend,points])
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    const bg=pixels.at(-1)
    assert.deepEqual(pixels,[texel(3,4),texel(5,4),texel(5,4),texel(5,4),texel(11,4),texel(3,11),bg,
      texel(3,4),texel(11,4),texel(3,11),red,red,bg,red,red,bg,
      bg,texel(4,6),texel(4,9),bg,bg],backend)
  }finally{await page.close()}
}
async function run(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    for(const backend of ['canvas2d','webgl2'])await check(browser,backend)
    console.log('PASS style box atlas, crop, omitted middle, line growth and clipping in Canvas2D and WebGL2')
  }finally{await browser.close()}
}
run().catch(error=>{console.error(error);process.exitCode=1})
