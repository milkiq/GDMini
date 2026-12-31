// python -B -X utf8 tests/web_ui.py --chrome
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,hasTouch){
  const page=await browser.newPage({hasTouch,viewport:{width:320,height:240}})
  page.setDefaultTimeout(5000)
  const messages=[],errors=[]
  page.on('console',m=>{if(m.type()==='log')messages.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  const click=(x,y)=>hasTouch?page.touchscreen.tap(x,y):page.mouse.click(x,y)
  const field=page.locator('input')
  try{
    await page.goto(pathToFileURL(resolve(process.argv[2],'payload/index.html')).href)
    await page.waitForFunction(()=>!!document.querySelector('canvas')?.getContext('webgl2'))
    // Wait for the atlas and the frame loop before the first pointer event.
    for(let i=0;i<30&&!await field.count();i++){
      await click(30,20)
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())))
    }
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    assert.equal(await field.count(),1)
    assert.equal(await field.evaluate(e=>document.activeElement===e),true)
    await page.keyboard.type('abcd')
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.insertText('中😀')
    assert.equal(await field.inputValue(),'abc中😀d')
    await page.keyboard.press('Backspace')
    assert.equal(await field.inputValue(),'abc中d')
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.insertText('1234567890')
    assert.equal(await field.inputValue(),'12345678')
    await page.keyboard.press('Enter')
    assert.equal(await field.count(),0)
    assert.deepEqual(messages,['submit 12345678'])
    await click(40,20)
    await page.keyboard.press('Tab')
    assert.equal(await field.count(),0)
    await click(116,70)
    await click(30,150)
    if(!hasTouch){
      await page.mouse.move(110,70)
      await page.mouse.wheel(0,-80)
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    }
    assert.deepEqual(messages,hasTouch?['submit 12345678','level 50.0','toggle true']:
      ['submit 12345678','level 50.0','toggle true','level 55.0'])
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
    console.log('PASS Chrome',browser.version(),'WebGL2 editable text, keyboard, mouse and touch')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
