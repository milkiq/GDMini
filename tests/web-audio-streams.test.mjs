import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AudioServer,AudioStreamPlayer,AudioStreamPlayer2D,AudioStreamWAV,AudioStreamGenerator,
  AudioStreamGeneratorPlayback,AudioStreamPolyphonic,AudioStreamPlaybackPolyphonic,
  AudioStreamRandomizer,AudioStreamSynchronized,AudioStreamInteractive,AudioStreamMP3,Game,Node,Vector2,Viewport2D,packedType
} from '@gdmini/engine2d'
import {webAudio} from '../hosts/audio-web.mjs'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,[a,b])
const pulse=new Vector2(.5,-.25)
const sample=(asset,duration=1,audio)=>new AudioStreamWAV({asset,duration,rate:44100,
  stereo:false,format:1,loop:0,begin:0,end:0,panning:.5},'',audio)

function fake(){
  const voices=[]
  const audio={sampleRate:48000,play(asset,options,ended){
    const handle={asset,...options,ended,stopped:false,
      mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
      position(){return this.offset},
      stop(){this.stopped=true}}
    voices.push(handle)
    return handle
  }}
  return {audio,voices}
}
function mount(stream,audio,Kind=AudioStreamPlayer){
  const root=new Node(),player=new Kind()
  player.stream=stream
  if(player instanceof AudioStreamPlayer2D)player.position=new Vector2(50,25)
  root.add_child(player)
  const server=new AudioServer([{name:'Master'},{name:'Effects',db:-6}],audio)
  const game=new Game(root,60,{audio,audioServer:server,viewport:new Viewport2D(100,50)})
  player.play()
  return {player,server,game,playback:player.get_stream_playback()}
}

function device(){
  const sources=[],gains=[]
  const node=()=>({connect(){},disconnect(){this.disconnected=true}})
  const ctx={currentTime:0,sampleRate:48000,destination:node(),baseLatency:.03,outputLatency:.02,
    createChannelSplitter:node,createChannelMerger:node,
    createGain(){
      const gain={...node(),gain:{}}
      gains.push(gain)
      return gain
    },
    createBuffer(channels,frames,hz){
      const data=Array.from({length:channels},()=>new Float32Array(frames))
      return {duration:frames/hz,data,copyToChannel(source,i){data[i].set(source)}}
    },
    createBufferSource(){
      return {...node(),playbackRate:{},start(when,offset){sources.push(Object.assign(this,{when,offset}))},
        stop(){this.stopped=true}}
    }}
  const audio=webAudio(ctx,()=>{throw Error('No file should be read')},()=>{})
  return {ctx,sources,gains,audio}
}

test('generator capacity, whole-buffer rejection, ring wrap, and history across manual mixes',()=>{
  const g=new AudioStreamGenerator()
  assert.equal(g.mix_rate_mode,2)
  const first=g.instantiate_playback()
  assert.equal(first.get_frames_available(),32767)
  g.mix_rate=44100
  g.buffer_length=.004
  const p=g.instantiate_playback()
  assert.ok(p instanceof AudioStreamGeneratorPlayback)
  assert.equal(p.get_frames_available(),255)
  const block=Array.from({length:255},(_,i)=>new Vector2((i+1)/512,-(i+1)/512))
  assert.equal(p.push_buffer(block),true)
  assert.ok(!p.can_push_buffer(1)&&!p.push_frame(pulse))
  assert.equal(p.push_buffer([]),true)
  p.start()
  p.clear_buffer()
  assert.equal(p.get_frames_available(),0)
  const lead=p.mix_audio(1,128)
  assert.equal(packedType(lead),35)
  assert.ok(lead.every(v=>v.x===0&&v.y===0))
  assert.equal(p.get_frames_available(),128)
  assert.equal(p.push_buffer(block.slice(0,129)),false)
  assert.equal(p.get_frames_available(),128)
  assert.equal(p.push_buffer(block.slice(0,128)),true)
  assert.equal(p.get_frames_available(),0)
  const data=p.mix_audio(1,390)
  assert.deepEqual(data.slice(2,257),block)
  assert.deepEqual(data.slice(257,385),block.slice(0,128))
  assert.equal(p.get_skips(),2,'one partial refill and one empty refill')
  assert.equal(p.get_frames_available(),255)
  p.stop();p.clear_buffer()
  assert.equal(p.get_skips(),2)
  assert.equal(p.get_playback_position(),0)
  p.start()
  assert.equal(p.get_skips(),0)
  assert.equal(first.get_frames_available(),32767)
  assert.throws(()=>{g.mix_rate_mode=3},RangeError)
  assert.throws(()=>{g.buffer_length=Infinity},RangeError)
})

