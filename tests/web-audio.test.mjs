import test from 'node:test'
import assert from 'node:assert/strict'
import {AudioServer,AudioStreamPlayer,AudioStreamPlayer2D,AudioStreamWAV,AudioStreamInteractive,
  db_to_linear,linear_to_db,Game,Node,Vector2,Viewport2D} from '@gdmini/engine2d'

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,[a,b])
const sample=()=>new AudioStreamWAV({asset:'clip',duration:4,rate:48000,stereo:false,
  format:1,loop:0,begin:0,end:0,panning:.5})
const layout=()=>[{name:'Master',db:-3},{name:'FX',send:'Master',db:-6},
  {name:'UI',send:'FX',db:-2},{name:'Music',mute:true}]

function setup(Kind=AudioStreamPlayer,stream=sample()){
  const voices=[]
  const audio={play(asset,options,ended){
    const voice={asset,...options,ended,stopped:false,
      position(){return this.offset},
      mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
      stop(){this.stopped=true}}
    voices.push(voice)
    return voice
  }}
  const server=new AudioServer(layout())
  const root=new Node(),player=new Kind()
  player.stream=stream
  player.bus='UI'
  player.volume_db=-1
  if(player instanceof AudioStreamPlayer2D)player.position=new Vector2(64,32)
  root.add_child(player)
  const game=new Game(root,60,{audio,audioServer:server,viewport:new Viewport2D(128,64)})
  return {server,game,root,player,voices}
}

test('the existing voice follows chained gains, mutes and rerouting, with no restart',()=>{
  const {server,player,voices}=setup()
  player.play(.3)
  const [voice]=voices
  close(voice.gain,db_to_linear(-12))
  server.set_bus_mute(1,true)
  assert.equal(voice.gain,0)
  assert.equal(player.playing,true)
  server.set_bus_send(2,'missing')
  close(voice.gain,db_to_linear(-6))
  server.set_bus_send(2,'UI')
  close(voice.gain,db_to_linear(-6))
  server.set_bus_send(2,'Music')
  close(voice.gain,db_to_linear(-6))
  server.set_bus_send(2,'FX')
  server.set_bus_mute(1,false)
  server.set_bus_volume_linear(0,.5)
  server.set_bus_volume_linear(1,.25)
  close(voice.gain,.125*db_to_linear(-3))
  player.bus='Music'
  assert.equal(voice.gain,0)
  server.set_bus_mute(3,false)
  close(voice.gain,.5*db_to_linear(-1))
  server.set_bus_solo(1,true)
  assert.equal(voice.gain,0)
  player.bus='FX'
  close(voice.gain,.125*db_to_linear(-1))
  server.set_bus_solo(1,false)
  player.pitch_scale=.75
  server.playback_speed_scale=2
  close(voice.pitch,1.5)
  assert.equal(voice.offset,.3)
  assert.equal(voices.length,1)
  server.set_bus_volume_linear(0,0)
  assert.equal(server.get_bus_volume_db(0),-Infinity)
  assert.equal(voice.gain,0)
  assert.equal(linear_to_db(0),-Infinity)
  close(db_to_linear(linear_to_db(.123)),.123)
})

test('2D starts in physics, changes gain live and ignores stale callbacks after pause',()=>{
  const {server,game,player,voices}=setup(AudioStreamPlayer2D)
  let finished=0
  player.finished.connect(()=>finished++)
  player.play()
  assert.equal(voices.length,0)
  game.frame(1/60)
  const [voice]=voices
  close(voice.gain,.5*db_to_linear(-12))
  server.set_bus_mute(0,true)
  assert.equal(voice.gain,0)
  voice.offset=.8
  game.tree.paused=true
  assert.equal(voice.stopped,true)
  assert.equal(player.stream_paused,true)
  server.set_bus_mute(0,false)
  server.set_bus_volume_db(1,-9)
  server.playback_speed_scale=1.25
  game.tree.paused=false
  const resumed=voices[1]
  close(resumed.offset,.8)
  close(resumed.gain,.5*db_to_linear(-15))
  close(resumed.pitch,1.25)
  voice.ended()
  game.frame(1/60)
  assert.equal(finished,0)
  resumed.ended()
  game.frame(1/60)
  assert.equal(finished,1)
})

test('mode inheritance, always-process voices and manual pauses use independent playback cursors',()=>{
  const {server,root,game,player,voices}=setup()
  player.max_polyphony=2
  player.play(.2)
  player.play(.7)
  root.process_mode=4
  assert.ok(voices.every(v=>v.stopped))
  assert.ok(player.stream_paused)
  game.tree.paused=true
  root.process_mode=3
  assert.deepEqual(voices.slice(-2).map(v=>v.offset),[.2,.7])
  assert.equal(player.stream_paused,false)
  game.tree.paused=false
  assert.equal(voices.length,4)
  player.stream_paused=true
  const elsewhere=new Node()
  root.add_child(elsewhere)
  elsewhere.process_mode=2
  assert.equal(player.stream_paused,true)
  player.stream_paused=false
  root.remove_child(player)
  const prior=voices.at(-1)
  server.set_bus_mute(0,true)
  assert.notEqual(prior.gain,0)
  assert.ok(prior.stopped)
  root.add_child(player)
  assert.equal(voices.at(-1).gain,0)
  player.stop()
  root.process_mode=1
  game.tree.paused=true
  const before=voices.length
  player.play(1.1)
  assert.equal(voices.length,before)
  assert.equal(player.stream_paused,true)
  game.tree.paused=false
  close(voices.at(-1).offset,1.1)
})

test('layout edits preserve master, enforce distinct names and isolate game instances',()=>{
  const config=layout(),server=new AudioServer(config),second=new AudioServer(config)
  const events=[]
  server.bus_layout_changed.connect(()=>events.push('layout'))
  server.bus_renamed.connect((...args)=>events.push(args))
  server.set_bus_name(0,'Other')
  server.remove_bus(0)
  server.add_bus(0)
  assert.equal(server.get_bus_name(0),'Master')
  assert.equal(server.get_bus_name(1),'New Bus')
  server.set_bus_name(1,'FX')
  assert.equal(server.get_bus_name(1),'FX 2')
  server.move_bus(1,-1)
  assert.equal(server.get_bus_name(4),'FX 2')
  server.bus_count=2
  assert.deepEqual(events,['layout',[1,'New Bus','FX 2'],'layout','layout'])
  assert.equal(server.get_bus_index('Music'),-1)
  assert.equal(second.get_bus_index('Music'),3)
  assert.equal(second.bus_count,4)
  assert.equal(config.length,4)
  assert.throws(()=>new AudioServer([{name:'Wrong'}]),RangeError)
  assert.throws(()=>{server.playback_speed_scale=0},RangeError)
  assert.throws(()=>{server.bus_count=0},RangeError)
})

test('interactive clips ignore local pitch and apply server rate and gain changes to their sample voices',()=>{
  const clips=new AudioStreamInteractive({initial:0,transitions:[],panning:.5},
    [{name:'A',stream:sample(),advance:0,next:0}])
  const {server,player,voices}=setup(AudioStreamPlayer,clips)
  player.pitch_scale=2
  player.play()
  assert.equal(voices.at(-1).pitch,1)
  server.playback_speed_scale=.75
  server.set_bus_mute(1,true)
  assert.equal(voices.at(-1).pitch,.75)
  assert.equal(voices.at(-1).gain,0)
  server.set_bus_mute(1,false)
  close(voices.at(-1).gain,db_to_linear(-12))
})
