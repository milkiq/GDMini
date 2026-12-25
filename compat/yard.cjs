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
    const page=await browser.newPage({viewport:{width:512,height:288},deviceScaleFactor:1,serviceWorkers:'block'})
    const errors=[]
    page.setDefaultTimeout(7000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.route(/^https?:/,route=>{errors.push('network request');return route.abort()})
    await page.addInitScript(()=>{
      const pending=[]
      let frame=0
      window.requestAnimationFrame=fn=>pending.push(fn)
      window.ready=()=>pending.length===1
      window.advance=n=>{
        for(let i=0;i<n;i++){
          if(pending.length!==1)throw Error('Unexpected frame queue')
          pending.shift()(frame++*1000/60)
        }
      }
    })
    async function load(id){
      await page.goto(pathToFileURL(filename(id,'browser','index.html')).href)
      await page.waitForFunction(()=>window.ready(),null,{polling:20})
      await step(1)
    }
    const step=n=>page.evaluate(n=>window.advance(n),n)
    const lights=async state=>{
      const actual=await page.evaluate(()=>{
        const ctx=document.querySelector('canvas').getContext('2d')
        return [[80,65],[236,65],[376,65],[10,270]].map(([x,y],i)=>{
          const rgb=Array.from(ctx.getImageData(x,y,1,1).data).join(',')
          if(rgb==='85,237,191,255')return 1
          if(rgb===(i===3?'17,27,51,255':'12,23,48,255'))return 0
          throw Error('Unexpected RGBA '+rgb)
        }).join('')
      })
      assert.equal(actual,state)
    }
    const tap=async (x,ticks)=>{await page.mouse.click(x*2,214);await step(ticks)}
    await load('yard')
    await lights('0100')
    await tap(54,2)
    await tap(128,21) // a second tap in flight must be ignored
    await lights('1000')
    await tap(202,22)
    await lights('1111')
    await tap(128,1)
    await lights('0100')
    await tap(202,22)
    await lights('0010')
    await tap(54,22)
    await lights('1111')
    await tap(128,1)
    await lights('0100')
    await tap(128,22)
    await lights('1010')
    await tap(128,22)
    await lights('0100')
    await page.setViewportSize({width:640,height:400})
    // Sample cyan pixels from the final file, independently of any game state API.
    const paddle=async y=>assert.equal(await page.evaluate(()=>{
      const ctx=document.querySelector('canvas').getContext('2d')
      const strip=ctx.getImageData(68,0,1,400).data
      const ys=[]
      for(let i=0;i<400;i++){
        if(strip[4*i]===0&&strip[4*i+1]===255&&strip[4*i+2]===255)ys.push(i)
      }
      return (ys[0]+ys.at(-1)+1)/2
    }),y)
    await load('zones')
    await page.mouse.move(150,100);await page.mouse.down()
    await step(12);await paddle(173)
    await page.mouse.move(150,300);await step(6);await paddle(183)
    await page.mouse.up();await step(6);await paddle(183)
    await load('original')
    await page.keyboard.down('w');await step(12);await paddle(173)
    await page.keyboard.up('w');await step(4);await paddle(173)
    assert.equal(await page.locator('pre').innerText(),'')
    assert.deepEqual(errors,[])
    return {passed:true,protocol:'file',version:browser.version(),networkRequests:0,
            solved:2,restarts:2,ignoredInFlight:true,keyboard:true,drag:true}
  }finally{await browser.close()}
}

async function mini(){
  const hooks={}
  let tick,now=0,win=false
  const ctx=new Proxy({fillRect(x,y,w,h){
    if(this.fillStyle==='rgba(85,237,191,1)'&&w===256&&h===17)win=true
  }},{get(o,k){return o[k]??(()=>{})}})
  const tt={createCanvas:()=>({getContext:()=>ctx}),
    getSystemInfoSync:()=>({windowWidth:512,windowHeight:288,pixelRatio:1.5})}
  for(const key of ['TouchStart','TouchEnd','TouchCancel','Hide','Show','WindowResize'])tt['on'+key]=f=>hooks[key]=f
  const source=fs.readFileSync(filename('yard','douyin','game.js'),'utf8')
  vm.runInNewContext(source,{tt,requestAnimationFrame:f=>tick=f},{timeout:3000})
  await new Promise(resolve=>setImmediate(resolve))
  function step(n){
    while(n--){win=false;tick(now++*1000/60)}
  }
  function tap(x){
    for(const key of ['TouchStart','TouchEnd'])hooks[key]({changedTouches:[{identifier:7,clientX:2*x,clientY:214}]})
    step(22)
  }
  step(1)
  for(let i=0;i<5;i++){
    tap(54);assert(!win)
    tap(202);assert(win)
    tap(128);assert(!win)
  }
  return {passed:true,stub:true,dom:false,restarts:5}
}

async function moduleCheck(){
  const mod=await import(pathToFileURL(filename('yard','module','game.mjs')).href)
  const other=mod.createGame()
  for(let i=0;i<12;i++){
    const game=mod.createGame()
    const root=game.tree.root,events=[]
    root.toggled.connect((lane,n)=>events.push([lane,n]))
    root.solved.connect(()=>events.push('won'))
    const order=i%2?[0,2]:[2,0]
    for(const lane of order){
      root.send(lane,lane===2?202:54)
      for(let t=0;t<22;t++)game.frame(1/60)
    }
    assert.deepEqual(events,[[order[0],1],[order[1],2],'won'])
    assert(root.won&&!root.locked)
  }
  assert(!other.tree.root.won&&other.tree.root.steps===0)
  return {passed:true,games:12,independent:true}
}

async function main(){
  for(const [name,target] of [['original','browser'],['zones','browser'],['yard','browser'],['yard','douyin'],['yard','module']]){
    const buf=fs.readFileSync(path.join(base,name,target,'export.zip'))
    archives[name+'-'+target]=crypto.createHash('sha256').update(buf).digest('hex')
  }
  const report={archives,module:await moduleCheck(),douyin:await mini(),browser:await localFiles()}
  fs.writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n')
  console.log('PASS',report)
}
main().catch(e=>{console.error(e);process.exitCode=1})
