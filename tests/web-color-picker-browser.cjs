// python -B -X utf8 tests/web_color_picker.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,renderer){
  const page=await browser.newPage({viewport:{width:900,height:740}})
  page.setDefaultTimeout(6000)
  const errors=[],events=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='log')events.push(m.text())})
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const click=async(x,y)=>{await page.mouse.click(x,y);await frame()}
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
      resolve([[248,40],[284,144],[298,144],[360,144],[520,55],[648,110]].map(([x,y])=>{
        const pixel=new Uint8Array(4)
        if(gl)gl.readPixels(x,canvas.height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
        else pixel.set(canvas.getContext('2d').getImageData(x,y,1,1).data)
        return [...pixel]
      }))
    })),renderer)
    let before=[]
    for(let n=0;n<50;n++){
      before=await sample()
      if(before[0]?.[0]>180||errors.length)break
    }
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    const [red,cyan,clipped,back,blue]=before
    assert.ok(red[0]>200&&red[1]<50&&red[2]<50,String(red))
    assert.ok(cyan[0]<30&&cyan[1]>210&&cyan[2]>210,String(cyan))
    assert.deepEqual(clipped,back)
    assert.ok(blue[2]>180&&blue[0]<60,String(blue))
    await click(144,80)
    assert.equal(events.filter(s=>s.startsWith('color ')).length,2,events.join(' / '))
    await click(284,144)
    const updated=(await sample())[0]
    assert.ok(updated[0]<45&&updated[1]>200&&updated[2]>200,String(updated))
    await click(545,55)
    assert.ok(events.includes('created'),events.join(' / '))
    const popup=(await sample())[5]
    assert.ok(popup[2]>180&&popup[0]<65,String(popup))
    await click(547,150)
    assert.ok(events.some(s=>s.startsWith('button ')),events.join(' / '))
    await page.keyboard.press('Escape')
    await frame()
    assert.ok(events.includes('closed'),events.join(' / '))
    const after=await sample()
    assert.deepEqual(after[4],blue)
    assert.deepEqual(after[5],before[5])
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
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 ColorPicker field, hue, clip and popup')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
