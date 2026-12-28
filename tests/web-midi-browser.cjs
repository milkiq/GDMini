const assert=require('node:assert/strict')
const {resolve}=require('node:path')
const {launch}=require('../compat/p5_browser.cjs')

function prepare(){
  // No system permission request. The game closes both listeners only when
  // its _input received this controller's channel, value, index and name.
  window.connections=0
  window.requests=0
  const inputs=['Keys','Controller'].map(name=>{
    const input=new EventTarget()
    input.name=name
    const add=input.addEventListener.bind(input),remove=input.removeEventListener.bind(input)
    input.addEventListener=(key,cb)=>{window.connections++;add(key,cb)}
    input.removeEventListener=(key,cb)=>{window.connections--;remove(key,cb)}
    return input
  })
  Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>{
    window.requests++
    return {inputs}
  }})
  window.sendController=()=>inputs[1].dispatchEvent(new MessageEvent('midimessage',{data:new Uint8Array([0xb5,71,49])}))
}
async function check(browser,renderer){
  const page=await browser.newPage({viewport:{width:320,height:180},serviceWorkers:'block'})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.stack))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  try{
    await page.route('**/*',route=>{
      const url=new URL(route.request().url())
      if(url.origin!=='https://midi.invalid')return route.abort()
      if(url.pathname==='/favicon.ico')return route.fulfill({status:204,body:''})
      if(!['/index.html','/game.js'].includes(url.pathname))return route.abort()
      return route.fulfill({path:resolve(process.argv[2],renderer+'-browser','payload',url.pathname.slice(1))})
    })
    await page.addInitScript(prepare)
    await page.goto('https://midi.invalid/index.html')
    await page.waitForFunction(()=>window.connections===2||document.querySelector('pre:not([hidden])')?.innerText,
      null,{polling:25,timeout:12000})
    assert.deepEqual(errors,[])
    assert.equal(await page.evaluate(()=>window.requests),1)
    await page.evaluate(()=>window.sendController())
    await page.waitForFunction(()=>window.connections===0,null,{polling:25,timeout:3000})
    assert.deepEqual(errors,[])
    console.log('PASS',renderer,'Web MIDI test double, _ready, _input, device names and close')
  }catch(error){throw Error(renderer+' '+error+' '+errors.join(' '))}
  finally{await page.close()}
}
async function run(){
  const browser=await launch()
  try{for(const name of ['webgl2','webgl3d'])await check(browser,name)}
  finally{await browser.close()}
}
run().catch(e=>{console.error(e);process.exitCode=1})
