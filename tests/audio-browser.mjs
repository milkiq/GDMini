// The packaged browser game runs at a virtual same-origin URL. No server,
// network, microphone access, or system volume changes are necessary.
import {buildSync} from 'esbuild'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'
import {readdirSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'

const home=fileURLToPath(new URL('../',import.meta.url))
const require=createRequire(resolve(home,'compat/package.json'))
const {chromium}=require(process.env.PW_CORE||'playwright-core')
const [build,out]=process.argv.slice(2).map(p=>resolve(p))
const payload=resolve(build,'browser/payload')
const [asset]=readdirSync(resolve(payload,'assets'))
const files=new Map([['/',['text/html','index.html']],['/game.js',['text/javascript','game.js']],
  ['/assets/'+asset,['audio/wav','assets/'+asset]]])
const checks=buildSync({
  stdin:{resolveDir:home,contents:`
    import {webAudio} from './hosts/audio-web.mjs'
    import * as moduleGame from 'exported-game'
    window.audioTests={webAudio,moduleGame}
  `},
  alias:{'exported-game':resolve(build,'module/payload/game.mjs')},
  bundle:true,format:'iife',target:'es2020',platform:'browser',write:false
}).outputFiles[0].text

async function offline(){
  const {webAudio,moduleGame}=window.audioTests
  const [asset]=moduleGame.audioAssets
  const ctx=new OfflineAudioContext(2,24000,48000)
  const backend=webAudio(ctx,async k=>(await fetch(k)).arrayBuffer(),()=>{})
  await backend.load(asset)
  const root=moduleGame.instantiateScene(undefined,undefined,backend)
  const simulation=moduleGame.createGame(root)
  const game=moduleGame.entryNode(root),voice=game.get_node('Voice'),spot=game.get_node('Spot')
  let ended=0
  voice.stop()
  spot.finished.connect(()=>ended++)
  spot.play()
  simulation.frame(1/60)
  const rendered=await ctx.startRendering()
  simulation.frame(1/60)
  const channels=[rendered.getChannelData(0),rendered.getChannelData(1)]
  const rms=(channel,start,stop)=>{
    let sum=0
    for(let i=start;i<stop;i++)sum+=channel[i]*channel[i]
    return Math.sqrt(sum/(stop-start))
  }
  const [left,right]=channels.map(c=>rms(c,0,12000))
  const tail=channels.map(c=>rms(c,13000,24000))
  backend.dispose()
  return {left,right,ratio:right/left,tail,ended}
}

const browser=await chromium.launch({headless:true,
  executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args:['--mute-audio','--disable-background-networking']})
try{
  const page=await browser.newPage()
  const errors=[],requests=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
  await page.route('**/*',route=>{
    const url=new URL(route.request().url()),item=files.get(url.pathname)
    if(url.origin!=='https://audio.test'||!item)return route.abort()
    requests.push(url.pathname)
    return route.fulfill({contentType:item[0],path:resolve(payload,item[1])})
  })
  await page.addInitScript(()=>{
    const record=window.audioRecord={starts:0,ended:0,duration:0}
    const start=AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start=function(...args){
      record.starts++
      record.duration=this.buffer.duration
      this.addEventListener('ended',()=>record.ended++)
      return start.apply(this,args)
    }
  })
  await page.goto('https://audio.test/')
  await page.waitForFunction(()=>window.audioRecord.starts===1||!document.querySelector('pre').hidden,{}, {timeout:10000})
  assert.equal(await page.locator('pre').textContent(),'')
  await page.keyboard.press('Enter')
  await page.waitForFunction(()=>window.audioRecord.ended===1,{}, {timeout:10000})
  const packaged=await page.evaluate(()=>window.audioRecord)
  assert.ok(Math.abs(packaged.duration-.25)<1/12000)
  assert.equal(requests.filter(k=>k.endsWith('.wav')).length,1)
  await page.addScriptTag({content:checks})
  const render=await page.evaluate(offline)
  assert.ok(render.left>0&&render.right>0)
  assert.ok(Math.abs(render.ratio-1.125/.875)<1e-5)
  assert.deepEqual(render.tail,[0,0])
  assert.equal(render.ended,1)
  assert.deepEqual(errors,[])
  const report={chrome:browser.version(),packaged,render}
  writeFileSync(resolve(out,'browser.json'),JSON.stringify(report,null,2)+'\n')
  console.log('PASS browser audio WAV load, natural completion and offline channel energies',report)
}finally{await browser.close()}
