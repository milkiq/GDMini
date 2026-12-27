// python -B -X utf8 tests/web_stylebox.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,renderer){
  const page=await browser.newPage({viewport:{width:400,height:240},hasTouch:true})
  page.setDefaultTimeout(6000)
  const errors=[],events=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='log')events.push(m.text())})
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const tap=async step=>{
    await page.touchscreen.tap(230,164)
    await frame()
    assert.equal(events.at(-1),'step '+step)
  }
  const sample=(...points)=>page.evaluate(([mode,coords])=>new Promise(resolve=>requestAnimationFrame(()=>{
    const canvas=document.querySelector('canvas')
    if(!canvas){resolve([]);return}
    const gl=mode==='webgl2'?canvas.getContext('webgl2'):null
    const rgb=coords.map(([x,y])=>{
      const pixel=new Uint8Array(4)
      if(gl)gl.readPixels(x,canvas.height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      else pixel.set(canvas.getContext('2d').getImageData(x,y,1,1).data)
      return [...pixel].slice(0,3)
    })
    resolve(rgb)
  })),[renderer,points])
  const red=[255,0,0],green=[0,255,0],blue=[0,0,255],yellow=[255,255,0]
  const cyan=[0,255,255],magenta=[255,0,255],white=[255,255,255]
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^([\w-]+\/)*[\w.-]+$/.test(key))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],renderer,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    for(let n=0;n<80;n++){
      const [center]=await sample([80,60])
      if(center?.[0]===255&&center?.[1]===0||errors.length)break
    }
    assert.equal(await page.locator('pre').textContent(),'')
    const centers=[[80,60],[240,60],[80,170]]
    assert.deepEqual(await sample(...centers),[red,red,blue])
    const [background]=await sample([380,224])
    assert.deepEqual(await sample([20,20],[20,99],[21,60],[23,60],[80,21],[80,22],[80,93],[80,94],[147,60],[145,60]),
      [background,yellow,yellow,red,yellow,red,red,yellow,yellow,red])
    assert.deepEqual(await sample([28,29],[44,29],[153,60]),[cyan,red,background])
    await tap(1)
    assert.deepEqual(await sample(...centers,[28,29],[44,29],[153,60]),[green,green,blue,green,cyan,yellow])
    await tap(2)
    assert.deepEqual(await sample(...centers),[blue,green,blue])
    await tap(3)
    assert.deepEqual(await sample(...centers),[blue,background,blue])
    await tap(4)
    assert.deepEqual(await sample([183,60],[240,60]),[white,magenta])
    await tap(5)
    assert.deepEqual(await sample([183,60],[240,60]),[white,background])
    await tap(6)
    assert.deepEqual(await sample(...centers),[cyan,cyan,cyan])
    await tap(7)
    assert.deepEqual(await sample(...centers,[35,28]),[green,green,cyan,yellow])
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
  }finally{await page.close()}
}
async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    await exercise(browser,'canvas2d')
    await exercise(browser,'webgl2')
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 asymmetric style margins, live edits and fallback')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
