// python -B -X utf8 tests/web_ui_menus.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,hasTouch){
  const page=await browser.newPage({hasTouch,viewport:{width:480,height:320}})
  page.setDefaultTimeout(5000)
  const messages=[],errors=[]
  page.on('console',m=>{if(m.type()==='log')messages.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  const click=(x,y)=>hasTouch?page.touchscreen.tap(x,y):page.mouse.click(x,y)
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  try{
    await page.goto(pathToFileURL(resolve(process.argv[2],'payload/index.html')).href)
    await page.waitForFunction(()=>!!document.querySelector('canvas')?.getContext('webgl2'))
    for(let i=0;i<30&&!messages.length;i++){
      await click(90,147)
      await frame()
    }
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    assert.deepEqual(messages,['page 1'])
    await click(260,23)
    await frame()
    await click(260,94)
    await frame()
    assert.deepEqual(messages,['page 1','choice 1'])
    await click(260,23)
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('Enter')
    await frame()
    assert.deepEqual(messages,['page 1','choice 1','choice 0'])
    if(hasTouch){
      const driver=await page.context().newCDPSession(page)
      for(const [type,touchPoints] of [['touchStart',[{id:4,x:50,y:80}]],
        ['touchMove',[{id:4,x:50,y:42}]],['touchEnd',[]]])
        await driver.send('Input.dispatchTouchEvent',{type,touchPoints})
    }else{
      await page.mouse.move(50,65)
      await page.mouse.wheel(0,120)
    }
    await frame()
    assert.ok(messages.some(v=>v.startsWith('scrolled ')&&Number(v.slice(9))>0),messages)
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
  }finally{await page.close()}
}
async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    for(const touch of [false,true])await exercise(browser,touch)
    console.log('PASS Chrome',browser.version(),'WebGL2 scroll, tabs and popup selection via touch, mouse and keyboard')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
