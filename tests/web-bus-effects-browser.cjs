const assert=require('node:assert/strict')
const render=require('./web-audio-context.cjs')

async function main(){
  const {version,results}=await render(process.argv[2],async()=>{
    const ctx=new OfflineAudioContext(2,8192,44100)
    const audio=host.webAudio(ctx,()=>{},()=>{})
    const game=pkg.createGame(undefined,undefined,undefined,audio)
    const server=game.tree.services.audioServer
    pkg.entryNode(game.tree.root).setup()
    const meter=server.get_bus_effect_instance(1,0),capture=server.get_bus_effect(1,1)
    const v=audio.stream({offset:0,gain:1,pitch:1,pan:0,loop:false,route:()=>server.busEffects('FX')})
    const l=new Float32Array(8192),r=new Float32Array(8192)
    l[0]=.5;r[0]=-.25
    l.fill(.25,2048);r.fill(-.125,2048)
    v.enqueue(0,44100,l,r)
    const result=await ctx.startRendering()
    const first=capture.get_buffer(1)[0]
    const dc=meter.get_magnitude_for_frequency_range(0,0)
    const left=result.getChannelData(0),right=result.getChannelData(1)
    const samples=[left[0],right[0],left[1116],right[1116],right[1133]]
    audio.dispose()
    return {samples,first:first&&[first.x,first.y],dc:[dc.x,dc.y]}
  })
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,[a,b])
  assert.deepEqual(results.first,[.5,-.25])
  close(results.dc[0],.25)
  close(results.dc[1],.125)
  const high=.5+.5*Math.exp(-2*Math.PI*750/44100)
  const damp=Math.exp(-2*Math.PI*.6875**2*10000/44100)
  const wet=.625*.6*.875*(1-damp)*high*.7**4
  const expected=[.375,-.1875,.5*wet,0,-.25*wet]
  expected.forEach((value,i)=>close(results.samples[i],value))
  console.log('PASS Chrome',version,'stereo PCM capture, DC spectrum, dry mix and room reflections')
}
main().catch(error=>{console.error(error);process.exitCode=1})
