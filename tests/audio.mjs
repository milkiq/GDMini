// Verify the minified game module and the actual exported Douyin entry with
// a deterministic AudioBackend and a separate fake of the tt platform APIs.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {runInNewContext} from 'node:vm'
import {douyinAudio} from '../hosts/audio-douyin.mjs'
import {boot} from '../dist/boot.js'

const [build,out]=process.argv.slice(2).map(p=>resolve(p))
const payload=target=>resolve(build,target,'payload')
const game=await import(pathToFileURL(resolve(payload('module'),'game.mjs')).href)
const expected=JSON.parse(readFileSync(resolve(out,'native.json'),'utf8'))
assert.deepEqual(game.assets,[])
assert.equal(game.audioAssets.length,1)
const [asset]=game.audioAssets
assert.match(asset,/^assets\/[0-9a-f]{64}\.wav$/)
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
let controls=0

async function scriptBehavior(){
  const starts=[],events={},loaded=new Set()
  const backend={
    async load(key){await Promise.resolve();loaded.add(key)},
    play(key,options,ended){
      assert.equal(key,asset)
      assert.ok(loaded.has(key),'play before load')
      const voice={...options,ended,stopped:false,position(){return this.offset},
        mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
        stop(){this.stopped=true}}
      starts.push(voice)
      return voice
    }
  }
  const latest=()=>starts[starts.length-1]
  const host={audio:backend,start(){},loadImage(){throw Error('audio routed as an image')},present(){}}
  await assert.rejects(boot({...host,audio:undefined},[],game.createGame,[asset]),/Audio backend required/)
  await assert.rejects(boot({...host,audio:{load:async()=>{throw Error('bad WAV')}}},[],game.createGame,[asset]),/bad WAV/)
  controls+=2
  const sim=await boot(host,game.assets,game.createGame,game.audioAssets)
  const stage=game.entryNode(sim.tree.root)
  const voice=stage.get_node('Voice'),spot=stage.get_node('Spot')
  let completions=0
  voice.finished.connect(()=>completions++)
  const state=p=>[p.is_playing(),p.stream_paused,p.has_stream_playback()]
  const observe=label=>events[label]=[state(voice),state(spot),completions,voice.active()]
  events.resource=[voice.stream===spot.stream,voice.length_seconds(),voice.stream.mix_rate,
    voice.stream.stereo,voice.stream.format,voice.stream.loop_mode]
  observe('autoplay')
  close(latest().gain,10**(-6/20))
  latest().offset=.035
  const paused=latest()
  voice.pause_audio()
  observe('pause')
  close(voice.get_playback_position(),.035)
  voice.resume_audio()
  observe('resume')
  close(latest().offset,.035)
  paused.ended()
  voice.restart_at(.05)
  voice.seek(.025)
  close(latest().offset,.025)
  observe('restart_seek')
  voice.halt()
  voice.stream_paused=true
  observe('idle_pause')
  voice.autoplay=false
  voice.play()
  stage.remove_child(voice)
  observe('detach')
  stage.add_child(voice)
  observe('reattach')
  voice.stream=spot.stream
  observe('replace')
  const before=starts.length
  spot.play()
  assert.equal(starts.length,before)
  observe('queue')
  sim.frame(1/60)
  sim.frame(1/60)
  observe('spatial')
  close(latest().gain,.5*(1-32/128)**2)
  close(latest().pan,.125)
  assert.equal(latest().spatial,true)
  spot.stream_paused=true
  observe('spatial_paused')
  spot.stop()
  voice.play()
  observe('last_play')
  for(const old of starts.slice(0,-1))old.ended()
  sim.frame(1/60)
  assert.equal(completions,0,'stale stop callbacks emitted finished')
  latest().ended()
  assert.equal(completions,0,'backend callback ran gameplay outside a scene step')
  sim.frame(1/60)
  observe('completed')
  assert.deepEqual(events,expected)
  voice.max_polyphony=2
  voice.play()
  const first=latest()
  voice.play()
  const second=latest()
  voice.play()
  assert.ok(first.stopped&&!second.stopped)
  voice.pitch_scale=1.5
  voice.volume_linear=.75
  close(second.pitch,1.5)
  close(second.gain,.75)
  close(latest().gain,.75)
  first.ended()
  second.ended()
  latest().ended()
  sim.frame(1/60)
  assert.equal(completions,2,'completions in one scene step must coalesce')
  assert.throws(()=>{voice.pitch_scale=0},RangeError)
  assert.throws(()=>{voice.bus='Effects'},/Master/)
  assert.throws(()=>{spot.max_distance=0},RangeError)
  controls+=3
  spot.play()
  sim.frame(1/60)
  const Point=spot.position.constructor
  spot.position=new Point(256,32)
  sim.frame(1/60)
  close(latest().gain,0)
  spot.position=new Point(64,32)
  sim.frame(1/60)
  close(latest().gain,.5)
  close(latest().pan,0)
  spot.queue_free()
  sim.frame(1/60)
  assert.ok(latest().stopped)
  voice.play()
  voice.queue_free()
  sim.frame(1/60)
  assert.ok(latest().stopped)
  latest().ended()
  sim.frame(1/60)
  assert.equal(completions,2)
  return events
}

