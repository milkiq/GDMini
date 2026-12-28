import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import defines from '../build/defines.cjs'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {Vector2,Vector3} from '../dist/value.js'
import {AABB} from '../dist/space-math.js'

test('spatial visibility and target control have independent build switches',()=>{
  const home=fileURLToPath(new URL('../',import.meta.url))
  function flags(lineage,renderer='webgl3d'){
    const config=defines(home,{features:[],project:{},actions:{},scenes:{},lineage},'browser',renderer)
    return [config.GDMINI_SPATIAL_SCREEN,config.GDMINI_SPATIAL_SCREEN_ENABLER]
  }
  assert.deepEqual(flags({}),['false','false'])
  assert.deepEqual(flags({VisibleOnScreenNotifier3D:[]}),['true','false'])
  assert.deepEqual(flags({VisibleOnScreenEnabler3D:[]}),['true','true'])
  assert.deepEqual(flags({VisibleOnScreenEnabler3D:[]},'webgl2'),['false','false'])
})

function fixture(){
  const scene={nodes:[{name:'Room',path:'.',type:'Node3D',props:[]}],connections:[]}
  const game=new SpatialGame({
    project:{fps:60,entry:'scene',width:160,height:100},autoloads:[],scenes:{scene},lineage:{},
    textures:{},catalog:{},aliases:{},dataFiles:{}
  },{classes:[],bind:()=>[]}).startGame()
  const root=game.tree.current_scene
  const add=(kind,parent=root,name=kind)=>{
    const node=game.makeNative(kind)
    node.name=name
    parent.add_child(node)
    return node
  }
  const camera=add('Camera3D')
  camera.set_orthogonal(10,1,20)
  const frame=()=>game.step(1/60)
  return {game,root,camera,add,frame}
}

test('3D screen test uses six planes and the transformed world AABB',()=>{
  const {camera,add,frame}=fixture()
  const parent=add('Node3D'),sensor=add('VisibleOnScreenNotifier3D',parent)
  assert.deepEqual(sensor.get_aabb(),new AABB(new Vector3(-1,-1,-1),new Vector3(2,2,2)))
  const at=(x,y,z,visible)=>{
    sensor.position=new Vector3(x,y,z)
    frame()
    assert.equal(sensor.is_on_screen(),visible,[x,y,z].join(','))
  }
  at(8.5,0,-5,true)
  at(9,0,-5,false)
  at(0,5.5,-5,true)
  at(0,6,-5,false)
  at(0,0,0,false)
  at(0,0,-20.5,true)
  at(0,0,-21,false)
  at(0,0,8,false)
  parent.position=new Vector3(9.5,0,-6)
  parent.scale=new Vector3(-3,1,1)
  at(0,0,0,true)
  parent.rotation_degrees=new Vector3(0,0,90)
  at(0,0,0,false)
  sensor.set_aabb(new AABB(new Vector3(-10,-12,-1),new Vector3(20,24,2)))
  at(0,0,0,true)
  sensor.aabb=new AABB()
  at(0,0,0,false)
  assert.equal(camera.current,true)
})

test('perspective, shifted frustum, rotated camera and visibility filters',()=>{
  const {camera,add,frame}=fixture()
  const holder=add('Node3D'),sensor=add('VisibleOnScreenNotifier3D',holder)
  const check=expected=>{frame();assert.equal(sensor.is_on_screen(),expected)}
  camera.set_perspective(90,1,30)
  sensor.position=new Vector3(10.3,0,-5);check(true)
  sensor.position=new Vector3(10.8,0,-5);check(false)
  sensor.position=new Vector3(19,0,-10)
  camera.set_frustum(2,new Vector2(.5,-.25),1,30);check(true)
  camera.set_frustum(2,new Vector2(),1,30);check(false)
  camera.rotation_degrees=new Vector3(0,90,0)
  camera.position=new Vector3(20,2,3)
  camera.set_orthogonal(10,1,30)
  sensor.position=camera.get_camera_transform().transform(new Vector3(0,0,-10));check(true)
  camera.h_offset=12;check(false)
  camera.h_offset=0;check(true)
  sensor.set_layer_mask(2);camera.cull_mask=1;check(false)
  camera.set_cull_mask_value(2,true);check(true)
  holder.hide();check(false)
  holder.show();check(true)
  sensor.visible=false;check(false)
  sensor.show();check(true)
  camera.clear_current(false);check(false)
  camera.make_current();check(true)
})

test('enabler updates its current target after listeners run and releases it on exit',()=>{
  const {game,add,frame}=fixture()
  const owner=add('Node3D',undefined,'Owner'),peer=add('Node3D',undefined,'Peer')
  const gate=add('VisibleOnScreenEnabler3D',owner)
  const history=[]
  const record=()=>history.push([gate.is_on_screen(),owner.process_mode,peer.process_mode])
  gate.screen_entered.connect(record);gate.screen_exited.connect(record)
  assert.equal(gate.get_enable_node_path(),'..')
  assert.equal(gate.get_enable_mode(),0)
  assert.equal(owner.process_mode,4)
  gate.enable_mode=1
  gate.position=new Vector3(0,0,-5)
  frame();frame()
  assert.deepEqual(history,[[true,4,0]])
  assert.equal(owner.process_mode,3)
  gate.set_enable_node_path('../../Peer')
  assert.equal(owner.process_mode,3)
  assert.equal(peer.process_mode,3)
  gate.set_enable_mode(2)
  assert.equal(peer.process_mode,2)
  assert.equal(peer.can_process(),false)
  game.tree.paused=true
  assert.equal(peer.can_process(),true)
  gate.hide();frame()
  assert.deepEqual(history.at(-1),[false,3,2])
  assert.equal(peer.process_mode,4)
  gate.show();frame()
  assert.equal(peer.process_mode,2)
  gate.set_enable_mode(0)
  assert.equal(peer.process_mode,0)
  owner.remove_child(gate)
  assert.equal(gate.is_on_screen(),false)
  frame()
  assert.equal(history.length,3)
  owner.add_child(gate)
  assert.equal(peer.process_mode,4)
  frame()
  assert.equal(peer.process_mode,0)
  gate.enable_node_path=''
  gate.hide();frame()
  assert.equal(peer.process_mode,0)
})

test('each spatial viewport uses its own active camera and ignores stale transitions',()=>{
  const {camera,add,frame}=fixture()
  const view=add('SubViewport')
  const first=add('VisibleOnScreenNotifier3D',view,'First')
  const second=add('VisibleOnScreenNotifier3D',view,'Second')
  first.position=second.position=new Vector3(0,0,-5)
  frame()
  assert.equal(first.is_on_screen(),false)
  const localCamera=add('Camera3D',view)
  assert.notEqual(localCamera,camera)
  const history=[]
  first.screen_entered.connect(()=>history.push('first'))
  second.screen_entered.connect(()=>{
    history.push('second')
    view.remove_child(first)
    view.add_child(first)
  })
  frame()
  assert.deepEqual(history,['second'])
  frame()
  assert.deepEqual(history,['second','first'])
  localCamera.cull_mask=0;frame()
  assert.equal(first.is_on_screen(),false)
  assert.equal(second.is_on_screen(),false)
})
