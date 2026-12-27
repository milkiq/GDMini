// python -B -X utf8 tests/web_control.py --chrome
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
    for(let i=0;i<30&&!events.length;i++)await click(32,32)
    assert.equal(await page.locator('pre').textContent(),'')
    assert.deepEqual(events,['A'])
    await press('ArrowRight')
    await press('Enter')
    await press('ArrowDown')
    await press('Enter')
    assert.deepEqual(events,['A','B','D'])
    // D disables pointer input on the whole grid. A explicitly opts back in.
    await click(132,32)
    await click(32,104)
    await click(32,32)
    assert.deepEqual(events,['A','B','D','A'])
    await press('ArrowDown')
    await press('Enter')
    assert.deepEqual(events,['A','B','D','A','C'])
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
    console.log('PASS Chrome',browser.version(),'Canvas2D and WebGL2 automatic focus navigation and inherited input filters')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
