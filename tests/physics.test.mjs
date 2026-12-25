import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  Area2D, CapsuleShape2D, CharacterBody2D, EmptyCharacterBody2D, EmptySpace2D, CircleShape2D, CollisionShape2D, KinematicCollision2D,
  Node2D, PhysicsSpace2D, RectangleShape2D, SceneTree, StaticBody2D, Vector2, setPhysicsBackend,
} from '@gdmini/engine2d'
import {initRapier} from '@dimforge/rapier2d'

const v=(x=0,y=0)=>new Vector2(x,y)
const rect=(w,h)=>new RectangleShape2D(v(w,h))
test('the shape-free specialization preserves the stock grounded travel projection',()=>{
  for(const Body of [CharacterBody2D,EmptyCharacterBody2D]){
    const actor=new Body(),tree=new SceneTree(50,{motion:new EmptySpace2D()})
    actor.velocity=v(75,-15)
    tree.mount(actor)
    tree.physics_frame.connect(()=>actor.move_and_slide())
    for(let i=0;i<50;i++)tree.physicsStep()
    assert.deepEqual(actor.position,v(74.99999237060547,-15.000005722045898))
  }
})
function add(parent,n,name,x=0,y=0){
  n.name=name;n.position=v(x,y);parent.add_child(n);return n
}
function shape(parent,key,resource,x=0,y=0){
  const node=add(parent,new CollisionShape2D(),key,x,y)
  node.shape=resource
  return node
}
function scene(){
  const root=new Node2D()
  const body=add(root,new CharacterBody2D(),'Player')
  const box=shape(body,'Box',rect(10,10))
  const tree=new SceneTree(60,{motion:new PhysicsSpace2D()})
  let run
  tree.physics_frame.connect(()=>run?.())
  const step=fn=>{run=fn;tree.physicsStep();run=undefined}
  tree.mount(root)
  return {tree,root,body,box,step}
}
test('the physics service performs a swept query without mutating a test-only caller',()=>{
  const {body,root,step}=scene()
  const wall=add(root,new StaticBody2D(),'Barrier',100,0)
  const collider=shape(wall,'Shape',rect(2,100))
  let preview,hit
  step(()=>{
    preview=body.move_and_collide(v(1000,0),true)
    assert.deepEqual(body.position,v())
    hit=body.move_and_collide(v(1000,0))
  })
  assert.ok(hit instanceof KinematicCollision2D)
  assert.equal(hit.get_collider(),wall)
  assert.equal(hit.get_collider_shape(),collider)
  assert.equal(hit.get_local_shape(),body.get_node('Box'))
  assert.equal(hit.get_collider_shape_index(),0)
  assert.deepEqual(preview.get_travel(),hit.get_travel())
  assert.ok(hit.get_normal().x<-.9999)
  assert.ok(body.position.x>90&&body.position.x<=94)
  assert.equal(Math.fround(hit.get_travel().x+hit.get_remainder().x),1000)
})
test('a script-defined move() cannot shadow the private collision dispatch',()=>{
  class Custom extends CharacterBody2D {move(){throw Error('unexpected script call')}}
  const body=new Custom(),tree=new SceneTree(60,{motion:new PhysicsSpace2D()})
  body.velocity=v(60,0)
  tree.mount(body)
  tree.physics_frame.connect(()=>body.move_and_slide())
  tree.physicsStep()
  assert.deepEqual(body.position,v(1,0))
})
test('grounded and floating slides classify the same obstacle differently',()=>{
  const {body,root,step}=scene()
  const floor=add(root,new StaticBody2D(),'Floor',0,30)
  shape(floor,'Rectangle',rect(500,10))
  body.velocity=v(600,2400)
  step(()=>assert.equal(body.move_and_slide(),true))
  assert.equal(body.is_on_floor_only(),true)
  assert.equal(body.is_on_wall(),false)
  assert.equal(body.velocity.y,0)
  assert.ok(Math.abs(body.position.y-20)<.2)
  assert.ok(body.get_slide_collision_count()>=1)
  assert.ok(body.get_floor_normal().y<-.999)
  body.motion_mode=1
  body.position=v();body.velocity=v(600,2400)
  step(()=>body.move_and_slide())
  assert.equal(body.is_on_wall_only(),true)
  assert.equal(body.is_on_floor(),false)
  assert.ok(body.get_last_slide_collision().get_normal().y<-.999)
})
test('body motion uses one-way layer lookup, ignores disabled shapes, and finds a moving peer',()=>{
  const {body,root,step,box}=scene()
  const peer=add(root,new CharacterBody2D(),'Peer',40,0)
  peer.collision_mask=0;peer.collision_layer=2
  shape(peer,'Ignored',rect(22,22)).disabled=true
  const orb=shape(peer,'Circle',new CircleShape2D(6))
  box.disabled=true
  const local=shape(body,'Second',new CircleShape2D(4),2,0)
  step(()=>assert.equal(body.move_and_collide(v(80,0),true),null))
  body.collision_mask=2
  step(()=>{
    const hit=body.move_and_collide(v(80,0))
    assert.equal(hit.get_local_shape(),local)
    assert.equal(hit.get_collider_shape_index(),1)
    assert.equal(hit.get_collider_shape(),orb)
    assert.ok(Math.abs(body.position.x-28)<.4)
  })
  peer.position=v(100)
  step(()=>assert.equal(body.move_and_collide(v(10,0)),null))
})
test('Area2D samples committed kinematic poses and coalesces shape contacts before signaling',()=>{
  const {body,root,step}=scene()
  const area=add(root,new Area2D(),'Sensor')
  shape(area,'Range',new CircleShape2D(9))
  shape(area,'Second',rect(10,10))
  shape(body,'Second',new CircleShape2D(4))
  const events=[]
  area.body_entered.connect(obj=>events.push(['+',obj]))
  area.body_exited.connect(obj=>events.push(['-',obj]))
  step()
  assert.deepEqual(events,[])
  step(()=>assert.equal(area.overlaps_body(body),true))
  assert.deepEqual(events,[['+',body]])
  assert.deepEqual(area.get_overlapping_bodies(),[body])
  step(()=>{body.position=v(30)})
  assert.equal(area.has_overlapping_bodies(),true)
  // The motion is committed at the end of this step. The sensor consumes it
  // in the following step and delivers the resulting exit on the next flush.
  step()
  assert.equal(area.has_overlapping_bodies(),true)
  step()
  assert.deepEqual(events,[['+',body],['-',body]])
  assert.equal(area.has_overlapping_bodies(),false)
})
test('tile rectangles use layer-local geometry and invalidate cached data when edited',()=>{
  const {body,root,step}=scene()
  class Layer extends Node2D {
    entries=[{x:10,y:0,width:8,height:16,layer:2,mask:0}]
    staticRectangles(){return this.entries}
  }
  const layer=add(root,new Layer(),'Map',50,-8)
  body.collision_mask=2
  step(()=>{
    const c=body.move_and_collide(v(100,0),true)
    assert.equal(c.get_collider(),layer)
    assert.equal(c.get_collider_shape(),null)
    assert.throws(()=>c.get_collider_shape_index(),/TileMapLayer/)
    assert.ok(Math.abs(c.get_travel().x-55)<.5)
    layer.position=v(70,-8)
    assert.ok(Math.abs(body.move_and_collide(v(100,0),true).get_travel().x-75)<.5)
    layer.entries=[]
    assert.equal(body.move_and_collide(v(100,0)),null)
  })
})
test('circle transforms, nonfinite geometry and unsupported movement phases fail explicitly',()=>{
  assert.throws(()=>new CircleShape2D(-1),RangeError)
  const {root,body,step}=scene()
  const obstacle=add(root,new StaticBody2D(),'Barrier',20,0)
  shape(obstacle,'Circle',new CircleShape2D(4)).scale=v(2,1)
  assert.throws(()=>body.move_and_collide(v(50,0)),/physics/)
  assert.throws(()=>step(()=>body.move_and_collide(v(50,0))),/circle/i)
})
test('Rapier2D Wasm backend satisfies swept motion, move_and_slide, capsule and Area2D queries',async()=>{
  const wasmBytes=fs.readFileSync(new URL('../node_modules/@dimforge/rapier2d/rapier_wasm2d_bg.wasm',import.meta.url))
  await initRapier(async imports=>(await WebAssembly.instantiate(wasmBytes,imports)).instance.exports)
  setPhysicsBackend('rapier')
  try{
    const {body,root,step,box}=scene()
    box.shape=new CapsuleShape2D(5,16)
    const wall=add(root,new StaticBody2D(),'Barrier',100,0)
    const collider=shape(wall,'Shape',rect(4,100))
    const floor=add(root,new StaticBody2D(),'Floor',0,40)
    shape(floor,'Ground',rect(500,10))
    const sensor=add(root,new Area2D(),'Zone',92,0)
    sensor.collision_mask=2
    body.collision_layer=2
    shape(sensor,'Disk',new CircleShape2D(12))
    const entered=[]
    sensor.body_entered.connect(n=>entered.push(n))
    let hit
    step(()=>{
      const preview=body.move_and_collide(v(1000,0),true)
      assert.deepEqual(body.position,v())
      hit=body.move_and_collide(v(1000,0))
      assert.deepEqual(preview.get_travel(),hit.get_travel())
    })
    assert.equal(hit.get_collider(),wall)
    assert.equal(hit.get_collider_shape(),collider)
    assert.ok(hit.get_normal().x<-.99)
    assert.ok(Math.abs(body.position.x-93)<.5)
    // Motion committed at end of step 1 -> sampled by AreaSpace in step 2 -> flushed in step 3
    step()
    step()
    assert.deepEqual(entered,[body])
    assert.equal(sensor.overlaps_body(body),true)
    body.position=v(0,0)
    body.velocity=v(300,2400)
    step(()=>assert.equal(body.move_and_slide(),true))
    assert.equal(body.is_on_floor(),true)
    assert.ok(Math.abs(body.position.y-27)<.5)
  }finally{
    setPhysicsBackend('planck')
  }
})
