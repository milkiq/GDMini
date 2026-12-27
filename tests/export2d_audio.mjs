import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {webAudio} from '../hosts/audio-web.mjs'
import {browserAudio} from '../hosts/audio-browser.mjs'
import {douyinAudio} from '../hosts/audio-douyin.mjs'

const {AudioStreamPlayer,AudioStreamOggVorbis,SceneTree,Node}=
  await import(pathToFileURL(resolve(process.env.GDMINI_DIST??'dist','index.js')))
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b)
const track=(asset,loop=true,offset=0)=>new AudioStreamOggVorbis({
  asset,loop,offset,duration:32,rate:48000,bar:4,beats:0,bpm:96,panning:.5
})
function context(){
  const starts=[]
  return {currentTime:1,state:'running',starts,
    resume(){this.state='running';return Promise.resolve()},
    close(){this.state='closed'},
    decodeAudioData(_bytes,resolve){
      const buffer={duration:32,numberOfChannels:2}
      if(resolve)resolve(buffer)
      else return Promise.resolve(buffer)
    },
    createGain(){return {gain:{value:1},connect(){},disconnect(){}}},
    createBufferSource(){
      return {loopStart:0,playbackRate:{value:1},
        connect(gain){this.gain=gain.gain},disconnect(){},
        start(at,offset){this.when=at;this.offset=offset;starts.push(this)},
        stop(){assert.ok(starts.includes(this),'cannot stop a source before start');this.stopped=true}}
    }
  }
}
const ctx=context(),audio=webAudio(ctx,async asset=>asset,()=>{},false,true)
for(const key of ['drums','court','guest','ready','tap'])await audio.load(key)
const tree=new SceneTree(60,{audio}),root=new Node()
tree.mount(root)
function player(asset,loop=true,offset=0){
  const p=new AudioStreamPlayer()
  root.add_child(p)
  p.stream=track(asset,loop,offset)
  return p
}
const group=['drums','court','guest'].map(key=>player(key))
const tap=player('tap',false)
group[0].play()
ctx.currentTime+=.15
group[1].play()
group[1].volume_db=-20
ctx.currentTime+=.08
group[2].play()
tap.play(.25)
assert.equal(ctx.starts.length,1,'one-shots remain immediate')
assert.equal(ctx.starts[0].when,0)
tap.stop()
for(const p of group)close(p.get_playback_position(),0)
await Promise.resolve()
const starts=ctx.starts.slice(1)
assert.equal(starts.length,3)
for(const s of starts)close(s.when,1.25)
close(starts[1].gain.value,.1)
for(const p of group){
  p.pitch_scale=2
  close(p.get_playback_position(),0)
}
ctx.currentTime=1.5
for(const p of group){close(p.get_playback_position(),.5);p.pitch_scale=1}
ctx.currentTime+=32
for(const p of group){
  p.stream_paused=true
  ctx.currentTime+=.01
  close(p.get_playback_position(),.5)
}
assert.ok(starts.every(s=>s.stopped))
await Promise.resolve()
ctx.currentTime+=9
for(const p of group){p.stream_paused=false;ctx.currentTime+=.005}
await Promise.resolve()
const resumed=ctx.starts.slice(-3),oldEnded=resumed[0].onended
for(const s of resumed){close(s.when,ctx.currentTime+.02);close(s.offset,.5)}
ctx.currentTime+=1.02
const checkpoint=audio.audioTime()
audio.suspend();audio.suspend()
ctx.currentTime+=32
close(audio.audioTime(),checkpoint)
for(const p of group)close(p.get_playback_position(),1.5)
audio.resume();audio.resume()
await Promise.resolve()
oldEnded()
for(const s of ctx.starts.slice(-3)){close(s.when,ctx.currentTime+.02);close(s.offset,1.5)}
ctx.currentTime+=.52
for(const p of group){close(p.get_playback_position(),2);p.stop()}

const ready=player('ready',true,12.5)
const count=ctx.starts.length
ready.play()
ready.stop()
ready.play(12.5)
audio.suspend()
await Promise.resolve()
assert.equal(ctx.starts.length,count,'stopping or hiding cancels unscheduled starts')
audio.resume()
await Promise.resolve()
assert.equal(ctx.starts.length,count+1)
close(ctx.starts.at(-1).loopStart,12.5)
close(ctx.starts.at(-1).offset,12.5)
ctx.currentTime+=20
close(ready.get_playback_position(),13)
ready.seek(1)
await Promise.resolve()
ctx.currentTime+=31.25
close(ready.get_playback_position(),12.75)
ready.play()
audio.dispose()
await Promise.resolve()
assert.equal(ctx.starts.length,count+2)

