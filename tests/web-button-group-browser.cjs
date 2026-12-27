// python -B -X utf8 tests/web_button_group.py --chrome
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
  const click=async(x,y,button='left')=>{await page.mouse.click(x,y,{button});await frame()}
  const tap=async(x,y)=>{await page.touchscreen.tap(x,y);await frame()}
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),key=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^([\w-]+\/)*[\w.-]+$/.test(key))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],renderer,'payload',key)})
    })
    await page.goto('https://gdmini.test/index.html')
    const sample=()=>page.evaluate(mode=>new Promise(resolve=>requestAnimationFrame(()=>{
      const canvas=document.querySelector('canvas')
      if(!canvas){resolve([]);return}
      const gl=mode==='webgl2'?canvas.getContext('webgl2'):null
      const pixel=new Uint8Array(4)
      if(gl)gl.readPixels(32,canvas.height-1-132,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      else pixel.set(canvas.getContext('2d').getImageData(32,132,1,1).data)
      resolve([...pixel])
    })),renderer)
    let before=[]
    for(let n=0;n<80;n++){
      before=await sample()
      if(before[0]>220&&before[1]<30||errors.length)break
    }
    assert.equal(await page.locator('pre').textContent(),'')
    assert.ok(before[0]>220&&before[1]<30,String(before))
    await click(32,24)
    await click(154,24)
    await tap(30,78)
    await tap(36,165)
    await tap(96,172)
    await tap(96,172)
    await click(165,144)
    await page.mouse.move(165,144)
    await page.mouse.down({button:'right'})
    await page.mouse.move(300,200)
    await page.mouse.up({button:'right'})
    await frame()
    assert.deepEqual(events,['first A','first B','second A','masked','under','masked'])
    await click(165,144,'right')
    assert.equal(events.at(-1),'right')
    assert.deepEqual(await sample(),[255,255,255,255])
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
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 shared buttons, right-click drag, touch masks and focus texture')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