test('generator fractional resampling, output-rate selection and split calls preserve the same PCM',()=>{
  const g=new AudioStreamGenerator({mode:2,rate:24000,seconds:.02,panning:.5},'',{sampleRate:48000})
  const p=g.instantiate_playback(),q=g.instantiate_playback()
  for(const b of [p,q]){
    b.start()
    assert.ok(b.push_frame(pulse))
  }
  const once=p.mix_audio(1,521)
  const split=[...q.mix_audio(.5,0),...q.mix_audio(1,253),...q.mix_audio(1,268)]
  assert.deepEqual(once,split)
  close(once[260].x,.5)
  close(once[261].x,.28125)
  close(once[260].y,-.25)
  close(p.get_playback_position(),256/24000)
  g.mix_rate_mode=0
  assert.equal(g.instantiate_playback().get_frames_available(),1023)
  assert.equal(g.duplicate().instantiate_playback().get_frames_available(),1023)
})

test('Web Audio batches signed stereo data and tracks device time independently of frame time',async()=>{
  const {ctx,sources,gains,audio}=device()
  const g=new AudioStreamGenerator()
  g.mix_rate_mode=0
  g.buffer_length=.01
  const {game,player,server,playback:p}=mount(g,audio)
  assert.equal(server.get_mix_rate(),48000)
  close(server.get_output_latency(),.05)
  assert.equal(p.get_frames_available(),511)
  assert.ok(p.is_playing())
  for(let i=0;i<256;i++)assert.ok(p.push_frame(i?new Vector2():pulse))
  await Promise.resolve()
  assert.equal(sources.length,1)
  close(sources[0].when,130/48000)
  assert.deepEqual(sources[0].buffer.data.map(channel=>channel[0]),[.5,-.25])
  game.frame(.2)
  assert.equal(p.get_frames_available(),255)
  const stale=sources[0].onended
  ctx.currentTime=192/48000
  assert.equal(p.get_frames_available(),383)
  close(p.get_playback_position(),128/48000)
  player.pitch_scale=2
  stale()
  assert.equal(sources.length,2)
  assert.equal(sources.at(-1).playbackRate.value,2)
  close(sources.at(-1).offset,62/48000)
  server.set_bus_mute(0,true)
  assert.equal(gains[0].gain.value,0)
  player.stream_paused=true
  assert.ok(sources.at(-1).stopped)
  assert.ok(p.is_playing())
  ctx.currentTime+=1
  audio.suspend();audio.resume()
  assert.equal(sources.length,2,'host resume cannot undo a player pause')
  assert.equal(p.get_frames_available(),383)
  player.stream_paused=false
  close(sources.at(-1).offset,62/48000)
  server.set_bus_mute(0,false)
  assert.equal(gains[0].gain.value,1)
  ctx.currentTime+=192/48000
  assert.equal(p.get_frames_available(),511)
  assert.equal(p.get_skips(),2)
  assert.ok(p.push_frame(pulse))
  await Promise.resolve()
  close(sources.at(-1).when,ctx.currentTime+66/96000)
  player.stop()
  assert.ok(!p.is_playing()&&gains[0].disconnected)
  assert.ok(p.push_frame(pulse))
  p.clear_buffer()
  assert.equal(p.get_frames_available(),511)
  audio.dispose()
  assert.throws(()=>audio.stream({}),/disposed/)
})

test('2D generators buffer before the physics step and honor panning, pause, stop and disposal',async()=>{
  const {audio,ctx,sources,gains}=device()
  const g=new AudioStreamGenerator()
  const {game,player,playback:p}=mount(g,audio,AudioStreamPlayer2D)
  assert.ok(p.push_buffer([pulse,pulse]))
  assert.equal(sources.length,0)
  game.frame(1/60)
  assert.equal(sources.length,1)
  assert.deepEqual(gains.map(x=>x.gain.value),[.5,.5])
  player.position=new Vector2(100,25)
  game.frame(1/60)
  close(gains[0].gain.value,.5*.975*.75)
  close(gains[1].gain.value,.5*.975*1.25)
  game.tree.paused=true
  ctx.currentTime=20
  game.tree.paused=false
  assert.equal(p.get_skips(),0)
  assert.throws(()=>p.mix_audio(1,3),/instantiate_playback/)
  const count=sources.length
  p.push_frame(pulse)
  player.stop()
  await Promise.resolve()
  assert.equal(sources.length,count)
  assert.ok(sources.every(s=>s.stopped))
  audio.dispose()
})

