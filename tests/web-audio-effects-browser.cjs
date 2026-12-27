const assert=require('node:assert/strict')
const render=require('./web-audio-context.cjs')

async function main(){
  const {version,results}=await render(process.argv[2],async files=>{
    const rows={}
    for(const mode of ['base','amp','pan','bypass','disable','filter','sample','route','swap']){
      const ctx=new OfflineAudioContext(2,2048,44100)
      const audio=host.webAudio(ctx,async key=>Uint8Array.from(atob(files[key]),ch=>ch.charCodeAt(0)).buffer,()=>{})
      for(const key of pkg.audioAssets)await audio.load(key)
      const game=pkg.createGame(undefined,undefined,undefined,audio)
      const view=pkg.entryNode(game.tree.root),server=game.tree.services.audioServer
      if(mode==='sample')view.get_node('Decoded').play()
      else view.fire()
      await Promise.resolve()
      if(mode==='amp')server.get_bus_effect(1,0).volume_linear=.25
      if(mode==='pan')server.get_bus_effect(1,1).set_pan(-.5)
      if(mode==='bypass')server.set_bus_bypass_effects(1,true)
      if(mode==='disable')server.set_bus_effect_enabled(1,1,false)
      if(mode==='filter')server.set_bus_effect_enabled(1,2,true)
      if(mode==='route')view.get_node('Generated').bus='Master'
      if(mode==='swap')view.probe()
      const signal=await ctx.startRendering()
      rows[mode]=[0,1].map(channel=>{
        const data=signal.getChannelData(channel)
        return Array.from(data.slice(mode==='sample'?0:130,mode==='sample'?8:138))
      })
      audio.dispose()
    }
    return rows
  })
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,[a,b])
  const channels=(name,x,y)=>{
    close(results[name][0][0],x)
    close(results[name][1][0],y)
  }
  channels('base',.125,0)
  channels('amp',.0625,0)
  channels('pan',.1875,-.0625)
  channels('bypass',.5,-.25)
  channels('disable',.25,-.125)
  // Chrome decodes this positive 16-bit PCM sample against 32767.
  channels('sample',4096/32767,12288/32767)
  channels('route',.5,-.25)
  channels('swap',.09375,-.03125)
  const w=2*Math.PI*2000/44100
  const b=(1-Math.cos(w))/(2*(1+Math.sin(w)))
  channels('filter',.125*b*b,0)
  assert.ok(results.filter[0][6]>results.filter[0][0])
  console.log('PASS Chrome',version,'gain, stereo crossfeed, cascaded low pass, live bypass, reroute and layout snapshots')
}
main().catch(error=>{console.error(error);process.exitCode=1})
