import test from 'node:test'
import assert from 'node:assert/strict'
import {AudioServer,AudioEffectReverb,AudioEffectSpectrumAnalyzer,AudioEffectSpectrumAnalyzerInstance,
  AudioEffectCapture,AudioEffectAmplify,AudioEffectInstance,packedType} from '@gdmini/engine2d'
import {webAudio} from '../hosts/audio-web.mjs'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,[a,b])
const slot=effect=>({effect,enabled:true})
const fill=(n,x)=>new Float32Array(n).fill(x)
function device(){
  const nodes=[]
  const create=(kind,props={})=>{
    const node={kind,...props,links:[],connect(other){this.links.push(other)},
      disconnect(){this.closed=true;this.links.length=0}}
    nodes.push(node)
    return node
  }
  const ctx={sampleRate:44100,currentTime:0,destination:create('destination'),
    createBufferSource:()=>create('source'),createGain:()=>create('gain',{gain:{}}),
    createBuffer(channels,n){
      const data=Array.from({length:channels},()=>new Float32Array(n))
      return {getChannelData:i=>data[i]}
    },
    createConvolver:()=>create('convolver'),
    createScriptProcessor(frames,inputs,outputs){
      assert.deepEqual([frames,inputs,outputs],[512,2,2])
      return create('tap',{feed(left,right){
        const silence=[fill(512,1),fill(512,1)]
        this.onaudioprocess({inputBuffer:{getChannelData:i=>i?right:left},outputBuffer:{getChannelData:i=>silence[i]}})
        assert.ok(silence.every(ch=>ch.every(x=>x===0)))
      }})
    }}
  return {ctx,nodes,audio:webAudio(ctx,()=>{},()=>{}),live:kind=>nodes.filter(n=>!n.closed&&n.kind===kind)}
}

test('stereo spectrum reports completed Hann windows, reversed inclusive ranges and slot identity',()=>{
  const {live,audio}=device()
  const effect=new AudioEffectSpectrumAnalyzer({fft_size:0})
  const server=new AudioServer([{name:'Master',effects:[slot(effect)]}],audio)
  const meter=server.get_bus_effect_instance(0,0)
  assert.ok(meter instanceof AudioEffectSpectrumAnalyzerInstance&&meter instanceof AudioEffectInstance)
  const left=Float32Array.from({length:512},(_,i)=>Math.sin(2*Math.PI*i*4/512))
  const right=Float32Array.from({length:512},(_,i)=>.5*Math.cos(2*Math.PI*i*11/512))
  const hz=i=>(i+.1)*44100/512
  live('tap')[0].feed(left,right)
  const peaks=meter.get_magnitude_for_frequency_range(50000,-100)
  close(peaks.x,.5)
  close(peaks.y,.25)
  const mean=meter.get_magnitude_for_frequency_range(hz(5),hz(3),AudioEffectSpectrumAnalyzerInstance.MAGNITUDE_AVERAGE)
  close(mean.x,1/3)
  close(mean.y,0)
  effect.fft_size=1
  server.set_bus_effect_enabled(0,0,false)
  assert.equal(live('tap').length,0)
  assert.equal(server.get_bus_effect_instance(0,0),meter)
  server.set_bus_effect_enabled(0,0,true)
  server.add_bus_effect(0,new AudioEffectAmplify())
  const other=server.get_bus_effect_instance(0,0)
  assert.notEqual(other,meter)
  live('tap')[0].feed(fill(512,.5),fill(512,.25))
  close(other.get_magnitude_for_frequency_range(0,0).x,0)
  live('tap')[0].feed(fill(512,.5),fill(512,.25))
  close(other.get_magnitude_for_frequency_range(0,0).x,.5)
  assert.equal(server.get_bus_effect_instance(0,0,1),null)
  audio.dispose()
  assert.equal(live('tap').length,0)
})

