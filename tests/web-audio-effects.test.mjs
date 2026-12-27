import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AudioBusLayout, AudioServer, AudioEffectAmplify, AudioEffectPanner, AudioEffectFilter,
  AudioEffectLowPassFilter, AudioEffectHighPassFilter, AudioEffectBandPassFilter,
  AudioEffectNotchFilter, AudioEffectLowShelfFilter, AudioEffectHighShelfFilter
} from '@gdmini/engine2d'
import {effectOutputs} from '../hosts/audio-effects.mjs'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,[a,b])
const slot=effect=>({effect,enabled:true})
function device(){
  const nodes=[]
  const make=(kind,settings={})=>{
    const node={kind,...settings,connections:[],connect(...args){this.connections.push(args)},
      disconnect(){this.disconnected=true;this.connections=[]}}
    nodes.push(node)
    return node
  }
  const ctx={sampleRate:48000,destination:make('output'),createGain:()=>make('gain',{gain:{}}),
    createChannelSplitter:()=>make('split'),createChannelMerger:()=>make('join'),
    createBiquadFilter:()=>make('biquad',{gain:{},Q:{},frequency:{}}),
    createIIRFilter:(b,a)=>make('IIR',{b,a})}
  return {ctx,nodes,make,output:effectOutputs(ctx)}
}

test('routes preserve effect order and shared parameters without leaking subscriptions',()=>{
  const amp=new AudioEffectAmplify(),pan=new AudioEffectPanner({pan:.5}),low=new AudioEffectLowPassFilter()
  amp.volume_linear=.5
  const server=new AudioServer([{name:'Master',effects:[slot(low)]},
    {name:'UI',effects:[slot(pan),slot(amp)]},{name:'Tap',send:'UI',effects:[slot(amp)]}])
  const before=server.busEffects('Tap')
  assert.deepEqual(before.map(s=>s.kind),['pan','lowpass'])
  close(server.busGain('Tap'),.25)
  const saved=server.generate_bus_layout()
  let changes=0
  const remove=server.subscribeMix(()=>changes++)
  amp.volume_linear=.25
  close(server.busGain('Tap'),.0625)
  assert.equal(changes,1)
  assert.equal(server.busEffects('Tap'),before)
  server.set_bus_bypass_effects(1,true)
  assert.deepEqual(server.busEffects('Tap').map(s=>s.kind),['lowpass'])
  close(server.busGain('Tap'),.25)
  server.remove_bus_effect(1,1)
  server.remove_bus_effect(2,0)
  changes=0
  amp.volume_linear=.125
  assert.equal(changes,0)
  server.set_bus_layout(saved)
  assert.equal(server.get_bus_effect(2,0),amp)
  close(server.busGain('Tap'),.125**2)
  remove()
  const spec={kind:'AudioEffectPanner',path:'res://shared.tres',properties:{pan:-.25}}
  server.set_bus_layout(new AudioBusLayout([{name:'Master',effects:[slot(spec),slot(spec)]}]))
  const resource=server.get_bus_effect(0,0)
  assert.equal(resource,server.get_bus_effect(0,1))
  assert.equal(resource.pan,-.25)
  assert.equal(amp._listeners.size,0)
})

test('voices on one route share a single filter graph through level edits and release it exactly once',()=>{
  const {make,nodes,output,ctx}=device()
  const filter=new AudioEffectHighPassFilter({db:AudioEffectFilter.FILTER_18DB})
  const server=new AudioServer([{name:'Master',effects:[slot(filter)]}])
  const one=make('voice'),two=make('voice'),route=()=>server.busEffects('Master')
  const a=output(one,route),b=output(two,route)
  const filters=()=>nodes.filter(node=>node.kind==='IIR'&&!node.disconnected)
  assert.equal(filters().length,3)
  assert.equal(one.connections[0][0],two.connections[0][0])
  server.set_bus_volume_linear(0,.25)
  a.refresh();b.refresh()
  assert.equal(nodes.filter(node=>node.kind==='IIR').length,3)
  const prior=filters()
  filter.cutoff_hz=480
  a.refresh()
  assert.equal(filters().length,6)
  b.refresh()
  assert.equal(filters().length,3)
  assert.ok(prior.every(n=>n.disconnected))
  a.release()
  assert.equal(filters().length,3)
  server.set_bus_effect_enabled(0,0,false)
  b.refresh()
  assert.equal(filters().length,0)
  assert.equal(two.connections[0][0],ctx.destination)
  b.release()
})

test('filter coefficients are finite, retain DC or Nyquist as appropriate, and support SDK biquads',()=>{
  for(const [Kind,mode,dc,nyquist] of [
    [AudioEffectLowPassFilter,'lowpass',1,0],[AudioEffectHighPassFilter,'highpass',0,1],
    [AudioEffectBandPassFilter,'bandpass',0,0],[AudioEffectNotchFilter,'notch',1,1],
    [AudioEffectLowShelfFilter,'lowshelf',4,1],[AudioEffectHighShelfFilter,'highshelf',1,4]
  ]){
    const {make,nodes,output,ctx}=device()
    const filter=new Kind({cutoff_hz:6000,resonance:.5,gain:2})
    const route=()=>[filter._stage]
    const a=output(make('voice'),route)
    const {b, a:den}=nodes.find(node=>node.kind==='IIR')
    assert.ok([...den,...b].every(Number.isFinite))
    const response=(v,f)=>v[0]+f*v[1]+v[2]
    close(response(b,1)/response(den,1),dc)
    close(response(b,-1)/response(den,-1),nyquist)
    a.release()
    delete ctx.createIIRFilter
    filter.db=AudioEffectFilter.FILTER_12DB
    const copy=filter.duplicate()
    assert.ok(copy instanceof Kind&&copy!==filter)
    const next=output(make('voice'),()=>[copy._stage])
    const biquads=nodes.filter(node=>node.kind==='biquad')
    assert.equal(biquads.length,2)
    for(const biquad of biquads){
      assert.equal(biquad.type,mode)
      assert.equal(biquad.frequency.value,6000)
      close(biquad.Q.value,mode==='lowpass'||mode==='highpass'?20*Math.log10(.5):mode==='bandpass'?1:.5)
    }
    next.release()
    assert.ok(biquads.every(n=>n.disconnected))
  }
})

test('incomplete SDK capabilities fail explicitly and release partially built effect chains',()=>{
  const {make,nodes,output,ctx}=device()
  const voice=make('voice')
  delete ctx.createChannelSplitter
  assert.throws(()=>output(voice,()=>[new AudioEffectPanner()._stage]),/stereo channel/)
  delete ctx.createIIRFilter
  delete ctx.createBiquadFilter
  assert.throws(()=>output(voice,()=>[new AudioEffectLowPassFilter()._stage]),/IIR or biquad/)
  assert.ok(nodes.filter(n=>n.kind==='gain').every(n=>n.disconnected))
  assert.deepEqual(voice.connections,[])
})
