// python -B -X utf8 tests/web_item_list.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,renderer){
  const page=await browser.newPage({viewport:{width:400,height:240}})
  page.setDefaultTimeout(6000)
  const errors=[],events=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='log')events.push(m.text())})
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const press=async key=>{await page.keyboard.press(key);await frame()}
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
      const pixel=new Uint8Array(4)
      if(gl)gl.readPixels(165,canvas.height-1-25,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel)
      else pixel.set(canvas.getContext('2d').getImageData(165,25,1,1).data)
      resolve([...pixel])
    })),renderer)
    let before=[]
    for(let n=0;n<50;n++){
      before=await sample()
      if(before[0]>180&&before[1]<40||errors.length)break
    }
    assert.equal(await page.locator('pre').textContent(),'')
    assert.ok(before[0]>180&&before[1]<40,String(before))
    await click(32,28)
    const selected=await sample()
    assert.ok(selected[1]>before[1]+42,String(selected))
    await click(32,50)
    assert.deepEqual(events,['selected 0'])
    await press('ArrowDown')
    await press('Enter')
    assert.ok(events.includes('selected 2')&&events.includes('activated 2'),events.join(' / '))
    await page.mouse.move(56,61)
    const count=events.length
    await page.mouse.wheel(0,120)
    for(let i=0;i<15&&events.length===count;i++)await frame()
    assert.match(events.at(-1),/^scroll /)
    await click(242,28)
    await page.keyboard.down('ControlOrMeta')
    await click(325,28)
    await click(242,28)
    await page.keyboard.up('ControlOrMeta')
    await page.keyboard.down('Shift')
    await click(242,92)
    await page.keyboard.up('Shift')
    assert.deepEqual(events.filter(s=>s.startsWith('toggle ')),[
      'toggle 0 true','toggle 1 true','toggle 0 false','toggle 0 true','toggle 2 true','toggle 4 true'
    ])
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
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 ItemList scrolling, multiselect, activation and item colors')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
