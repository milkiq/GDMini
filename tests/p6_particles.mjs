// Replay the same manual emission requests through both real browser sinks.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'

const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const payload=resolve(process.argv[2],'payload'),dest=resolve(process.argv[2])
const bundle=buildSync({
  stdin:{resolveDir:home,contents:`
    import {canvasTarget} from './hosts/canvas.mjs'
    import * as game from 'game'
    window.captureParticles={game,canvasTarget}
  `},
  alias:{'@gdmini/engine2d':resolve(home,'dist/index.js'),game:resolve(payload,'game.mjs')},
  platform:'browser',format:'iife',target:'es2020',bundle:true,write:false
}).outputFiles[0].text

async function capture(){
  const {game,canvasTarget}=window.captureParticles
  const result={}
  for(const backend of ['canvas2d','webgl2']){
    window.GDMINI_WEBGL2=backend==='webgl2'
    const screen=document.createElement('canvas')
    screen.width=game.config.width;screen.height=game.config.height
    const host=canvasTarget(screen,()=>new Image(),game.config,()=>document.createElement('canvas'))
    await Promise.all(game.assets.map(key=>host.loadImage(key)))
    const root=game.instantiateScene(),sim=game.createGame(root),scene=game.entryNode(root)
    const emitters=[0,1,2,3].map(i=>scene.get_node('Dust'+i))
    for(const emitter of emitters)emitter.restart(true)
    for(const [name,dt] of [['born',.0625],['grow',.25],['turn',.25],['wrap',.3125],['expire',.25]]){
      for(const emitter of emitters)emitter.request_particles_process(dt)
      const commands=sim.frame(1/64)
      const image=commands.filter(c=>c.kind==='image')
      if(backend==='webgl2')result['data-'+name]=image.map(c=>[c.transform,c.texture.source])
      if(image.length!==(name==='expire'?0:16))throw Error(name+' particle count '+image.length)
      if(image.some(c=>c.texture.width!==8||c.texture.height!==6||!c.texture.source))throw Error('missing particle UV')
      host.present(commands)
      result[backend+'-'+name]=screen.toDataURL()
    }
    host.dispose()
  }
  return result
}
const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--use-angle=swiftshader','--disable-background-networking']})
try{
  const page=await browser.newPage(),errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',route=>{
    const url=new URL(route.request().url())
    if(url.origin!=='https://particles.test')return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Particle events</title>'})
    if(!/^\/assets\/[a-f0-9]{64}\.png$/.test(url.pathname))return route.abort()
    return route.fulfill({contentType:'image/png',path:resolve(payload,url.pathname.slice(1))})
  })
  await page.goto('https://particles.test/')
  await page.addScriptTag({content:bundle})
  for(const [name,url] of Object.entries(await page.evaluate(capture))){
    if(name.startsWith('data-')){
      writeFileSync(resolve(dest,name+'.json'),JSON.stringify(url))
      continue
    }
    writeFileSync(resolve(dest,name+'.png'),Buffer.from(url.split(',')[1],'base64'))
  }
  if(errors.length)throw Error(errors.join('\n'))
}finally{await browser.close()}