function fakePlatform(){
  const starts=[],reads=[],gains=[],listeners={hide:new Set(),show:new Set()}
  const audioNode=()=>({connect(){},disconnect(){this.disconnected=true}})
  const ctx={
    destination:audioNode(),currentTime:0,
    decodeAudioData(bytes,resolve,reject){
      if(Buffer.from(bytes).subarray(0,4).toString()!=='RIFF')return reject(Error('corrupt WAV'))
      resolve({duration:.25,numberOfChannels:1})
    },
    createGain(){const node={...audioNode(),gain:{value:1}};gains.push(node);return node},
    createChannelMerger:audioNode,
    createBufferSource(){return {...audioNode(),playbackRate:{value:1},
      start(when,offset){assert.equal(when,0);this.offset=offset;starts.push(this)},
      stop(){this.stopped=true}}}
  }
  const tt={
    getAudioContext:()=>ctx,
    getFileSystemManager:()=>({readFile({filePath,success,fail}){
      reads.push(filePath)
      if(filePath==='broken.wav')return success({data:new ArrayBuffer(10)})
      if(filePath!==asset)return fail({errMsg:'missing file'})
      const data=readFileSync(resolve(payload('douyin'),filePath))
      success({data:data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength)})
    }}),
    onShow:fn=>listeners.show.add(fn),onHide:fn=>listeners.hide.add(fn),
    offShow:fn=>listeners.show.delete(fn),offHide:fn=>listeners.hide.delete(fn),
    createCanvas:()=>({getContext:()=>({})}),
    getSystemInfoSync:()=>({windowWidth:128,windowHeight:64,pixelRatio:1})
  }
  return {tt,ctx,starts,reads,gains,listeners,emit:event=>{for(const fn of listeners[event])fn()}}
}

async function douyinCheck(){
  const f=fakePlatform()
  const js=readFileSync(resolve(payload('douyin'),'game.js'),'utf8')
  let scheduled=0
  runInNewContext(js,{tt:f.tt,requestAnimationFrame:()=>{scheduled++}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(scheduled,1)
  assert.deepEqual(f.reads,[asset])
  assert.equal(f.starts.length,1)
  close(f.gains[0].gain.value,10**(-6/20))
  f.ctx.currentTime=.0625
  f.emit('hide')
  assert.ok(f.starts[0].stopped)
  f.ctx.currentTime=1
  f.emit('show')
  assert.equal(f.starts.length,2)
  close(f.starts[1].offset,.0625)
  f.starts[1].onended()
  f.emit('hide');f.emit('show')
  assert.equal(f.starts.length,2,'ended source restarted after resume')

  const platform=fakePlatform(),audio=douyinAudio(platform.tt)
  const options={spatial:true,gain:.45,pan:-.5,offset:.01,pitch:1,loop:true}
  assert.throws(()=>audio.play(asset,options,()=>{}),/not ready/)
  await Promise.all([audio.load(asset),audio.load(asset)])
  await audio.load(asset)
  assert.deepEqual(platform.reads,[asset])
  let finished=0
  const voice=audio.play(asset,options,()=>finished++)
  assert.equal(platform.starts[0].loop,true)
  close(platform.gains[0].gain.value,.675)
  close(platform.gains[1].gain.value,.225)
  platform.ctx.currentTime=.125
  voice.mix(.5,0,2)
  platform.ctx.currentTime=.225
  close(voice.position(),.085)
  const stale=platform.starts[0].onended
  platform.emit('hide')
  platform.ctx.currentTime=5
  platform.emit('show')
  stale()
  close(platform.starts[1].offset,.085)
  assert.equal(finished,0)
  voice.stop()
  assert.equal(finished,0)
  await assert.rejects(audio.load('absent.wav'),/missing file/)
  await assert.rejects(audio.load('broken.wav'),/corrupt WAV/)
  delete platform.ctx.createChannelMerger
  assert.throws(()=>audio.play(asset,options,()=>{}),/channel routing/)
  audio.dispose()
  assert.equal(platform.listeners.hide.size+platform.listeners.show.size,0)
  await assert.rejects(audio.load(asset),/disposed/)
  assert.throws(()=>douyinAudio({}),/packaged file access/)
  controls+=6
  return {reads:f.reads,starts:f.starts.length,resumedAt:f.starts[1].offset}
}

const events=await scriptBehavior(),douyin=await douyinCheck()
writeFileSync(resolve(out,'runtime.json'),JSON.stringify({events,douyin,controls},null,2)+'\n')
console.log('PASS audio runtime',Object.keys(events).length,'stock event groups,',controls,'rejections, packaged Douyin host mock')
