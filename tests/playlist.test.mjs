import test from 'node:test'
import assert from 'node:assert/strict'
import {AudioStreamPlaylist,AudioStreamPlaybackPlaylist,AudioListener2D,AudioStreamWAV,
  AudioStreamOggVorbis,AudioStreamPlayer,AudioStreamPlayer2D,Game,Node,Window,SubViewport,
  Viewport2D,Vector2,Vector2i} from '@gdmini/engine2d'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,[a,b])
const sample=(asset,duration=1)=>new AudioStreamWAV({asset,duration,rate:44100,stereo:false,
  format:1,loop:0,begin:0,end:0,panning:.5})
const beat=new AudioStreamOggVorbis({asset:'beat',duration:3,rate:44100,loop:false,
  offset:0,bpm:120,beats:2,bar:4,panning:.5})
function device(){
  const voices=[]
  let time=0
  return {voices,sampleRate:44100,audioTime:()=>time,advance(t){time+=t},
    play(asset,options,ended){
      const voice={...options,asset,ended,stopped:false,start:time,
        position(){return this.offset+(time-this.start)*this.pitch},
        mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
        stop(){this.stopped=true},
        pause(){this.stop();return this.position()}}
      voices.push(voice)
      return voice
    }}
}

test('playlist slots persist through resizing, use beat lengths and reject cycles',()=>{
  const list=new AudioStreamPlaylist(),outer=new AudioStreamPlaylist()
  list.stream_63=beat
  list.stream_count=65
  assert.equal(list.stream_count,0)
  list.stream_count=64
  assert.equal(list.get_length(),1)
  assert.equal(list.get_bpm(),120)
  list.stream_count=1
  assert.equal(list.get_length(),0)
  outer.set_list_stream(0,list)
  list.stream_0=outer
  assert.equal(list.stream_0,null)
  list.set_list_stream(0,list)
  list.stream_count=64
  assert.equal(list.duplicate().stream_63,beat)
  list.stream_count=1
  const empty=list.instantiate_playback()
  empty.start()
  assert.equal(empty.is_playing(),false)
})

test('playlist mixes the old tail with the new track at full gain, as in Godot 4.8',()=>{
  const list=new AudioStreamPlaylist(undefined,[sample('a',8/44100),sample('b',16/44100)],'',undefined,{
    sampleRate:44100,channels(key){
      const data=new Float32Array(key==='a'?8:16).fill((key==='a'?8192:-16384)/32767)
      return {left:data,right:data,rate:44100}
    }})
  list.loop=false
  list.fade_time=4/44100
  const pb=list.instantiate_playback()
  pb.start()
  const frames=pb.mix_audio(1,12)
  const expected=[0,0,8192,8192,8192,8192,8192,8192,6144,-12288,-16384,-16384]
  expected.forEach((value,i)=>close(frames[i].x,value/32767))
})

test('live playlist preserves gain and both playheads across pause, seek and invalidation',()=>{
  const audio=device(),root=new Node(),player=new AudioStreamPlayer()
  const list=player.stream=new AudioStreamPlaylist(undefined,[beat,null,sample('last')])
  list.fade_time=.25
  list.loop=false
  root.add_child(player)
  const game=new Game(root,60,{audio}),advance=t=>{audio.advance(t);game.frame(1/60)}
  let finished=0
  player.finished.connect(()=>finished++)
  player.pitch_scale=2
  player.play()
  assert.ok(player.get_stream_playback() instanceof AudioStreamPlaybackPlaylist)
  advance(1.125)
  const [prior,current]=audio.voices
  assert.equal(current.asset,'last')
  close(current.offset,.125)
  close(prior.gain,.5)
  close(prior.pitch,1)
  player.volume_linear=.4
  close(current.gain,.4)
  close(prior.gain,.2)
  player.stream_paused=true
  assert.ok(prior.stopped&&current.stopped)
  advance(5)
  player.stream_paused=false
  prior.ended()
  current.ended()
  const [resumed,tail]=audio.voices.slice(-2)
  close(resumed.offset,.125)
  close(tail.offset,1.125)
  advance(.25)
  assert.ok(tail.stopped&&!resumed.stopped)
  advance(.65)
  advance(1)
  assert.equal(finished,1)
  assert.equal(player.playing,false)
  list.loop=true
  player.play(1.5)
  const pb=player.get_stream_playback()
  advance(.75)
  assert.equal(pb.get_loop_count(),1)
  pb.seek(1.125)
  close(audio.voices.at(-1).offset,.125)
  list.set_list_stream(0,beat)
  advance(.1)
  assert.equal(player.playing,false)
  assert.equal(finished,2)
})

test('2D listeners use global rotation, canvas scale and per-channel viewport maxima',()=>{
  const audio=device(),view=new Viewport2D(100,100),root=new Window(view),child=new SubViewport()
  const left=new AudioListener2D(),right=new AudioListener2D(),player=new AudioStreamPlayer2D()
  child.size=new Vector2i(100,100)
  left.position=new Vector2(20,50)
  right.position=new Vector2(120,50)
  left.current=right.current=true
  player.stream=sample('point')
  player.position=new Vector2(70,50)
  player.max_distance=100
  root.add_child(left)
  root.add_child(child)
  child.add_child(right)
  root.add_child(player)
  const game=new Game(root,60,{audio,viewport:view})
  function check(gain,pan){
    game.frame(1/60)
    close(audio.voices[0].gain,gain)
    close(audio.voices[0].pan,pan)
  }
  player.play()
  check(.25,.25)
  left.rotation=Math.PI/2
  check(.25,0)
  left.rotation=0
  view.camera={viewMatrix:()=>[2,0,0,2,0,0],force_update_scroll(){}}
  check(.25,.5)
  view.camera=null
  child.audio_listener_enable_2d=true
  check(.3125,0)
  root.set_as_audio_listener_2d(false)
  check(.25,-.25)
  root.remove_child(child)
  check(0,0)
  root.add_child(child)
  check(.25,-.25)
})
