// Drive the exported, minified ESM entry. The device spy reports its own
// clock, so position checks cannot accidentally pass using game time.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [entry,reference]=process.argv.slice(2)
const {createGame,data,Vector3}=await import(pathToFileURL(entry))
const [trace,stages]=JSON.parse(readFileSync(reference,'utf8'))
const close=(a,b,tolerance=1e-6,at='')=>assert.ok(Math.abs(a-b)<=tolerance,at+' '+a+' != '+b)
function compare(got,expected,label){
  assert.equal(got.length,expected.length,label)
  for(const [i,value] of expected.entries()){
    const field=label+'['+i+']'
    if(typeof value==='number')close(got[i],value,1e-6,field)
    else assert.equal(got[i],value,field)
  }
}
const voices=[]
const device={play(file,options,end){
  const voice={...options,file,end,stopped:false,at:options.offset,
    position(){return this.at},mix(gain,pan,pitch){Object.assign(this,{gain,pan,pitch})},
    stop(){this.stopped=true}}
  voices.push(voice)
  return voice
}}
const game=createGame({audio:device}).startGame(),step=()=>game.step(1/60)
const scene=game.tree.current_scene,player=scene.speaker,flat=scene.get_node('Flat')
const bus=game.globals.AudioServer
for(let i=0;i<2;i++)compare(scene.trace[i],trace[i],'ready '+i)
assert.equal(player.stream,game.load(player.stream.resource_path))
assert.equal(flat.stream.asset,player.stream.asset)
assert.equal(voices.length,0)
game.step(.001)
assert.equal(voices.length,0)
for(const [i,[state,left,right]] of stages.entries()){
  scene.stage(i)
  step()
  compare(scene.capture_state(),state,'stage '+i)
  assert.equal(voices.length,1,'motion or bus edits restarted the source')
  const v=voices[0]
  assert.equal(v.file,data.catalog[player.stream.resource_path].file)
  assert.ok(v.loop&&v.spatial)
  close(v.offset,.03125)
  close(.25*v.gain*(1-v.pan),left,.0002,'L '+i)
  close(.25*v.gain*(1+v.pan),right,.0002,'R '+i)
}
voices[0].at=.07
player.stream_paused=true
compare(scene.capture_state(),trace[2],'paused')
assert.ok(voices[0].stopped)
player.seek(.01)
close(player.get_playback_position(),.07)
player.stream_paused=false
compare(scene.capture_state(),trace[3],'resumed')
close(voices[1].offset,.07)
voices[0].end()
step()
assert.ok(player.playing)
player.stop()
compare([player.playing,player.has_stream_playback(),player.get_playback_position(),scene.completions],trace[4],'stopped')
assert.ok(voices[1].stopped)
console.log('PASS minified module vs Godot 4.8, 18 stereo gain pairs, buses, transforms, listener, pause and pending calls')

player.stream=flat.stream
player.volume_linear=1
player.max_polyphony=2
player.play(.01);step();player.play(.02);step()
const first=voices[2],second=voices[3]
assert.ok(!first.stopped&&!second.stopped)
player.play(.03)
assert.ok(!first.stopped)
step()
assert.ok(first.stopped&&!second.stopped)
first.end();step()
assert.equal(scene.completions,1)
second.end();voices[4].end()
assert.equal(scene.completions,1)
step()
assert.equal(scene.completions,2)
assert.equal(player.has_stream_playback(),false)
player.play(.01);step()
const prior=voices.at(-1)
player.seek(.025)
assert.ok(prior.stopped)
prior.end()
step()
close(voices.at(-1).offset,.025)
bus.playback_speed_scale=1.25
player.pitch_scale=1.5
close(voices.at(-1).pitch,1.875)
bus.set_bus_mute(1,true)
assert.equal(voices.at(-1).gain,0)
assert.ok(player.playing)
bus.set_bus_mute(1,false)
assert.ok(voices.at(-1).gain>0)
const running=voices.at(-1)
running.at=.041
game.tree.paused=true
assert.ok(running.stopped&&player.stream_paused)
game.tree.paused=false
close(voices.at(-1).offset,.041)
const parent=player.get_parent(),detached=voices.at(-1)
detached.at=.05
parent.remove_child(player)
assert.ok(detached.stopped)
player.autoplay=false
parent.add_child(player)
close(voices.at(-1).offset,.05)
const removed=voices.at(-1)
player.queue_free();step()
assert.ok(removed.stopped)
removed.end();step()
assert.equal(scene.completions,2)
flat.play(.02)
const flatVoice=voices.at(-1)
assert.ok(!flatVoice.spatial&&!flatVoice.loop)
flat.stream=null
assert.ok(flatVoice.stopped)
console.log('PASS polyphony, seek, stale completion, device clock, pause, detach/re-enter, destruction and shared samples')

const silent=createGame().startGame(),root=silent.tree.current_scene
assert.notEqual(root.speaker.stream,flat.stream)
assert.equal(silent.globals.AudioServer.playback_speed_scale,1)
const p=root.speaker
p.stop()
p.stream=root.get_node('Flat').stream
p.play()
silent.step(1/60)
close(p.get_playback_position(),0)
silent.step(.02)
close(p.get_playback_position(),.02)
p.stream_paused=true
silent.step(1)
close(p.get_playback_position(),.02)
p.stream_paused=false
p.pitch_scale=2
silent.step(.04)
assert.equal(root.completions,1)
assert.equal(p.playing,false)
const another=silent.makeNative('AudioListener3D')
root.add_child(another)
assert.ok(!another.is_current()&&root.ear.is_current())
another.make_current()
assert.ok(!root.ear.is_current())
another.free()
assert.ok(root.ear.is_current())
root.ear.position=new Vector3(10,0,0)
console.log('PASS deterministic module without an output device, session isolation and listener handoff')
