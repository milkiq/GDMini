// Execute both shipping bundles in Chrome on real Canvas2D surfaces.
// Only the tt lifecycle and pointer events are emulated. No game imports.
const fs=require('node:fs')
const assert=require('node:assert/strict')
const path=require('node:path')
const {pathToFileURL}=require('node:url')
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [work,native,destination]=process.argv.slice(2).map(p=>path.resolve(p))
const origin='https://gdmini.test'
function install(mini){
  const requests=[],handlers={}
  let count=0,first=true
  window.requestAnimationFrame=fn=>requests.push(fn)
  window.advance=n=>{
    for(let i=0;i<n;i++){
      if(requests.length!==1)throw Error('Unexpected presentation queue')
      requests.shift()(count++*1000/60)
    }
  }
  window.readyToStep=()=>requests.length===1
  if(!mini)return
  window.tt={
    getSystemInfoSync:()=>({windowWidth:innerWidth,windowHeight:innerHeight,pixelRatio:devicePixelRatio}),
    createImage:()=>new Image(),
    createCanvas(){
      if(!first)return document.createElement('canvas')
      first=false
      return document.querySelector('canvas')
    }
  }
  for(const event of ['TouchStart','TouchEnd','TouchCancel','TouchMove','Hide','Show','WindowResize'])
    window.tt['on'+event]=listener=>{handlers[event]=listener}
  window.miniEvent=(type,points=[])=>{
    if(!handlers[type])throw Error('Missing tt listener '+type)
    handlers[type]({changedTouches:points.map(([identifier,clientX,clientY])=>({identifier,clientX,clientY}))})
  }
}

async function run(browser,host,tag){
  const mini=host==='douyin'
  const meta=JSON.parse(fs.readFileSync(path.join(native,tag+'.json'),'utf8'))
  const [width,height]=meta.size,folder=path.join(destination,host)
  const fileMode=!mini&&tag==='640x400'
  const dir=path.join(work,'zones-'+host,'payload')
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,serviceWorkers:'block'})
  try{
    const errors=[]
    page.setDefaultTimeout(9000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.addInitScript(install,mini)
    await page.route('**/*',route=>{
      const u=new URL(route.request().url())
      if(fileMode){
        if(u.protocol==='file:'&&['index.html','game.js'].some(p=>u.href===pathToFileURL(path.join(dir,p)).href))
          return route.continue()
        errors.push(u.href);return route.abort()
      }
      if(u.origin!==origin||!/^\/(index\.html|game\.js|assets\/[a-f0-9]{64}\.png)$/.test(u.pathname)){
        errors.push(u.pathname)
        return route.abort()
      }
      if(mini&&u.pathname==='/index.html')return route.fulfill({contentType:'text/html',
        body:'<!doctype html><meta charset="utf-8"><canvas></canvas><script src="game.js"></script>'})
      return route.fulfill({path:path.join(dir,u.pathname.slice(1))})
    })
    await page.goto(fileMode?pathToFileURL(path.join(dir,'index.html')).href:origin+'/index.html')
    await page.waitForFunction(()=>window.readyToStep(),null,{polling:15})
    fs.mkdirSync(folder,{recursive:true})
    const take=async(label,n)=>{
      const data=await page.evaluate(n=>{
        window.advance(n)
        return document.querySelector('canvas').toDataURL().split(',')[1]
      },n)
      fs.writeFileSync(path.join(folder,label+'.png'),Buffer.from(data,'base64'))
    }
    // One timestamp establishes the host epoch and advances simulation by zero.
    await take(tag,meta.steps+1)
    if(tag==='640x400'){
      const event=(type,...points)=>page.evaluate(([type,points])=>window.miniEvent(type,points),[type,points])
      if(mini)await event('TouchStart',[1,150,100])
      else {await page.mouse.move(150,100);await page.mouse.down()}
      await take('north',12)
      if(mini)await event('TouchMove',[1,150,300])
      else await page.mouse.move(150,300)
      await take('south',6)
      if(mini)await event('TouchCancel')
      else await page.mouse.up()
      await take('released',6)
      if(mini){
        await event('TouchStart',[0,100,300],[1,550,100])
        await take('multi',12)
        await event('TouchEnd',[0,100,300])
        await take('single',6)
        await event('Hide')
        await event('Show')
        await take('resume',6)
      }
    }
    assert.deepEqual(errors,[])
  }finally{await page.close()}
}

async function main(){
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync','--no-first-run',
          '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--force-color-profile=srgb']})
  try{
    for(const file of fs.readdirSync(native).filter(s=>s.endsWith('.json')).sort())
      for(const host of ['browser','douyin'])await run(browser,host,file.slice(0,-5))
  }finally{await browser.close()}
}
main().catch(e=>{console.error(e);process.exitCode=1})
