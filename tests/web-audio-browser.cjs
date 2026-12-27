// Render one exported voice through Chromium's real Web Audio graph. Offline
// rendering avoids speakers, autoplay policy, a server and timing tolerances.
const assert=require('node:assert/strict')
const {readFileSync}=require('node:fs')
const {resolve,dirname}=require('node:path')
const {pathToFileURL}=require('node:url')
const {buildSync}=require('esbuild')
const {chromium}=require(process.env.PW_CORE||'../compat/node_modules/playwright-core')

async function main(){
  const module=resolve(process.argv[2])
  const {audioAssets}=await import(pathToFileURL(module).href)
  const wav=readFileSync(resolve(dirname(module),audioAssets[0])).toString('base64')
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args:['--disable-background-networking','--disable-sync']})
  try{
    const page=await browser.newPage()
    for(const [globalName,entry] of [['pkg',module],['host',resolve('hosts/audio-web.mjs')]]){
      const {outputFiles}=buildSync({entryPoints:[entry],bundle:true,format:'iife',globalName,write:false})
      await page.addScriptTag({content:outputFiles[0].text})
    }
    const [original,half,silent,resumed]=await page.evaluate(async data=>{
      const values=[]
      for(const mode of ['initial','half','mute','resume']){
        const ctx=new OfflineAudioContext(2,24000,48000)
        const backend=host.webAudio(ctx,async()=>Uint8Array.from(atob(data),ch=>ch.charCodeAt(0)).buffer,()=>{})
        await backend.load(pkg.audioAssets[0])
        const game=pkg.createGame(undefined,undefined,undefined,backend)
        const player=pkg.entryNode(game.tree.root).get_node('Voice')
        player.play()
        const server=game.tree.services.audioServer
        if(mode==='half')server.set_bus_volume_db(1,-6+20*Math.log10(.5))
        if(mode==='mute')server.set_bus_mute(1,true)
        if(mode==='resume'){
          game.tree.paused=true
          server.set_bus_mute(1,true)
          server.set_bus_mute(1,false)
          game.tree.paused=false
        }
        const rendered=await ctx.startRendering()
        let energy=0
        for(const sample of rendered.getChannelData(0))energy+=sample*sample
        values.push(Math.sqrt(energy))
        backend.dispose()
      }
      return values
    },wav)
    assert.ok(original>0)
    assert.ok(Math.abs(half/original-.5)<1e-5,[original,half])
    assert.equal(silent,0)
    assert.ok(Math.abs(resumed/original-1)<1e-5,[original,resumed])
    console.log('PASS Chrome',browser.version(),'decoded WAV, live half gain, mute and pause/resume')
  }finally{await browser.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1})