// Both platform context APIs must handle interruption without closing a
// context owned by the SDK. Verified buffers never touch the file manager.
const options={gain:1,pan:0,pitch:1,loop:true,offset:0}
for(const shared of [true,false]){
  const mixer=context(),events={}
  const sdk={getFileSystemManager:()=>({readFile(){assert.fail('unneeded read')}}),
    [shared?'getAudioContext':'createWebAudioContext']:()=>mixer,
    onShow:fn=>events.show=fn,onHide:fn=>events.hide=fn,
    offShow:()=>delete events.show,offHide:()=>delete events.hide}
  const backend=douyinAudio(sdk,true)
  await backend.load('layer',null,new ArrayBuffer(4))
  backend.play('layer',options,()=>{})
  backend.play('layer',options,()=>{})
  await Promise.resolve()
  close(mixer.starts[0].when,1.02)
  mixer.currentTime=2
  events.hide()
  mixer.currentTime=8
  mixer.state='interrupted'
  events.show()
  await Promise.resolve()
  close(mixer.starts[2].offset,.98)
  assert.equal(mixer.state,'running')
  backend.dispose()
  assert.equal(mixer.state,shared?'running':'closed')
  assert.deepEqual(events,{})
}
const mixer=context()
globalThis.AudioContext=class {constructor(){return mixer}}
globalThis.window=new EventTarget()
globalThis.document=new EventTarget()
document.hidden=true
const backend=browserAudio(true)
await backend.load('layer',null,new ArrayBuffer(4))
backend.play('layer',options,()=>{})
backend.play('layer',options,()=>{})
await Promise.resolve()
assert.equal(mixer.starts.length,0)
mixer.state='interrupted'
document.hidden=false
document.dispatchEvent(new Event('visibilitychange'))
await Promise.resolve()
assert.equal(mixer.state,'running')
for(const source of mixer.starts)close(source.when,1.02)
assert.equal(mixer.starts.length,2)
window.dispatchEvent(new Event('pagehide'))
assert.equal(mixer.state,'closed')
console.log('PASS synchronized music, mixer clock, loop offsets, seek, foreground recovery and audio ownership')

// Hold native decodes open. This checks the concurrency cap independently
// of how quickly an actual SDK completes a read, callback or failed decode.
const turn=()=>new Promise(resolve=>setImmediate(resolve))
const busy=context(),requests=[],open=new Map()
busy.decodeAudioData=(asset,ok,fail)=>open.set(asset,{ok,fail})
const limited=webAudio(busy,async key=>{
  requests.push(key)
  if(key==='bad-read')throw Error('read failed')
  return key
},()=>{},true,true)
const jobs=['a','b','c','bad-read','d','queued','e'].map(key=>limited.load(key))
const results=Promise.allSettled(jobs)
assert.equal(limited.load('a'),jobs[0])
await turn()
assert.deepEqual(requests,['a','b','c'])
assert.equal(open.size,3)
limited.release('queued')
function finish(key,fail=false){
  const request=open.get(key)
  open.delete(key)
  if(fail)request.fail(Error('bad audio'))
  else request.ok({duration:1,numberOfChannels:1})
}
finish('b',true)
await turn()
assert.deepEqual([...open.keys()],['a','c','d'])
finish('d')
await turn()
assert.deepEqual([...open.keys()],['a','c','e'])
const instant=limited.play('d',{...options,loop:false},()=>{})
assert.equal(busy.starts[0].when,0)
instant.stop()
for(const key of [...open.keys()])finish(key)
assert.deepEqual((await results).map(v=>v.reason?.message??'ok'),
  ['ok','bad audio','ok','read failed','ok','Audio was released: queued','ok'])
assert.ok(!requests.includes('queued'))
const retry=limited.load('b')
await turn()
finish('b')
await retry
const stale=limited.load('stale')
await turn()
limited.release('stale')
const newer=limited.load('stale','updated')
await turn()
finish('stale')
await assert.rejects(stale,/released/)
assert.equal(limited.load('stale'),newer)
finish('updated')
await newer
const unfinished=Promise.allSettled(['u','v','w','x','y'].map(key=>limited.load(key)))
await turn()
assert.equal(open.size,3)
limited.dispose()
for(const entry of await unfinished)assert.match(entry.reason.message,/disposed/)
for(const key of [...open.keys()])finish(key)
await turn()
assert.ok(!requests.includes('x')&&!requests.includes('y'))
assert.throws(()=>limited.play('u',options,()=>{}),/disposed/)
console.log('PASS three concurrent reads/decodes, immediate cached play, failure cleanup, release and retry')
await import('./export2d_audio_input.mjs')
