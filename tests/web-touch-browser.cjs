// Chromium's touch input domain supplies independent contacts. Observe only
// script logs and rendered pixels, without reaching into the game runtime.
const assert=require('node:assert/strict')
const {resolve,basename}=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function exercise(browser,dest){
  const page=await browser.newPage({viewport:{width:640,height:360},deviceScaleFactor:2,hasTouch:true})
  await page.route(/^https?:/,route=>route.abort())
  const logs=[],errors=[]
  page.on('console',m=>{if(m.type()==='log')logs.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(10000)
  const dev=await page.context().newCDPSession(page)
  const touch=(type,touchPoints)=>dev.send('Input.dispatchTouchEvent',{type,touchPoints})
  const contact=(id,x,y)=>({id,x:x*2,y:y*2,force:.75})
  async function next(word,count=1){
    if(logs.filter(s=>s===word).length<count)await page.waitForEvent('console',m=>m.text()===word)
    assert.equal(logs.filter(s=>s===word).length,count,logs.join(', '))
  }
  async function sample(expected){
    const value=await page.evaluate(rgb=>new Promise(resolve=>{
      const canvas=document.querySelector('canvas'),gl=canvas.getContext('webgl2')
      let frames=0
      function poll(){
        const p=new Uint8Array(4)
        gl.readPixels(96,canvas.height-1-96,1,1,gl.RGBA,gl.UNSIGNED_BYTE,p)
        if(rgb.every((c,i)=>p[i]===c)||++frames>=40)resolve(Array.from(p.slice(0,3)))
        else requestAnimationFrame(poll)
      }
      requestAnimationFrame(poll)
    }),expected)
    assert.deepEqual(value,expected)
  }
  try{
    await page.goto(pathToFileURL(resolve(dest,'payload/index.html')).href)
    await next('TOUCH_READY')
    await sample([32,80,220])
    // A mouse click alone is not a touchscreen press in this project.
    await page.mouse.click(48,48)
    const jump=contact(1,24,24),outside=contact(2,105,26),roll=contact(2,86,26)
    await touch('touchStart',[jump])
    await next('J_DOWN')
    await sample([230,50,20])
    await touch('touchStart',[jump,outside])
    await touch('touchMove',[jump,roll])
    await next('R_DOWN')
    await touch('touchMove',[jump,outside])
    await next('R_UP')
    await touch('touchMove',[jump,roll])
    await next('R_DOWN',2)
    await touch('touchCancel',[])
    await next('J_UP')
    await next('R_UP',2)
    await sample([32,80,220])
    await page.touchscreen.tap(48,48)
    await next('J_UP',2)
    assert.deepEqual(logs.slice(0,5),['TOUCH_READY','J_DOWN','R_DOWN','R_UP','R_DOWN'])
    assert.equal(logs.length,9)
    assert.deepEqual(errors,[])
    console.log('PASS Chrome',browser.version(),'two contacts, passby reentry, cancellation, rearm and WebGL2 pixels at DPR 2')
  }catch(e){
    console.error({logs,errors,notice:await page.locator('pre').allTextContents()})
    throw e
  }finally{await page.close()}
}

async function mini(browser,dest){
  const name=basename(dest),sdkName={wechat:'wx',douyin:'tt',taptap:'tap'}[name]
  assert.ok(sdkName)
  const page=await browser.newPage({viewport:{width:640,height:360},deviceScaleFactor:2,serviceWorkers:'block'})
  const logs=[],errors=[]
  page.on('console',m=>{if(m.type()==='log')logs.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  // Every request is fulfilled locally. Only a fixed canvas page, the
  // generated entry point and its hashed textures are allowed.
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),file=url.pathname.slice(1)
    if(url.origin!=='https://sdk.invalid')return route.abort()
    if(file==='index.html')return route.fulfill({contentType:'text/html',
      body:'<canvas></canvas><script src="game.js"></script>'})
    if(!/^(game\.js|assets\/[a-f0-9]+\.png)$/.test(file)){
      errors.push('unexpected asset '+file)
      return route.abort()
    }
    return route.fulfill({path:resolve(dest,'payload',file)})
  })
  await page.addInitScript(sdkName=>{
    const info=()=>({windowWidth:640,windowHeight:360,pixelRatio:2,platform:'devtools',language:'en'})
    let first=true
    const sdk=window[sdkName]={getWindowInfo:info,getSystemInfoSync:info,
      createImage:()=>new Image(),createCanvas(){
        if(!first)return document.createElement('canvas')
        first=false
        return document.querySelector('canvas')
      }}
    const callbacks=window.sdkCallbacks={}
    for(const kind of ['WindowResize','TouchStart','TouchMove','TouchEnd','TouchCancel','Hide','Show'])
      sdk['on'+kind]=fn=>{callbacks[kind]=fn}
  },sdkName)
  try{
    await page.goto('https://sdk.invalid/index.html')
    await page.waitForFunction(()=>!!window.sdkCallbacks.TouchMove,null,{timeout:12000})
    await page.evaluate(()=>{
      const sdk=window.sdkCallbacks
      const finger=(identifier,x)=>({identifier,x:x*2,y:48,force:.5})
      const jump=finger(3,24),outside=finger(5,110),roll=finger(5,86)
      sdk.TouchStart({changedTouches:[jump,outside]})
      sdk.TouchMove({changedTouches:[roll]})
      sdk.TouchEnd({changedTouches:[jump]})
      sdk.TouchCancel({changedTouches:[roll]})
      sdk.TouchStart({changedTouches:[jump]})
      sdk.Hide()
      sdk.TouchStart({changedTouches:[jump]})
      sdk.Show()
      sdk.TouchStart({changedTouches:[jump]})
      sdk.TouchEnd({changedTouches:[jump]})
    })
    assert.deepEqual(logs,['TOUCH_READY','J_DOWN','R_DOWN','J_UP','R_UP','J_DOWN','J_UP','J_DOWN','J_UP'])
    assert.deepEqual(errors,[])
    console.log('PASS',name,'actual WebGL2 bundle, SDK shim only, multi-touch, passby, cancel, hide and show')
  }catch(e){console.error({name,logs,errors});throw e}finally{await page.close()}
}

async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    for(const dest of process.argv.slice(2)){
      if(basename(dest)==='browser')await exercise(browser,dest)
      else await mini(browser,dest)
    }
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