test('capture reserves one frame, drops entire blocks, wraps, and freezes when the host is hidden',()=>{
  const {live,audio}=device(),capture=new AudioEffectCapture({buffer_length:512/44100})
  const server=new AudioServer([{name:'Master',effects:[slot(capture)]}],audio)
  assert.equal(capture.get_buffer_length_frames(),1024)
  const tap=live('tap')[0]
  tap.feed(fill(512,.5),fill(512,-.25))
  tap.feed(fill(512,1),fill(512,1))
  assert.equal(capture.get_discarded_frames(),512)
  assert.equal(capture.get_pushed_frames(),512)
  assert.equal(capture.get_buffer(513).length,0)
  assert.equal(packedType(capture.get_buffer(300)),35)
  tap.feed(fill(512,.125),fill(512,0))
  assert.ok(capture.can_get_buffer(724))
  const block=capture.get_buffer(600)
  close(block[211].y,-.25)
  close(block[212].x,.125)
  tap.feed(fill(512,-.5),fill(512,.25))
  close(capture.get_buffer(636).at(-1).x,-.5)
  audio.suspend()
  tap.feed(fill(512,0),fill(512,0))
  assert.equal(capture.get_frames_available(),0)
  audio.resume()
  tap.feed(fill(512,0),fill(512,0))
  capture.clear_buffer()
  assert.equal(capture.get_pushed_frames(),2048)
  capture.buffer_length=2
  server.add_bus_effect(0,new AudioEffectAmplify())
  assert.equal(capture.get_buffer_length_frames(),1024)
  assert.equal(tap.onaudioprocess,null)
  audio.dispose()
})

test('level order, shared sends, bypass and reverb preserve bus routing and stereo reflections',()=>{
  const {audio,live}=device(),amp=new AudioEffectAmplify(),room=new AudioEffectReverb()
  const capture=new AudioEffectCapture()
  amp.volume_linear=.5
  const server=new AudioServer([{name:'Master',effects:[slot(amp),slot(capture),slot(room)]},
    {name:'UI'},{name:'World'}],audio)
  const parent=server.busEffects('Master')
  assert.deepEqual(parent.map(s=>s.kind),['level','capture','reverb','level'])
  assert.equal(server.busEffects('UI').at(-1).target,parent)
  assert.equal(server.busEffects('World').at(-1).target,parent)
  assert.equal(live('tap').length,1)
  const [node]=live('convolver')
  assert.equal(node.normalize,false)
  const l=node.buffer.getChannelData(0),r=node.buffer.getChannelData(1)
  const expected=.6*.924*(1-Math.exp(-2*Math.PI*.75**2*10000/44100))*.7**4
  assert.equal(l.findIndex(x=>x!==0),1116)
  assert.equal(r.findIndex(x=>x!==0),1139)
  close(l[1116],expected)
  close(r[1139],expected)
  server.set_bus_volume_linear(0,.75)
  room.wet=.25
  assert.equal(live('convolver')[0],node)
  close(node.links[0].gain.value,.25)
  close(parent[0].gain,.5)
  close(parent[3].gain,.75)
  room.spread=0
  assert.ok(node.closed)
  const centered=live('convolver')[0].buffer
  assert.deepEqual(centered.getChannelData(0),centered.getChannelData(1))
  server.set_bus_bypass_effects(0,true)
  assert.equal(live('tap').length+live('convolver').length,0)
  audio.dispose()
})

test('analyzer-only SDKs read both real time-domain channels and reject unsupported processors',()=>{
  const {ctx,audio,live,nodes}=device()
  delete ctx.createScriptProcessor
  delete ctx.createConvolver
  let next=0
  ctx.createChannelSplitter=()=>ctx.createGain()
  ctx.createAnalyser=()=>{
    const value=++next*.25
    return Object.assign(ctx.createGain(),{getFloatTimeDomainData(data){data.fill(value)}})
  }
  const server=new AudioServer([{name:'Master',effects:[slot(new AudioEffectSpectrumAnalyzer())]}],audio)
  const meter=server.get_bus_effect_instance(0,0)
  const dc=meter.get_magnitude_for_frequency_range(0,0)
  close(dc.x,.25)
  close(dc.y,.5)
  audio.dispose()
  assert.equal(live('gain').length,0)
  for(const [effect,reason] of [[new AudioEffectCapture(),/PCM access/],[new AudioEffectReverb(),/convolver/]]){
    const backend=webAudio(ctx,()=>{},()=>{})
    assert.throws(()=>new AudioServer([{name:'Master',effects:[slot(effect)]}],backend),reason)
    assert.ok(nodes.every(n=>n.kind==='destination'||n.closed))
    backend.dispose()
  }
})