test('polyphonic slot IDs, deferred stops, bus choice, stale callbacks and paused commands',()=>{
  const {audio,voices}=fake(),pool=new AudioStreamPolyphonic(2)
  const {player,playback:p,game,server}=mount(pool,audio)
  assert.ok(p instanceof AudioStreamPlaybackPolyphonic)
  const a=p.play_stream(sample('a'),.12,-6,.75)
  const b=p.play_stream(sample('b'),0,0,1,2,'Effects')
  assert.deepEqual([a,b,p.play_stream(sample('overflow'))],[1,4294967298,-1])
  close(voices[0].offset,.12)
  close(voices[0].pitch,.75)
  close(voices[1].gain,10**(-6/20))
  server.set_bus_mute(1,true)
  assert.equal(voices[1].gain,0)
  p.set_stream_volume(a,-12)
  p.set_stream_pitch_scale(a,1.25)
  player.pitch_scale=1.5
  close(voices[0].gain,10**(-12/20))
  close(voices[0].pitch,1.875)
  p.stop_stream(a)
  assert.ok(p.is_stream_playing(a))
  game.frame(1/60)
  assert.ok(voices[0].stopped&&!p.is_stream_playing(a))
  game.tree.paused=true
  const c=p.play_stream(sample('c'))
  assert.equal(c,3)
  assert.equal(voices.length,2)
  game.tree.paused=false
  p.stop_stream(a)
  voices[0].ended();voices[1].ended()
  game.frame(1/60)
  assert.ok(p.is_stream_playing(c)&&p.is_stream_playing(b))
  for(const v of voices.slice(2))v.ended()
  assert.ok(!p.is_stream_playing(b)&&!p.is_stream_playing(c))
  assert.ok(player.playing&&p.is_playing())
  player.stop()
  assert.ok(!p.is_playing())
  pool.polyphony=0
  assert.equal(pool.instantiate_playback().play_stream(sample('x')),-1)
  assert.throws(()=>{pool.polyphony=129},RangeError)
})

test('random playback avoids resource repeats and preserves choices, pitch and volume across pause',()=>{
  const {audio,voices}=fake()
  const a=sample('a'),b=sample('b',2),r=new AudioStreamRandomizer()
  r.add_stream(-1,a)
  r.add_stream(-1,a,4)
  r.add_stream(-1,null,10)
  r.add_stream(-1,b,2)
  r.random_pitch=1.5
  r.random_volume_offset_db=3
  const {player}=mount(r,audio)
  for(let i=0;i<12;i++){
    const prior=voices.at(-1)
    assert.ok(prior.pitch>=1/1.5&&prior.pitch<=1.5)
    assert.ok(prior.gain>=10**(-3/20)&&prior.gain<=10**(3/20))
    prior.offset=.3
    player.stream_paused=true
    player.stream_paused=false
    const resumed=voices.at(-1)
    for(const key of ['asset','gain','pitch','offset'])assert.equal(resumed[key],prior[key])
    player.play()
    assert.notEqual(voices.at(-1).asset,prior.asset)
  }
  r.set_stream_probability_weight(3,0)
  player.play()
  assert.equal(voices.at(-1).asset,'a')
  r.playback_mode=AudioStreamRandomizer.PLAYBACK_SEQUENTIAL
  player.play()
  assert.equal(voices.at(-1).asset,'b')
  assert.equal(r.get_length(),2)
  const copy=r.duplicate()
  copy.remove_stream(3)
  assert.equal(r.streams_count,4)
  assert.equal(copy.get_stream(0),a)
  r.streams_count=0
  player.play()
  assert.equal(player.playing,false)
  const silent=r.instantiate_playback()
  silent.start()
  const block=silent.mix_audio(1,16)
  assert.equal(block.length,16)
  assert.ok(!silent.is_playing()&&block.every(v=>v.x===0&&v.y===0))
})

test('synchronized playback emits one completion, follows layer gain edits and resumes independent offsets',()=>{
  const {audio,voices}=fake()
  const group=new AudioStreamSynchronized()
  group.stream_count=3
  group.set_sync_stream(0,sample('a'))
  group.set_sync_stream(2,sample('b',2))
  const {player,game,playback:p}=mount(group,audio)
  let done=0
  player.finished.connect(()=>done++)
  assert.equal(group.get_length(),2)
  assert.ok(voices.every(v=>v.synchronized))
  group.set_sync_stream_volume(0,-9)
  close(voices[0].gain,10**(-9/20))
  voices[0].offset=.2;voices[1].offset=.8
  close(p.get_playback_position(),.8)
  player.stream_paused=true
  player.stream_paused=false
  assert.deepEqual(voices.slice(-2).map(v=>v.offset),[.2,.8])
  voices[2].ended()
  game.frame(1/60)
  assert.equal(done,0)
  voices[3].ended()
  game.frame(1/60)
  assert.equal(done,1)
  assert.equal(group._listeners.size,0)
  player.play()
  group.set_sync_stream(0,null)
  game.frame(1/60)
  assert.equal(done,2)
  assert.ok(voices.slice(-2).every(v=>v.stopped))
})

