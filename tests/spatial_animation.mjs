import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Color,Quaternion,Vector2,Vector3} from '../dist/value.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {Basis,Transform3D,qdot} from '../dist/spatial/math.js'
import {Dictionary,arrayType} from '../dist/spatial/containers.js'

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
const game=new SpatialGame({
  project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},lineage:{},
  textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}
},{classes:[],bind:()=>[]}).startGame()
const make=name=>game.makeNative(name)
const root=game.tree.current_scene
const makeChild=(type,name)=>{
  const n=make(type)
  n.name=name;root.add_child(n)
  return n
}
const near=(a,b,eps=.00002,label='number')=>assert.ok(Math.abs(a-b)<eps,label+' '+a+' != '+b)
const check=(a,b,label='trace')=>{
  if(Array.isArray(b)){
    assert.ok(Array.isArray(a),label)
    assert.equal(a.length,b.length,label)
    for(let i=0;i<b.length;i++)check(a[i],b[i],label+'/'+i)
  }else if(typeof b==='number')near(a,b,.0001,label)
  else assert.equal(a,b,label)
}
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const nearV=(a,b)=>check([a.x,a.y,a.z],[b.x,b.y,b.z])
const nearB=(a,b)=>{for(const k of ['x','y','z'])nearV(a[k],b[k])}
const actor=makeChild('Node3D','Actor'),player=makeChild('AnimationPlayer','Player')
const quat=(axis,angle)=>game.make('Quaternion',axis,angle)
for(const angles of [v(.4,-.7,.3),v(.3,.5,Math.PI),v(Math.PI/2,.53,.4),v(0,0,0)]){
  for(let i=0;i<6;i++){
    const basis=Basis.from_euler(angles,i),q=basis.get_rotation_quaternion()
    nearB(Basis.fromQuaternion(q),basis)
    nearB(Basis.from_euler(basis.get_euler(i),i),basis)
    actor.rotation_order=i
    actor.quaternion=q;actor.scale=v(2,3,4)
    nearV(actor.scale,v(2,3,4))
    nearB(actor.basis,basis.compose(Basis.from_scale(v(2,3,4))))
    near(Math.abs(qdot(actor.get_quaternion(),q)),1)
  }
}
actor.transform=new Transform3D()
const turn=quat(v(0,1,0),Math.PI/2)
nearV(game.binary('*',turn,v(0,0,1)),v(1,0,0))
nearV(game.binary('*',v(1,0,0),turn),v(0,0,1))
nearB(Basis.fromQuaternion(game.binary('*',turn,game.call(turn,'inverse'))),new Basis())
const opposite=new Quaternion(0,-turn.y,0,-turn.w)
near(Math.abs(qdot(game.call(turn,'slerp',opposite,.5),turn)),1)

const lib=make('AnimationLibrary'),clip=make('Animation')
assert.equal(player.add_animation_library('motion',lib),0)
assert.equal(lib.add_animation('jump',clip),0)
assert.equal(player.find_animation(clip),'motion/jump')
assert.equal(player.find_animation_library(clip),'motion')
const changes=[]
lib.animation_changed.connect(n=>changes.push(n))
const pos=clip.add_track(1)
clip.track_set_path(pos,'Actor')
clip.position_track_insert_key(pos,1,v(5))
clip.position_track_insert_key(pos,0,v(1))
assert.equal(clip.track_find_key(pos,.49),0)
assert.equal(clip.track_find_key(pos,.49,0,false,true),1)
assert.equal(clip.track_find_key(pos,.49,1),-1)
assert.equal(clip.track_find_key(pos,1,2),1)
nearV(clip.position_track_interpolate(pos,.25),v(2))
clip.track_set_key_transition(pos,0,2)
nearV(clip.position_track_interpolate(pos,.25),v(1.25))
clip.track_set_key_transition(pos,0,1)
clip.track_set_interpolation_type(pos,2)
nearV(clip.position_track_interpolate(pos,.25),v(1.625))
clip.track_set_interpolation_type(pos,1)
assert.equal(changes.at(-1),'jump')
clip.add_marker('end',.9);clip.add_marker('begin',.1)
assert.equal(clip.get_next_marker(.1),'end')
assert.equal(clip.get_prev_marker(.1),'begin')
assert.deepEqual([...clip.get_marker_names()],['begin','end'])
assert.equal(arrayType(clip.get_marker_names()),'PackedStringArray')
const bez=clip.add_track(6)
clip.track_set_path(bez,'Actor:position:y')
clip.bezier_track_insert_key(bez,0,0,new Vector2(),new Vector2(.5,1))
clip.bezier_track_insert_key(bez,1,0,new Vector2(-.5,1))
near(clip.bezier_track_interpolate(bez,.5),.75)
const copy=clip.duplicate(true)
copy.bezier_track_set_key_out_handle(bez,0,new Vector2(.5,2))
assert.equal(clip.bezier_track_get_key_out_handle(bez,0).y,1)
copy.track_set_key_time(0,0,.2)
assert.equal(clip.track_get_key_time(0,0),0)

