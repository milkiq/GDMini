// python -B -X utf8 tests/web_text_edit.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,renderer){
  const page=await browser.newPage({viewport:{width:400,height:240}})
  page.setDefaultTimeout(6000)
  const errors=[],events=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',msg=>{if(msg.type()==='log')events.push(msg.text())})
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  const press=async key=>{await page.keyboard.press(key);await frame()}
  const click=async(x,y)=>{await page.mouse.click(x,y);await frame()}
  const pixel=(x,y)=>page.evaluate(([mode,x,y])=>new Promise(resolve=>requestAnimationFrame(()=>{
    const canvas=document.querySelector('canvas'),gl=mode==='webgl2'?canvas.getContext('webgl2'):null
    const p=new Uint8Array(4)
    if(gl)gl.readPixels(x,canvas.height-1-y,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p)
    else p.set(canvas.getContext('2d').getImageData(x,y,1,1).data)
    resolve([...p])
  })),[renderer,x,y])
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url()),path=url.pathname.slice(1)
      if(url.origin!=='https://gdmini.test'||!/^([\w-]+\/)*[\w.-]+$/.test(path))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],renderer,'payload',path)})
    })
    await page.goto('https://gdmini.test/index.html')
    const field=page.locator('textarea')
    for(let i=0;i<40&&!await field.count();i++)await click(32,26)
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    assert.equal(await field.count(),1)
    await page.keyboard.insertText('Go😉')
    await press('Enter')
    await page.keyboard.insertText('Room')
    await frame()
    assert.equal(await field.inputValue(),'Go😉\nRoom')
    assert.ok(events.includes('lines 2 caret 1 4'),events.join(' / '))
    const first=await pixel(140,24),second=await pixel(140,52)
    assert.ok(second[0]>155&&second[1]<55&&second[0]>first[0]+90,String([first,second]))
    await press('Home')
    await press('Shift+End')
    assert.deepEqual(await field.evaluate(el=>[el.selectionStart,el.selectionEnd]),[5,9])
    const selection=await pixel(15,40)
    assert.ok(selection[2]>175&&selection[0]<80,String(selection))
    await page.keyboard.insertText('房间')
    await frame()
    assert.equal(await field.inputValue(),'Go😉\n房间')
    assert.ok(events.includes('lines 2 caret 1 2'),events.join(' / '))
    await press('Control+z')
    assert.equal(await field.inputValue(),'Go😉\nRoom')
    await press('Control+y')
    assert.equal(await field.inputValue(),'Go😉\n房间')
    await press('ArrowUp')
    await press('End')
    await press('Backspace')
    assert.equal(await field.inputValue(),'Go\n房间')
    await click(276,32)
    assert.equal(await field.count(),0)
    await click(51,134)
    assert.equal(await page.locator('input').count(),1)
    assert.equal(await field.count(),0)
    await click(52,55)
    assert.equal(await page.locator('input').count(),0)
    assert.equal(await field.inputValue(),'Go\n房间')
    await press('End')
    const ime=await page.context().newCDPSession(page),changes=events.length
    await ime.send('Input.imeSetComposition',{text:'wan',selectionStart:3,selectionEnd:3})
    await frame()
    assert.equal(events.length,changes)
    await ime.send('Input.insertText',{text:'玩'})
    await frame()
    assert.equal(await field.inputValue(),'Go\n房间玩')
    assert.equal(events.length,changes+1)
    await ime.detach()
    await press('Escape')
    assert.equal(await field.count(),0)
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
  }finally{await page.close()}
}
async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    for(const renderer of ['canvas2d','webgl2'])await exercise(browser,renderer)
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 textarea composition, undo and selection colors')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
