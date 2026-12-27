// Compare the two output channels numerically in Chromium's audio renderer.
const assert=require('node:assert/strict')
const render=require('./web-audio-context.cjs')

async function main(){
  const {version,results}=await render(process.argv[2],async files=>{
    const rows={}
    for(const mode of ['pulse','rate','pause','muted','stopped','slots','layers','manual']){
      const ctx=new OfflineAudioContext(2,12000,44100)
      const audio=host.webAudio(ctx,async key=>Uint8Array.from(atob(files[key]),ch=>ch.charCodeAt(0)).buffer,()=>{})
      for(const key of pkg.audioAssets)await audio.load(key)
      const game=pkg.createGame(undefined,undefined,undefined,audio)
      const scene=pkg.entryNode(game.tree.root),live=scene.live
      await Promise.resolve()
      if(mode==='rate')live.pitch_scale=2
      if(mode==='pause'){
        game.tree.paused=true
        audio.suspend();audio.resume()
        game.tree.paused=false
        live.volume_linear=.5
      }
      if(mode==='muted')game.tree.services.audioServer.set_bus_mute(0,true)
      if(['stopped','slots','layers','manual'].includes(mode))live.stop()
      if(mode==='slots')scene.play_slot()
      if(mode==='layers')scene.play_group()
      if(mode==='manual'){
        rows.tail=scene.read_tail()
        const pb=scene.group.stream.instantiate_playback()
        pb.start()
        const data=pb.mix_audio(1,128)
        rows.input=[data.length,data[2].x,data[2].y]
        pb.stop()
      }
      await Promise.resolve()
      const buffer=await ctx.startRendering()
      rows[mode]=[0,1].map(channel=>{
        const pcm=buffer.getChannelData(channel)
        let energy=0,peak=0,where=-1
        for(let i=0;i<pcm.length;i++){
          energy+=pcm[i]**2
          if(Math.abs(pcm[i])>Math.abs(peak)){peak=pcm[i];where=i}
        }
        return {energy,peak,where}
      })
      audio.dispose()
    }
    return rows
  })
  const close=(a,b,tolerance=1e-5)=>assert.ok(Math.abs(a-b)<tolerance,[a,b])
  assert.deepEqual(results.pulse.map(v=>v.where),[130,385])
  close(results.pulse[0].peak,.5)
  close(results.pulse[1].peak,.375)
  close(results.pulse[0].energy,.5**2+.125**2)
  close(results.pulse[1].energy,.25**2+.375**2)
  assert.equal(results.rate[0].where,65)
  for(const side of [0,1]){
    assert.equal(results.pause[side].where,results.pulse[side].where)
    close(results.pause[side].energy,results.pulse[side].energy/4)
    assert.equal(results.muted[side].energy,0)
    assert.equal(results.stopped[side].energy,0)
    close(results.slots[side].peak,.5*10**(-6/20))
    const total=.5*10**(-6/20)-.25*10**(-12/20)
    close(results.layers[side].peak,total)
    close(results.input[side+1],total)
  }
  assert.equal(results.input[0],128)
  assert.deepEqual(results.tail.slice(2,4),[1,3])
  close(results.tail[4],16384/32767)
  assert.equal(results.tail.at(-1),0)
  console.log('PASS Chrome',version,'stereo pulse timing, pitch, pause, mute, stop, polyphony, synchronized and manual mixing')
}
main().catch(error=>{console.error(error);process.exitCode=1})
