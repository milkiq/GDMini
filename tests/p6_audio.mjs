// Event slices from the stock editor, then deterministic player/driver tests.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {build} from 'esbuild'
import {webAudio} from '../hosts/audio-web.mjs'

const work=resolve(process.argv[2])
const expected=JSON.parse(readFileSync(resolve(work,'native.json'),'utf8'))
const entry=resolve(work,'probe.mjs')
await build({bundle:true,minify:true,platform:'neutral',format:'esm',target:'es2020',outfile:entry,
  alias:{'@gdmini/engine2d':resolve(process.env.GDMINI_DIST??'dist','index.js')},
  stdin:{resolveDir:work,contents:'export * from "./generated.mjs"; export {AudioStreamInteractive, AudioStreamOggVorbis, AudioStreamMP3} from "@gdmini/engine2d"'}})
const api=await import(pathToFileURL(entry))
assert.deepEqual(api.audioAssets.map(path=>path.slice(-4)).sort(),['.mp3','.ogg'])
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b)
const voices=[]
const backend={play(asset,options,ended){
  const voice={...options,asset,stopped:false,ended:false,
    position(){return this.offset},
    mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
    stop(){this.stopped=true},
    finish(){this.ended=true;ended()}}
  voices.push(voice)
  return voice
}}
const latest=()=>voices[voices.length-1]
const game=api.createGame(undefined,undefined,undefined,backend)
const tree=game.tree,stage=tree.current_scene
const music=stage.music,speaker=stage.speaker,track=music.stream
assert.equal(track,speaker.stream)
assert.notEqual(music.get_stream_playback(),speaker.get_stream_playback())
const actual={
  meta:[track.get_clip_count(),track.get_clip_name(0),track.get_clip_name(1),track.get_initial_clip(),
    track.get_clip_auto_advance_next_clip(1),track.get_length(),track.is_monophonic()],
  formats:[0,1].map(i=>track.get_clip_stream(i) instanceof api.AudioStreamMP3?'AudioStreamMP3':
    track.get_clip_stream(i) instanceof api.AudioStreamOggVorbis?'AudioStreamOggVorbis':'unknown'),
  duration:[0,1].map(i=>track.get_clip_stream(i).get_length()),
  start:stage.index()
}
assert.equal(voices.length,1)
const intro=latest()
close(intro.gain,10**(-6/20))
stage.cue()
actual.requested=stage.index()
tree.process(1/64)
actual.mixed=stage.index()
const cue=latest()
assert.ok(cue.asset.endsWith('.mp3'))
close(cue.gain,music.volume_linear*.25)
close(intro.gain,music.volume_linear*.75)
tree.process(3/64)
assert.ok(intro.stopped)
close(cue.gain,music.volume_linear)
cue.finish()
tree.process(.01)
actual.advance=stage.index()
assert.ok(latest().asset.endsWith('.ogg'))
music.stop()
actual.stopped=music.is_playing()
for(let i=0;i<2;i++)close(actual.duration[i],expected.duration[i])
assert.deepEqual({...actual,duration:expected.duration},expected)

// A positional player may receive a command before its first physics mix.
stage.interrupt()
assert.equal(voices.filter(v=>v.spatial).length,0)
tree.physicsStep()
assert.equal(speaker.get_stream_playback().get_current_clip_index(),1)
assert.ok(latest().spatial)
assert.ok(latest().asset.endsWith('.mp3'))
const paused=latest()
paused.offset=.075
speaker.stream_paused=true
assert.ok(paused.stopped)
speaker.stream_paused=false
close(latest().offset,.075)
paused.finish()
tree.physicsStep()
assert.equal(speaker.get_stream_playback().get_current_clip_index(),1)
speaker.stop()

function sample(asset,extra={}){
  return new api.AudioStreamOggVorbis({asset,duration:1,rate:44100,loop:false,offset:0,bpm:0,beats:0,bar:4,panning:.5,...extra})
}
function create(clips,transitions=[]){
  music.stream=new api.AudioStreamInteractive({initial:0,panning:.5,transitions},
    clips.map((data,i)=>({advance:0,next:0,name:String(i),...data})))
  music.play()
  return music.get_stream_playback()
}

let finished=0
music.finished.connect(()=>finished++)
const rule={from:0,to:1,when:0,seek:1,fade:0,beats:.2,hold:false}
let playback=create([{stream:sample('a')},{stream:sample('b')}],[{...rule,fade:2}])
playback.switch_to_clip(1)
tree.process(.02)
latest().finish()
tree.process(.02)
assert.equal(finished,0)
tree.process(.21)
assert.equal(finished,1)
assert.equal(music.has_stream_playback(),false)

playback=create([{stream:sample('a')},{stream:sample('b')},{stream:sample('c')}],
  [{...rule,when:3},{...rule,to:-1}])
playback.switch_to_clip(1)
tree.process(.01)
assert.equal(playback.get_current_clip_index(),0)
playback.switch_to_clip(1);playback.switch_to_clip_by_name('2')
tree.process(.01)
assert.equal(playback.get_current_clip_index(),2)
assert.equal(latest().asset,'c')
playback.switch_to_clip(0);playback.switch_to_clip_by_name('')
tree.process(.01)
assert.equal(playback.get_current_clip_index(),2)
assert.throws(()=>playback.switch_to_clip(8),/clip/)
assert.throws(()=>playback.switch_to_clip_by_name('absent'),/clip/)

playback=create([{stream:sample('intro',{bpm:120})},{stream:sample('bridge')},{stream:sample('return'),advance:2}],
  [{...rule,when:1,seek:0,hold:true},{...rule,from:1,to:2},{...rule,from:2,to:0}])
latest().offset=.2
playback.switch_to_clip(1)
tree.process(.01)
tree.process(.28)
assert.equal(playback.get_current_clip_index(),0)
tree.process(.03)
assert.equal(playback.get_current_clip_index(),1)
close(latest().offset,.5)
playback.switch_to_clip(2)
tree.process(.01)
assert.equal(playback.get_current_clip_index(),2)
latest().finish()
tree.process(.01)
assert.equal(playback.get_current_clip_index(),0)
music.stop()
assert.equal(finished,1)
assert.ok(voices.every(v=>v.ended||v.stopped))
assert.equal(music.get_stream_playback(),null)

// Non-zero loop offsets must survive a pause, pitch change and cache release.
const sources=[]
const ctx={currentTime:0,createBufferSource(){
  const node={loopStart:0,playbackRate:{value:1},connect(){},disconnect(){},start(){},stop(){}}
  sources.push(node)
  return node
},createGain(){return {gain:{value:1},connect(){},disconnect(){}}},
  async decodeAudioData(){return {duration:2,numberOfChannels:1}}}
const audio=webAudio(ctx,async()=>new ArrayBuffer(1),()=>{})
await audio.load('loop')
const voice=audio.play('loop',{offset:0,loop:true,loopOffset:.5,gain:1,pan:0,pitch:1},()=>{})
assert.equal(sources[0].loopStart,.5)
ctx.currentTime=2.25
close(voice.position(),.75)
voice.mix(1,0,2)
ctx.currentTime=2.5
close(voice.position(),1.25)
audio.release('loop')
assert.throws(()=>audio.play('loop',{},()=>{}),/not ready/)
audio.suspend();audio.resume()
assert.equal(sources[1].loopStart,.5)
close(voice.position(),1.25)
voice.stop()
audio.dispose()
console.log('Interactive event slices, fades, 2D timing, stale callbacks, pause and codec checks passed.')