test('an imported clip exposes a controllable playback and manual readout without starting a device',()=>{
  const {audio,voices}=fake()
  const data=new Float32Array(900)
  data[0]=.25
  audio.channels=()=>({rate:48000,left:data,right:data})
  const stream=sample('sample',1,audio)
  const manual=stream.instantiate_playback()
  manual.start()
  assert.ok(manual.is_playing())
  const frames=manual.mix_audio(1,16)
  assert.equal(frames[2].x,.25)
  assert.equal(voices.length,0)
  manual.stop()
  assert.ok(!manual.is_playing())
  const {player,playback:p,game}=mount(stream,audio)
  assert.ok(p.is_playing())
  p.seek(.1)
  close(voices[1].offset,.1)
  assert.ok(voices[0].stopped)
  voices[0].ended()
  assert.ok(player.playing)
  p.stop()
  game.frame(1/60)
  assert.ok(!player.has_stream_playback()&&!p.is_playing()&&voices[1].stopped)
})

test('short WAV playbacks drain their primed block even after the internal read cursor reaches EOF',()=>{
  for(const size of [4,128,130,180,256,300]){
    const data=new Float32Array(size)
    data[0]=.5
    const manual=sample('pulse',size/44100,{
      channels:()=>({rate:44100,left:data,right:data})
    }).instantiate_playback()
    manual.start()
    assert.equal(manual.is_playing(),size>=128)
    const output=[1,3,120,4,4,120,4,128].flatMap(n=>manual.mix_audio(1,n))
    const complete=Math.floor(size/128)*128,partial=size%128
    assert.equal(output.length,Math.max(128,complete+Math.max(0,partial-4)))
    assert.equal(output[2].x,.5)
    assert.equal(manual.mix_audio(1,256).length,0)
    close(manual.get_playback_position(),size/44100)
  }
})

test('nested resource edits reject direct and indirect cycles before mutating the group',()=>{
  const palette=new AudioStreamRandomizer(),layers=new AudioStreamSynchronized()
  layers.stream_count=1
  layers.set_sync_stream(0,palette)
  assert.throws(()=>palette.add_stream(-1,layers),/Recursive/)
  assert.equal(palette.streams_count,0)
  assert.throws(()=>layers.set_sync_stream(0,layers),/Recursive/)
  assert.equal(layers.get_sync_stream(0),palette)
  palette.add_stream(-1,sample('tap'))
  assert.throws(()=>palette.set_stream(0,layers),/Recursive/)
  assert.equal(layers.get_length(),0)
})

test('manual interactive playback uses decoded PCM and consumes a clip switch on the next mix',()=>{
  const {audio,voices}=fake()
  audio.channels=asset=>{
    const signal=new Float32Array(512)
    signal[0]=asset==='left'?.5:-.25
    return {rate:48000,left:signal,right:signal}
  }
  const transitions=[{from:0,to:1,when:0,seek:1,fade:0,beats:0,hold:false}]
  const clips=['left','right'].map(name=>({name,stream:sample(name,512/48000,audio),advance:0,next:0}))
  const p=new AudioStreamInteractive({initial:0,panning:.5,transitions},clips).instantiate_playback()
  p.start()
  assert.equal(p.get_current_clip_index(),0)
  assert.equal(p.mix_audio(.5,16)[2].x,.5)
  p.switch_to_clip_by_name('right')
  assert.equal(p.get_current_clip_index(),0)
  assert.equal(p.mix_audio(2,16)[2].y,-.25)
  assert.equal(p.get_current_clip_index(),1)
  assert.equal(p.mix_audio(1,512).length,512)
  assert.equal(p.get_current_clip_index(),-1)
  assert.ok(!p.is_playing())
  p.start()
  p.stop()
  assert.equal(p.get_current_clip_index(),-1)
  assert.equal(voices.length,0)
})

test('loop counters follow the stream format and sparse synchronized copies retain all slots',()=>{
  const data=new Float32Array(128)
  data[0]=.5
  const source={sampleRate:44100,channels:()=>({rate:44100,left:data,right:data})}
  const common={asset:'pulse',duration:128/44100,rate:44100,panning:.5}
  const wav=new AudioStreamWAV({...common,stereo:false,format:1,loop:1,begin:0,end:128},'',source)
  const compressed=new AudioStreamMP3({...common,loop:true,offset:0,bpm:0,beats:0,bar:4},'',source)
  const group=new AudioStreamSynchronized()
  group.stream_count=4
  group.set_sync_stream(1,compressed)
  const copy=group.duplicate()
  group.set_sync_stream(2,wav)
  assert.equal(copy.stream_count,4)
  assert.equal(copy.get_sync_stream(2),null)
  for(const [stream,loops] of [[wav,0],[compressed,2],[copy,2],[group,0]]){
    const p=stream.instantiate_playback()
    p.start()
    const frames=p.mix_audio(1,256)
    assert.equal(frames[2].x,frames[130].x)
    assert.equal(p.get_loop_count(),loops)
    p.stop()
  }
})
