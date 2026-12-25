// Draw the exported project through the same host surface used by the two
// browser renderers. Capture after behavior changes, without frame matching.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {mkdirSync,writeFileSync} from 'node:fs'

const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [payload,dest]=process.argv.slice(2).map(p=>resolve(p))
const bundle=buildSync({
  stdin:{resolveDir:home,contents:`
    import {canvasTarget} from './hosts/canvas.mjs'
    import {filterCache} from './hosts/tint.mjs'
    import * as game from 'game'
    window.p5={game,canvasTarget,filterCache}
  `},
  alias:{'@gdmini/engine2d':resolve(home,'dist/index.js'),game:resolve(payload,'game.mjs')},
  platform:'browser',format:'iife',target:'es2020',bundle:true,write:false
}).outputFiles[0].text

function cacheChecks(){
  const check=(ok,why)=>{if(!ok)throw Error(why)}
  const surface=()=>document.createElement('canvas')
  const input=surface(),empty=surface()
  input.width=empty.width=1032
  input.height=empty.height=516
  const src=input.getContext('2d')
  src.fillStyle='#f00';src.fillRect(1,1,510,510)
  src.fillStyle='#0f0';src.fillRect(517,1,510,510)
  let surfaces=0
  const crop=window.p5.filterCache(()=>{surfaces++;return surface()})
  const pixel=(region,x,y)=>Array.from(region.image.getContext('2d').getImageData(x,y,1,1).data).join()
  const a=crop(input,[1,1,510,510])
  check(crop(input,[1,1,510,510])===a,'missed exact match')
  for(const x of [0,255,511])for(const y of [0,255,511])
    check(pixel(a,x,y)==='255,0,0,255','missing corner or edge padding')
  const b=crop(input,[517,1,510,510])
  check(pixel(b,0,511)==='0,255,0,255','second page')
  check(crop(input,[1,1,510,510])===a,'prior page no longer usable')
  const c=crop(empty,[1,1,510,510])
  check(pixel(c,0,0)==='0,0,0,0','stale alpha after page reuse')
  check(surfaces===2,'region pages exceeded bound')
  let large=crop(input,[1,1,511,510])
  check(pixel(large,0,0)==='255,0,0,255','large standalone crop')
  large=crop(empty,[1,1,511,510])
  check(pixel(large,0,0)==='0,0,0,0'&&surfaces===3,'standalone crop reuse')
  return {surfaces,cornersAndEdges:9}
}

async function run(gl){
  window.GDMINI_WEBGL2=gl
  window.GDMINI_TINT=true
  const {game,canvasTarget}=window.p5
  const {config,assets,instantiateScene,createGame,entryNode}=game
  const screen=document.createElement('canvas')
  screen.width=config.width;screen.height=config.height
  let surfaces=0,images=0
  const target=canvasTarget(screen,()=>{images++;return new Image()},config,()=>{
    surfaces++
    return document.createElement('canvas')
  })
  await Promise.all(assets.map(key=>target.loadImage(key)))
  const root=instantiateScene(),sim=createGame(root),board=entryNode(root),Point=board.position.constructor
  const shots={},metrics={images,frames:{}}
  function capture(label,x,y,linear,shift){
    for(const child of board.get_children()){
      child.scale=new Point(x,y)
      child.texture_filter=linear?2:1
    }
    board.position=new Point(shift,shift)
    const list=sim.frame(1/60)
    target.present(list)
    const first=surfaces
    target.present(list)
    if(surfaces!==first)throw Error('Surface allocation repeated within an unchanged frame')
    shots[label]=screen.toDataURL()
    metrics.frames[label]={surfaces,commands:list.length,clipped:list.filter(c=>c.texture.filterClip).length}
    if(gl){
      const context=screen.getContext('webgl2')
      if(context.getError()!==context.NO_ERROR)throw Error('WebGL error')
    }
  }
  capture('linear',4.25,3.75,true,0)
  capture('reduced',3.25,2.5,true,0)
  capture('subpixel',4.25,3.75,true,.25)
  capture('nearest',4,4,false,0)
  target.dispose()
  return {shots,metrics}
}

const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-angle=swiftshader','--disable-background-networking']})
try{
  const page=await browser.newPage(),errors=[]
  page.on('console',m=>{if(m.type()==='error'||m.text().includes('INVALID_'))errors.push(m.text())})
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='https://filter.test')return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>UV</title>'})
    if(!/^\/assets\/[a-f0-9]{64}\.png$/.test(url.pathname))return route.abort()
    return route.fulfill({contentType:'image/png',path:resolve(payload,url.pathname.slice(1))})
  })
  await page.goto('https://filter.test/')
  await page.addScriptTag({content:bundle})
  const stats={chrome:browser.version(),cache:await page.evaluate(cacheChecks)}
  for(const name of ['canvas2d','webgl2']){
    const result=await page.evaluate(run,name==='webgl2')
    stats[name]=result.metrics
    mkdirSync(resolve(dest,name),{recursive:true})
    for(const [event,png] of Object.entries(result.shots))
      writeFileSync(resolve(dest,name,event+'.png'),Buffer.from(png.split(',')[1],'base64'))
  }
  if(errors.length)throw Error(errors.join('\n'))
  writeFileSync(resolve(dest,'host.json'),JSON.stringify(stats,null,2)+'\n')
}finally{await browser.close()}