const log=[]
root.record=(name)=>log.push(name)
const evt=clip.add_track(5)
clip.track_set_path(evt,'.')
for(const time of [0,.25,.75])clip.track_insert_key(evt,time,new Dictionary(['method','record','args',[time]]))
player.animation_started.connect(n=>log.push('start '+n))
player.animation_finished.connect(n=>log.push('end '+n))
player.play('motion/jump')
player.advance(.5)
nearV(actor.position,v(3,.75,0))
assert.deepEqual(log,['start motion/jump'])
player.pause();game.step(1/60)
assert.deepEqual(log,['start motion/jump',0,.25])
player.set_callback_mode_method(1)
player.play()
player.advance(.5)
assert.deepEqual(log.slice(-3),['start motion/jump',.75,'end motion/jump'])
assert.equal(player.current_animation,'')
assert.equal(player.get_assigned_animation(),'motion/jump')
player.play_backwards()
player.advance(.2)
near(player.current_animation_position,.8)
player.stop(true)
near(actor.position.x,4.2)
player.play_section_with_markers('motion/jump','begin','end')
assert.equal(player.has_section(),true)
near(player.current_animation_position,.1)
player.advance(1)
near(player.current_animation_position,.9)
player.stop()
near(actor.position.x,1.4)
clip.loop_mode=1
player.callback_mode_process=1
player.play('motion/jump')
player.advance(.9)
game.step(.2)
near(player.current_animation_position,.1)
assert.deepEqual(log.slice(-2),[.75,0])
player.callback_mode_process=0
game.step(1/60)
near(player.current_animation_position,.1+1/60)
player.callback_mode_process=2
game.step(.0625)
near(player.current_animation_position,.1+1/60)
player.stop(true)
clip.loop_mode=2
player.play('motion/jump')
player.advance(1.1)
near(player.current_animation_position,.9)
assert.equal(player.get_playing_speed(),-1)
player.advance(.4)
near(player.current_animation_position,.5)
player.stop(true)
lib.rename_animation('jump','hop')
assert.equal(player.has_animation('motion/jump'),false)
assert.equal(player.has_animation('motion/hop'),true)
player.rename_animation_library('motion','moves')
assert.deepEqual(player.get_animation_list(),['moves/hop'])

const mesh=makeChild('MeshInstance3D','Ball')
mesh.material_override=make('StandardMaterial3D')
const paint=make('Animation')
const key=paint.add_track(0)
paint.track_set_path(key,'Ball:material_override:albedo_color')
paint.track_insert_key(key,0,new Color(1,0,0))
paint.track_insert_key(key,1,new Color(0,0,1))
lib.add_animation('paint',paint)
player.play('moves/paint')
player.advance(.25)
near(mesh.material_override.albedo_color.r,.75)
mesh.material_override=make('StandardMaterial3D')
player.advance(.5)
near(mesh.material_override.albedo_color.b,.75)
player.stop(true)
paint.value_track_set_update_mode(key,2)
player.play_with_capture('moves/paint',.5)
player.advance(.25)
near(mesh.material_override.albedo_color.r,.5)
player.stop(true)
assert.ok(root.get_node('Ball')===mesh)
console.log('PASS 3D quaternion, clip editing, playback, looping, markers, events and property tracks')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const expected=JSON.parse(readFileSync(process.argv[3],'utf8'))
  const exported=createGame().startGame()
  const lab=exported.tree.current_scene
  assert.equal(lab.trace.length,expected.length)
  expected.forEach((row,i)=>check(lab.trace[i],row,String(row[0])))
  console.log('PASS 4.8 AnimationPlayer stock and exported GDScript trace,',expected.length,'checkpoints')
}
