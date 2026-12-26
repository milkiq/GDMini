// After npm run build and npm ci --prefix compat:
// python -X utf8 build/cli.py tests/input_browser --target browser --renderer webgl2 --out .work/input-browser
// node tests/input_browser.cjs .work/input-browser
const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,hasTouch){
  const page=await browser.newPage({hasTouch,viewport:{width:256,height:128}})
  const messages=[],errors=[]
  page.on('console',m=>{if(m.type()==='log')messages.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  try{
    const ready=page.waitForEvent('console',{predicate:m=>m.text().startsWith('platform '),timeout:15000})
    await Promise.all([ready,page.goto(pathToFileURL(resolve(process.argv[2],'payload/index.html')).href)])
    assert.equal(await page.evaluate(()=>navigator.maxTouchPoints),hasTouch?1:0)
    assert.ok(await page.evaluate(()=>!!document.querySelector('canvas').getContext('webgl2')))
    assert.deepEqual(messages,['platform true Web '+hasTouch])
    messages.length=0
    if(hasTouch){
      const driver=await page.context().newCDPSession(page)
      const a={id:1,x:80,y:80},b={id:2,x:180,y:80}
      for(const [type,touchPoints] of [['touchStart',[a]],['touchStart',[a,b]],['touchEnd',[b]],['touchEnd',[a]]])
        await driver.send('Input.dispatchTouchEvent',{type,touchPoints})
    }else await page.mouse.click(80,80)
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>resolve())))
    assert.deepEqual(errors,[])
    assert.equal(await page.locator('pre').textContent(),'')
    const down='child mouse 40.0,40.0 true',up='child mouse 40.0,40.0 false'
    assert.deepEqual(messages,hasTouch?
      [down,'child touch true','outer touch true','outer touch false','outer pressed',up,'child touch false','child pressed']:
      [down,up,'child pressed'])
  }finally{await page.close()}
}

async function main(){
  // A touch-capable desktop can still report hardware contacts with hasTouch
  // disabled. Set Blink's desktop baseline before enabling the touch context.
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--blink-settings=maxTouchPoints=0','--disable-background-networking','--disable-sync']})
  try{
    for(const touch of [true,false])await exercise(browser,touch)
    console.log('WebGL2 touch and desktop input passed on Chrome',browser.version())
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
