// Use the real exported page, script logs and browser input. No runtime hook
// or browser permission for other displays, location, camera or clipboard.
const assert=require('node:assert/strict')
const {resolve,basename}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,dest){
  const context=await browser.newContext({viewport:{width:640,height:360},screen:{width:834,height:480},
    deviceScaleFactor:2,hasTouch:true,locale:'es-MX',colorScheme:'dark',reducedMotion:'reduce'})
  await context.route(/^https?:/,route=>route.abort())
  const page=await context.newPage(),logs=[],errors=[]
  const line=m=>m.text().trim().replace(/\s+/g,' ')
  page.on('console',m=>{if(m.type()==='log')logs.push(line(m))})
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(12000)
  const contains=re=>logs.some(line=>re.test(line))
  async function expect(re){
    if(!contains(re))await page.waitForEvent('console',m=>re.test(line(m)))
    assert.ok(contains(re),String(re))
  }
  try{
    await page.goto(pathToFileURL(resolve(dest,'payload/index.html')).href)
    await expect(/^INPUT_READY$/)
    await expect(/^PLATFORM Web es_MX es es_MX true web true$/)
    await expect(/^PREFER true true$/)
    await expect(/^CURSOR 3 1 true$/)
    await expect(/^VISIBLE 2 0$/)
    assert.equal(await page.locator('canvas').evaluate(el=>el.style.cursor),'pointer')
    await expect(/^SIZE 1280 720 1280 1668 960 2(?:\.0)? 192 1280 720$/)
    await page.keyboard.press('a')
    await expect(/^KEY 65 0 true 1 true$/)
    await page.keyboard.down('ShiftRight')
    await expect(/^KEY 4194325 2 true 2 false$/)
    await page.mouse.move(60,40)
    await page.mouse.move(80,40)
    await expect(/^MOVE 10(?:\.0)? 40(?:\.0)? true$/)
    await page.keyboard.up('ShiftRight')
    await page.mouse.dblclick(80,40)
    await expect(/^RAW 160(?:\.0)? 160(?:\.0)? true true$/)
    await expect(/^BUTTON 1 true false 100 1 1 1 false$/)
    await expect(/^BUTTON 1 true true 100 1 1 1 false$/)
    await expect(/^BUTTON 1 false false 100 0 0 0 false$/)
    const wheel=page.evaluate(()=>new Promise(done=>window.addEventListener('wheel',e=>done([e.deltaMode,e.deltaY]),
      {capture:true,passive:true,once:true})))
    await page.mouse.wheel(0,-100)
    const [mode,delta]=await wheel
    const amount=Math.round(Math.abs(delta)*[3,30,100][mode])
    await expect(new RegExp('^BUTTON 4 true false '+amount+' 8 8 8 false$'))
    await expect(new RegExp('^BUTTON 4 false false '+amount+' '))
    const dev=await context.newCDPSession(page)
    const touch=(type,x)=>dev.send('Input.dispatchTouchEvent',{type,
      touchPoints:x===undefined?[]:[{id:9,x,y:60,force:.75}]})
    await touch('touchStart',80)
    await touch('touchMove',120)
    await touch('touchEnd')
    await expect(/^DRAG 20(?:\.0)? 80(?:\.0)? 75$/)
    await page.setViewportSize({width:760,height:360})
    await expect(/^SIZE 1520 720 1520 \d+ \d+ 2(?:\.0)? 192 1520 720$/)
    assert.equal(logs.filter(line=>line.startsWith('SIZE 1520 ')).length,1)
    await dev.send('Emulation.setFocusEmulationEnabled',{enabled:false})
    await page.bringToFront()
    await page.keyboard.down('a')
    const other=await context.newPage()
    await other.bringToFront()
    await other.evaluate(()=>new Promise(requestAnimationFrame))
    // Headless Chromium can leave both page targets focused. In that case
    // drive only the focus boundary synthetically and report it explicitly.
    const synthetic=!contains(/^FOCUS false false /)
    if(synthetic)await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
    await expect(/^FOCUS false false (true|false) false$/)
    await expect(/^WINDOW_NOTE 1005$/)
    await expect(/^APP_NOTE 2017$/)
    await page.bringToFront()
    if(synthetic)await page.evaluate(()=>window.dispatchEvent(new Event('focus')))
    await expect(/^FOCUS true true true false$/)
    await expect(/^WINDOW_NOTE 1004$/)
    await expect(/^APP_NOTE 2016$/)
    await page.keyboard.up('a')
    await other.close()
    assert.deepEqual(errors,[])
    console.log('PASS Chrome',browser.version(),basename(dest),'key labels, mouse, wheel, touch pressure, locale, DPR, resize,',
      synthetic?'synthetic focus events':'tab focus')
  }catch(e){
    console.error({logs,errors,notice:await page.locator('pre').allTextContents()})
    throw e
  }finally{await context.close()}
}
async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{for(const dest of process.argv.slice(2))await exercise(browser,dest)}finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
