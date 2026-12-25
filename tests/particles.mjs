// Exercise compiled GDScript actions and render both outputs from the same
// commands. Compare at explicit requests or completion, never wall-clock time.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs'

const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [payload,dest]=process.argv.slice(2).map(p=>resolve(p))
const bundle=buildSync({
  stdin:{resolveDir:home,contents:`
    import {canvasTarget} from './hosts/canvas.mjs'
    import * as game from 'game'
    window.p5={game,canvasTarget}
  `},
  alias:{'@gdmini/engine2d':resolve(home,'dist/index.js'),game:resolve(payload,'game.mjs')},
  platform:'browser',format:'iife',target:'es2020',bundle:true,write:false
}).outputFiles[0].text

async function run(phases){
  const {game,canvasTarget}=window.p5
  const {config,assets,instantiateScene,createGame,entryNode}=game
  const screens=[]
  for(const backend of ['canvas2d','webgl2']){
    window.GDMINI_WEBGL2=backend==='webgl2'
    const screen=document.createElement('canvas')
    screen.width=config.width;screen.height=config.height
    const target=canvasTarget(screen,()=>new Image(),config,()=>document.createElement('canvas'))
    await Promise.all(assets.map(key=>target.loadImage(key)))
    screens.push({backend,screen,target})
  }
  const root=instantiateScene(),sim=createGame(root),group=entryNode(root),Point=group.position.constructor
  const burst=group.get_node('Burst'),trail=group.get_node('Trail')
  const events={},shots={},counts={},done=[0,0],centreMargins={}
  burst.finished.connect(()=>done[0]++)
  trail.finished.connect(()=>done[1]++)
  function observe(label){
    const commands=sim.frame(1/64)
    events[label]=[burst.emitting_now(),trail.emitting,burst.seed,trail.seed,[...done]]
    counts[label]=commands.length
    if(label==='warmup'||label==='stagger'){
      const origins=commands.flatMap(cmd=>cmd.transform.slice(4))
      centreMargins[label]=Math.min(...origins.map(x=>Math.abs(x-Math.floor(x)-.5)))
      if(!origins.length||centreMargins[label]<.01)throw Error('Stochastic sample hits a UV tie')
    }
    shots[label]={}
    for(const {backend,screen,target} of screens){
      target.present(commands)
      shots[label][backend]=screen.toDataURL()
      if(backend==='webgl2'){
        const gl=screen.getContext('webgl2')
        if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL2 particles error')
      }
    }
  }
  const advance=seconds=>{burst.progress(seconds);trail.request_particles_process(seconds)}
  observe('idle')
  burst.fire()
  trail.emitting=true
  advance(.125)
  observe('start')
  advance(.125)
  observe('flight')
  group.position=new Point(8,-8)
  observe('move')
  advance(.25)
  observe('lifetime')
  advance(.03125)
  observe('cycle')
  trail.request_particles_process(0,.5)
  observe('drain')
  group.position=new Point()
  burst.fire()
  trail.restart(true)
  advance(.125)
  observe('repeat')
  burst.choose_seed(912345)
  burst.progress(.125)
  observe('new_seed')
  burst.emitting=false
  trail.emitting=false
  burst.drain(.75)
  trail.request_particles_process(0,.75)
  observe('stopped')
  burst.one_shot=false
  burst.fire()
  burst.progress(.625)
  observe('loop')
  burst.one_shot=true
  burst.speed_scale=1
  const goal=done[0]+1
  burst.fire()
  for(let i=0;i<150&&done[0]<goal;i++)sim.frame(1/64)
  if(done[0]!==goal)throw Error('One-shot never completed')
  observe('natural')
  burst.speed_scale=0
  burst.amount=1
  burst.position=new Point(14.5,15.5)
  const original=burst.texture
  burst.texture=group.get_node('Marker').texture
  burst.initial_velocity_max=0
  burst.gravity=new Point()
  burst.fire()
  burst.progress(.0625)
  observe('half')
  burst.texture=original
  burst.position=new Point(64.125,75.125)
  burst.amount=11
  burst.initial_velocity_min=42
  burst.initial_velocity_max=105
  burst.explosiveness=.25
  burst.randomness=.25
  burst.lifetime_randomness=.375
  burst.draw_order=1
  burst.fract_delta=false
  burst.preprocess=.125
  burst.fire()
  burst.progress(.125)
  observe('warmup')
  burst.progress(.1875)
  observe('stagger')
  for(const {target} of screens)target.dispose()
  // A separate diagnostic samples the same 6x4 texture at screen-space
  // boundaries. These controls do not relax any event image comparisons.
  const phase={}
  const chart=document.createElement('canvas')
  chart.width=6;chart.height=4
  const pixels=chart.getContext('2d')
  for(let x=0;x<6;x++)for(let y=0;y<4;y++){
    pixels.fillStyle='rgb('+[(x+1)*32,(y+1)*48,128]+')'
    pixels.fillRect(x,y,1,1)
  }
  const texture={asset:'chart',width:6,height:4}
  const list=[]
  phases.forEach((p,row)=>{
    for(let col=0;col<10;col++){
      const pos=new Point(8+col*15+p,5+row*11+p)
      list.push({kind:'image',texture,sampling:'nearest',offset:new Point(-3,-2),
                 transform:[1,0,0,1,pos.x,pos.y]})
    }
  })
  for(const backend of ['canvas2d','webgl2']){
    window.GDMINI_WEBGL2=backend==='webgl2'
    const surface=()=>document.createElement('canvas')
    const screen=surface(),read=surface()
    read.width=screen.width=config.width;read.height=screen.height=config.height
    const target=canvasTarget(screen,()=>new Image(),config,surface,{chart:chart.toDataURL()})
    await target.loadImage('chart')
    target.present(list)
    const ctx=read.getContext('2d')
    ctx.drawImage(screen,0,0)
    const bytes=ctx.getImageData(0,0,read.width,read.height).data
    const channel=(x,y,i)=>bytes[(y*read.width+x)*4+i]
    phase[backend]=phases.map((p,row)=>{
      const samples=[]
      for(let col=0;col<10;col++){
        const x=8+col*15,y=5+row*11
        let h='',v=''
        for(let u=-4;u<=4;u++)h+=Math.round(channel(x+u,y,0)/32)
        for(let u=-3;u<=3;u++)v+=Math.round(channel(x,y+u,1)/48)
        samples.push([h,v])
      }
      return [p,samples]
    })
    target.dispose()
  }
  return {shots,events,counts,phase,centreMargins}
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
    if(url.origin!=='https://particles.test')return route.abort()
    if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Particles</title>'})
    if(!/^\/assets\/[a-f0-9]{64}\.png$/.test(url.pathname))return route.abort()
    return route.fulfill({contentType:'image/png',path:resolve(payload,url.pathname.slice(1))})
  })
  await page.goto('https://particles.test/')
  await page.addScriptTag({content:bundle})
  const chart=JSON.parse(readFileSync(resolve(dest,'stock/phase.json'),'utf8'))
  const result=await page.evaluate(run,chart.particles.map(item=>item[0]))
  for(const [label,frames] of Object.entries(result.shots)){
    for(const [kind,image] of Object.entries(frames)){
      mkdirSync(resolve(dest,kind),{recursive:true})
      writeFileSync(resolve(dest,kind,label+'.png'),Buffer.from(image.split(',')[1],'base64'))
    }
  }
  if(errors.length)throw Error(errors.join('\n'))
  writeFileSync(resolve(dest,'exported.json'),JSON.stringify({
    chrome:browser.version(),events:result.events,counts:result.counts,phase:result.phase,
    centreMargins:result.centreMargins
  },null,2)+'\n')
}finally{await browser.close()}
