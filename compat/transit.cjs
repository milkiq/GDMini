// Review the exact distributed files. The two browser launches use file:
// URLs, while the mini-game contract is exercised without browser globals.
const assert=require('node:assert/strict')
const vm=require('node:vm')
const fs=require('node:fs')
const path=require('node:path')
const crypto=require('node:crypto')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const base=path.resolve(process.argv[2])
const filename=(caseId,target,file)=>path.join(base,caseId,target,'payload',file)
const archives={}

async function localFiles(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--no-first-run',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--force-color-profile=srgb']})
  try{
    const page=await browser.newPage({viewport:{width:640,height:288},deviceScaleFactor:1,serviceWorkers:'block'})
    const errors=[]
    page.setDefaultTimeout(6000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.route(/^https?:/,route=>{errors.push('network request');return route.abort()})
    const load=id=>page.goto(pathToFileURL(filename(id,'browser','index.html')).href)
    const colors={green:[26,230,122],orange:[235,89,41],blue:[51,115,214],red:[245,82,31]}
    const expect=(x,y,color)=>page.waitForFunction(([x,y,rgb])=>{
      const data=document.querySelector('canvas').getContext('2d').getImageData(x,y,1,1).data
      return rgb.every((v,i)=>Math.abs(v-data[i])<=2)
    },[x,y,colors[color]])
    await load('aim')
    await expect(368,176,'green')
    await page.mouse.click(368,176)
    await expect(112,32,'red')
    await expect(272,144,'green')
    await load('transit')
    await expect(432,192,'green');await expect(112,32,'orange')
    await page.mouse.move(432,192)
    await page.mouse.down()
    await page.mouse.move(112,32)
    await page.mouse.up()
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    await expect(112,32,'orange')
    await page.mouse.down()
    await expect(112,32,'blue')
    await expect(224,152,'green')
    await page.mouse.up()
    await page.mouse.click(224,152)
    await page.mouse.click(112,32)
    await expect(112,32,'orange');await expect(432,192,'green')
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
    return {passed:true,protocol:'file',version:browser.version(),networkRequests:0,changes:2}
  }finally{await browser.close()}
}

async function mini(){
  const hooks={},positions=[]
  let tick,now=0
  const ctx=new Proxy({transform(...m){positions.push(m)}},{get(o,k){return o[k]??(()=>{})}})
  const tt={createCanvas:()=>({getContext:()=>ctx}),
    getSystemInfoSync:()=>({windowWidth:640,windowHeight:288,pixelRatio:1.25})}
  for(const key of ['TouchStart','TouchEnd','TouchCancel','Hide','Show'])tt['on'+key]=f=>hooks[key]=f
  const source=fs.readFileSync(filename('transit','douyin','game.js'),'utf8')
  vm.runInNewContext(source,{tt,requestAnimationFrame:f=>tick=f},{timeout:3000})
  await new Promise(resolve=>setImmediate(resolve))
  function show(north){
    positions.length=0
    tick(now);now+=1000/60
    const main=north?[2,0,0,2,160,80]:[1,0,0,1,56,60]
    assert.deepEqual(positions,[main,[1,0,0,1,8,8]])
  }
  const event=(name,x,y)=>hooks[name]({changedTouches:[{identifier:7,clientX:x,clientY:y}]})
  show(true)
  event('TouchStart',432,192);event('TouchEnd',112,32)
  show(true)
  for(let i=0;i<12;i++){
    event('TouchStart',112,32)
    show(i%2===1)
    event('TouchEnd',112,32)
    show(i%2===1)
  }
  return {passed:true,stub:true,changes:12}
}

async function moduleCheck(){
  const mod=await import(pathToFileURL(filename('transit','module','game.mjs')).href)
  const game=mod.createGame(),other=mod.createGame()
  const ledger=game.tree.singleton('Ledger')
  const seen=new Set()
  for(let i=0;i<50;i++){
    const prev=game.viewport.camera
    assert(prev.is_current()&&!seen.has(prev))
    seen.add(prev)
    ledger.swap()
    game.frame(1/60)
    assert(!prev.is_current()&&!prev.is_inside_tree())
    assert.equal(game.tree.current_scene.name,i%2?'North':'South')
    assert.equal(game.viewport.camera,game.tree.current_scene.get_node('Lens'))
    assert.equal(game.tree.singleton('Ledger'),ledger)
    assert.equal(ledger.switches,i+1)
    assert.equal(game.tree.root.get_child_count(),2)
  }
  assert.equal(other.tree.singleton('Ledger').switches,0)
  assert.equal(other.tree.current_scene.name,'North')
  return {passed:true,changes:ledger.switches,independent:true}
}
async function main(){
  for(const [name,target] of [['aim','browser'],['transit','browser'],['transit','douyin'],['transit','module']]){
    const buf=fs.readFileSync(path.join(base,name,target,'export.zip'))
    archives[name+'-'+target]=crypto.createHash('sha256').update(buf).digest('hex')
  }
  const report={archives,module:await moduleCheck(),douyin:await mini(),browser:await localFiles()}
  fs.writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n')
  console.log('PASS',report)
}
main().catch(e=>{console.error(e);process.exitCode=1})
