import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {webAudio} from '../hosts/audio-web.mjs'

const {AudioStreamInteractive,AudioStreamOggVorbis,AudioStreamPlayer,AudioStreamWAV,SceneTree}=
  await import(pathToFileURL(resolve(process.env.GDMINI_DIST??'dist','index.js')))
const expected=JSON.parse(readFileSync(process.argv[2],'utf8'))
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
const durations={intro:.12,cue:.5,short:.04}
const sources=new Set()
const ctx={
  currentTime:0,
  createGain(){return {gain:{value:1},connect(){},disconnect(){}}},
  createBufferSource(){
    return {
      playbackRate:{value:1},
      connect(gain){this.output=gain.gain},disconnect(){},
      start(_,offset){this.startTime=ctx.currentTime;this.offset=offset;sources.add(this)},
      stop(){sources.delete(this)}
    }
  },
  async decodeAudioData(asset){return {duration:durations[asset]}}
}
const audio=webAudio(ctx,async key=>key,()=>{})
for(const key in durations)await audio.load(key)
const tree=new SceneTree(60,{audio}),player=new AudioStreamPlayer()
tree.mount(player)
function sample(asset,loop=0){
  return new AudioStreamWAV({asset,duration:durations[asset],rate:44100,stereo:false,format:1,
    loop,begin:0,end:0,panning:.5})
}
function clips(tail=false){
  const transitions=[{from:0,to:1,when:0,seek:1,fade:tail?2:0,beats:.2,hold:false}]
  return new AudioStreamInteractive({initial:0,transitions,panning:.5},[
    {name:'Intro',stream:sample('intro',Number(tail)),advance:1,next:0},
    {name:'Cue',stream:sample(tail?'short':'cue'),advance:0,next:0}
  ])
}
function start(stream,pitch=1){
  player.stream=stream
  player.pitch_scale=pitch
  player.play()
  return player.get_stream_playback()
}
function advance(seconds){
  ctx.currentTime+=seconds
  for(const src of sources){
    const at=(ctx.currentTime-src.startTime)*src.playbackRate.value+src.offset
    if(!src.loop&&at>=src.buffer.duration){
      sources.delete(src)
      src.onended()
    }
  }
}
function step(seconds,delta=seconds){
  advance(seconds)
  tree.process(delta)
}
const active=voice=>[player.is_playing(),voice.get_current_clip_index(),player.get_playback_position()]
const state=voice=>[player.has_stream_playback(),...active(voice)]
for(const pitch of [.5,1,2]){
  const voice=start(clips(),pitch)
  const rows=[active(voice)]
  for(const seconds of [.08,.08]){
    step(seconds,.001)
    rows.push(active(voice))
  }
  voice.switch_to_clip_by_name('Cue')
  step(.05)
  rows.push([player.is_playing()])
  assert.deepEqual(rows,expected[pitch.toFixed(1)],'interactive pitch '+pitch)
}
let held=start(clips())
const observations=[state(held)],signals=[]
const onFinish=()=>signals.push(state(held))
player.finished.connect(onFinish)
step(.16)
observations.push(state(held))
const first=held
assert.equal(player.get_stream_playback(),null)
held=start(clips())
observations.push([held!==first,state(held)])
held.switch_to_clip_by_name('Cue')
observations.push(state(held))
step(.02)
step(.55)
observations.push(state(held))
player.finished.disconnect(onFinish)
assert.deepEqual(observations,expected.player)
assert.deepEqual(signals,expected.finished)

// The real audio callback can occur after the last game frame but before
// script input on the next one. An expired voice cannot be brought back.
const stale=start(clips())
advance(.16)
stale.switch_to_clip(1)
tree.process(.01)
assert.equal(player.get_stream_playback(),null)
assert.equal(sources.size,0)

function transition(){
  const voice=start(clips(true))
  step(.04)
  player.pitch_scale=2
  voice.switch_to_clip(1)
  return voice
}
const voice=transition()
const tail=[active(voice)]
for(const seconds of [.02,.06,.1,.05]){
  step(seconds,.001)
  tail.push(active(voice))
}
assert.deepEqual(tail,expected.tail,'tail length must use mixer time, independent of render cadence')
assert.equal(sources.size,0)

// A browser can keep delivering frames while Web Audio is waiting for
// the first gesture. A shared SDK context can keep running while hidden.
const frozen=transition()
tree.process(.4)
assert.deepEqual(active(frozen),expected.tail[0])
step(.02,.5)
assert.deepEqual(active(frozen),expected.tail[1])
const sourceGain=()=>[...sources].find(v=>v.loop).output.value
close(sourceGain(),.9)
const checkpoint=audio.audioTime()
audio.suspend()
audio.suspend()
step(2,.7)
close(audio.audioTime(),checkpoint)
audio.resume()
audio.resume()
step(.06,.6)
assert.deepEqual(active(frozen),expected.tail[2])
close(sourceGain(),.6)
player.stream_paused=true
step(2,.5)
player.stream_paused=false
step(.1,.6)
assert.deepEqual(active(frozen),expected.tail[3])
close(sourceGain(),.1)
step(.05,.001)
assert.deepEqual(active(frozen),expected.tail[4])
assert.equal(sources.size,0)

// A late input must not be charged for time before the user requested it.
const late=start(clips(true))
advance(1.2)
late.switch_to_clip(1)
step(.02,.7)
close(sourceGain(),.9)
player.stop()

// A slow render step crosses a beat boundary. Only its last 20 ms belong
// to the crossfade. Charging the full 250 ms would drop half the gain.
const intro=new AudioStreamOggVorbis({asset:'cue',duration:.5,rate:44100,loop:true,offset:0,
  bpm:120,bar:4,beats:0,panning:.5})
const beat=start(new AudioStreamInteractive({initial:0,panning:.5,transitions:[
  {from:0,to:1,when:1,seek:1,fade:3,beats:1,hold:false}
]},[
  {name:'intro',stream:intro,advance:0,next:0},
  {name:'next',stream:sample('intro'),advance:0,next:0}
]))
step(.25)
beat.switch_to_clip(1)
step(.02)
assert.equal(beat.get_current_clip_index(),0)
step(.25)
assert.equal(beat.get_current_clip_index(),1)
close(sourceGain(),.96)
close([...sources].find(v=>!v.loop).output.value,.04)
player.stop()
start(sample('intro'),2)
step(.08)
assert.equal(player.has_stream_playback(),false,'ordinary WAV keeps pitch scaling')
assert.equal(sources.size,0)
audio.dispose()
console.log('Audio clock: 24 native observations and independent suspended, late and stale callback checks')
