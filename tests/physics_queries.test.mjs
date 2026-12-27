import test from 'node:test'
import assert from 'node:assert/strict'
import {Area2D,CanvasLayer,CharacterBody2D,CircleShape2D,CapsuleShape2D,CollisionShape2D,
  ConvexPolygonShape2D,KinematicCollision2D,Node2D,PhysicsCastMotionResult2D,
  PhysicsIntersectPointResult2D,PhysicsIntersectRayResult2D,PhysicsPointQueryParameters2D,
  PhysicsRayQueryParameters2D,PhysicsShapeQueryParameters2D,PhysicsSpace2D,RayCast2D,
  RectangleShape2D,SceneTree,SegmentShape2D,ShapeCast2D,StaticBody2D,Transform2D,
  Vector2,ridId,ridValid,packedType} from '@gdmini/engine2d'
import {core,pairs,sweep,bracket} from '../dist/physics-sweep.js'
import {shapeBoundary} from '../dist/rectangle.js'
import {overlap} from '../dist/overlap.js'

const v=(x=0,y=0)=>new Vector2(x,y)
const rect=(width,height)=>new RectangleShape2D(v(width,height))
const pose=(x,y=0,angle=0)=>new Transform2D(angle,v(x,y))
const close=(a,b,tolerance=1e-5)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)
function add(owner,node,position=v()){
  node.name='Item'+owner.get_child_count()
  if(node instanceof Node2D)node.position=position
  owner.add_child(node)
  return node
}
function shape(node,resource,position){
  const child=add(node,new CollisionShape2D(),position)
  child.shape=resource
  return child
}
function scene(){
  const root=new Node2D(),tree=new SceneTree(60,{motion:new PhysicsSpace2D()})
  tree.mount(root)
  return {root,tree,space:root.get_world_2d().direct_space_state}
}

test('nearest ray, mask bit 32, shape indices, disabled and moving colliders, per-tree RIDs',()=>{
  const {root,space}=scene()
  const wall=add(root,new StaticBody2D(),v(80))
  shape(wall,rect(10,10),v(-60)).disabled=true
  const disk=shape(wall,new CircleShape2D(12))
  const blocker=add(root,new StaticBody2D(),v(50))
  blocker.collision_layer=0x80000000
  shape(blocker,rect(10,10))
  const q=PhysicsRayQueryParameters2D.create(v(),v(120))
  const hit=space.intersect_ray(q)
  assert.equal(hit.get('collider'),blocker)
  assert.equal(hit.get('rid'),blocker.get_rid())
  assert.equal(hit.get('collider_id'),blocker.get_instance_id())
  assert.equal(hit.get('position').x,45)
  assert.notEqual(ridId(hit.get('rid')),ridId(wall.get_rid()))
  assert.ok(ridValid(hit.get('rid')))
  q.exclude=[blocker.get_rid()]
  q.exclude.length=0
  assert.equal(space.intersect_ray(q).get('position').x,68)
  assert.equal(space.intersect_ray(q).get('shape'),1)
  disk.shape.radius=8
  wall.position=v(70)
  assert.equal(space.intersect_ray(q).get('position').x,62)
  q.collision_mask=0x80000000
  assert.equal(space.intersect_ray(q).size,0)
  const other=scene()
  assert.equal(other.space.intersect_ray(PhysicsRayQueryParameters2D.create(v(),v(120))).size,0)
  assert.notEqual(other.root.get_world_2d().space,root.get_world_2d().space)
  root.remove_child(blocker)
  q.exclude=[]
  assert.equal(space.intersect_ray(q).size,0)
})

test('area-only point queries distinguish the canvas and ignore disabled shapes',()=>{
  const {root,space}=scene(),layer=add(root,new CanvasLayer())
  const first=add(layer,new Area2D()),second=add(root,new Area2D())
  shape(first,new CapsuleShape2D(4,20))
  shape(second,new SegmentShape2D(v(-10),v(10)))
  const box=shape(second,rect(10,10))
  const q=new PhysicsPointQueryParameters2D(),out=new PhysicsIntersectPointResult2D()
  assert.equal(space.intersect_point(q).length,0)
  q.collide_with_areas=true
  assert.ok(space.intersect_point_into(q,out))
  assert.equal(out.get_collider(0),second)
  assert.equal(out.get_collider_shape(0),1)
  box.disabled=true
  assert.ok(!space.intersect_point_into(q,out))
  assert.equal(out.get_intersection_count(),0)
  q.canvas_instance_id=layer.get_instance_id()
  q.position=v(0,9)
  assert.equal(space.intersect_point(q)[0].get('collider'),first)
  q.position=v(0,10)
  assert.equal(space.intersect_point(q).length,0)
})

test('automatic RayCast and ShapeCast, transformed target, parent exclusion, forced disabled updates',()=>{
  const {root,tree}=scene(),owner=add(root,new StaticBody2D(),v(10,20))
  shape(owner,rect(10,10))
  owner.rotation=Math.PI/2
  const ray=add(owner,new RayCast2D()),cast=add(owner,new ShapeCast2D())
  ray.target_position=cast.target_position=v(100)
  ray.hit_from_inside=true
  cast.shape=new CircleShape2D(3)
  const wall=add(root,new StaticBody2D(),v(10,80))
  shape(wall,rect(50,10))
  tree.physicsStep()
  assert.equal(ray.get_collider(),wall)
  close(ray.get_collision_point().y,75)
  close(ray.get_collision_normal().y,-1)
  assert.equal(cast.get_collider(0),wall)
  assert.ok(cast.get_closest_collision_safe_fraction()<=.52)
  assert.ok(cast.get_closest_collision_unsafe_fraction()>=.52)
  assert.equal(cast.collision_result[0].get('collider'),wall)
  ray.exclude_parent=false
  ray.enabled=false
  tree.physicsStep()
  assert.ok(!ray.is_colliding())
  ray.force_raycast_update()
  assert.equal(ray.get_collider(),owner)
  assert.deepEqual(ray.get_collision_normal(),v())
  ray.add_exception_rid(owner.get_rid())
  ray.add_exception(wall)
  ray.force_raycast_update()
  assert.ok(!ray.is_colliding())
  ray.remove_exception(wall)
  ray.force_raycast_update()
  assert.equal(ray.get_collider(),wall)
})

test('RID shape lookup, swept footprint, margin and reused results',()=>{
  const {root,space}=scene(),wall=add(root,new StaticBody2D(),v(100))
  shape(wall,rect(20,20))
  const disk=new CircleShape2D(10),q=new PhysicsShapeQueryParameters2D()
  q.shape_rid=disk.get_rid()
  q.motion=v(160)
  assert.equal(q.shape,null)
  assert.equal(q.shape_rid,disk.get_rid())
  assert.equal(space.intersect_shape(q).length,1)
  assert.equal(space.collide_shape(q).length,4)
  assert.equal(packedType(space.cast_motion(q)),32)
  const out=new PhysicsCastMotionResult2D()
  assert.ok(space.cast_motion_into(q,out))
  assert.equal(out.safe_fraction,.49609375)
  assert.equal(out.unsafe_fraction,.5)
  q.margin=5
  assert.ok(space.cast_motion(q)[1]<.48)
  q.transform=pose(81)
  assert.ok(!space.cast_motion_into(q,out))
  assert.equal(out.safe_fraction,1)
  assert.equal(space.intersect_shape(q,0).length,0)
  q.exclude=[wall.get_rid()]
  assert.equal(space.get_rest_info(q).size,0)
  const r=PhysicsRayQueryParameters2D.create(v(),v(150)),hit=new PhysicsIntersectRayResult2D()
  assert.ok(space.intersect_ray_into(r,hit))
  r.to=v(-10)
  assert.ok(!space.intersect_ray_into(r,hit))
  // Native single-hit buffers keep their previous value on a miss.
  assert.equal(hit.collider,wall)
})

test('test_move probes another pose without changing the body or its children',()=>{
  const {root}=scene(),hero=add(root,new CharacterBody2D(),v(-10,100))
  const wheel=shape(hero,rect(18,4),v(0,10))
  const wall=add(root,new StaticBody2D(),v(100))
  shape(wall,rect(2,6))
  const before=hero.global_transform,from=pose(0,0,-Math.PI/2),result=new KinematicCollision2D()
  assert.equal(hero.test_move(pose(0),v(200),result),false)
  assert.equal(hero.test_move(from,v(200),result),true)
  assert.equal(result.get_collider(),wall)
  assert.equal(result.get_collider_rid(),wall.get_rid())
  assert.deepEqual(result.get_normal(),v(-1,0))
  close(result.get_travel().x+result.get_remainder().x,200)
  assert.deepEqual(hero.global_transform,before)
  assert.deepEqual(wheel.position,v(0,10))
  wall.add_collision_exception_with(hero)
  assert.equal(hero.test_move(from,v(200),result),false)
  assert.equal(result.get_collider(),null)
  assert.deepEqual(result.get_travel(),v(200))
  wall.remove_collision_exception_with(hero)
  assert.ok(hero.test_move(from,v(200)))
})

test('shape owners retain indices across disabled siblings and area gravity follows the previous active step',()=>{
  const {root,tree}=scene(),actor=add(root,new CharacterBody2D())
  const first=shape(actor,rect(4,4)),second=shape(actor,new CircleShape2D(2))
  first.disabled=true
  assert.equal(actor.shape_find_owner(1),1)
  assert.equal(actor.shape_owner_get_owner(1),second)
  assert.equal(actor.shape_owner_get_shape(1,0),second.shape)
  assert.equal(actor.is_shape_owner_disabled(0),true)
  actor.remove_child(first)
  assert.equal(actor.shape_find_owner(0),1)
  assert.equal(actor.shape_owner_get_shape_index(1,0),0)
  const zone=add(root,new Area2D())
  shape(zone,rect(100,100))
  zone.gravity_direction=v(1)
  zone.gravity=30
  zone.gravity_space_override=Area2D.SPACE_OVERRIDE_COMBINE
  tree.physics_frame.connect(()=>{actor.position=actor.position.plus(v(1))})
  assert.deepEqual(actor.get_gravity(),v())
  tree.physicsStep()
  assert.deepEqual(actor.get_gravity(),v(0,980))
  tree.physicsStep()
  assert.deepEqual(actor.get_gravity(),v(30,980))
  zone.gravity_point=true
  zone.gravity_point_center=v(13)
  zone.gravity_point_unit_distance=10
  zone.gravity_space_override=Area2D.SPACE_OVERRIDE_REPLACE
  tree.physicsStep()
  tree.physicsStep()
  assert.equal(zone.get_gravity_space_override_mode(),Area2D.SPACE_OVERRIDE_REPLACE)
  // GodotPhysics2D keeps the active override until it is toggled off.
  assert.deepEqual(actor.get_gravity(),v(30,980))
  zone.gravity_point_center=v(15)
  zone.gravity_space_override=Area2D.SPACE_OVERRIDE_DISABLED
  zone.gravity_space_override=Area2D.SPACE_OVERRIDE_REPLACE
  tree.physicsStep()
  tree.physicsStep()
  assert.deepEqual(actor.get_gravity(),v(30))
})

test('convex clouds discard interior points, preserve assigned winding, and collide without a scene',()=>{
  const shape=new ConvexPolygonShape2D()
  const points=[v(0,0),v(0,10),v(10,10),v(10,0)]
  shape.points=points
  assert.deepEqual([...shape.points],points)
  shape.set_point_cloud([...points,v(3,4),v(10,10)])
  assert.equal(shape.points.length,4)
  assert.equal(packedType(shape.points),35)
  assert.deepEqual(shape.get_rect().size,v(10,10))
  const disk=new CircleShape2D(2)
  assert.equal(disk.collide(pose(-1.5,-1.5),shape,pose(0)),false)
  assert.equal(disk.collide(pose(-1,-1),shape,pose(0)),true)
  const contacts=disk.collide_and_get_contacts(pose(-1,5),shape,pose(0))
  assert.equal(packedType(contacts),35)
  assert.deepEqual([...contacts],[v(1,5),v(0,5)])
  assert.equal(disk.collide_with_motion(pose(-80,5),v(200),shape,pose(0),v()),true)
  assert.throws(()=>{shape.points=[v(),v(4),v(1,1),v(4,4),v(0,4)]},/Concave/)
})

test('rounded convex overlap and continuous hit times agree with independent narrow-phase tests',()=>{
  let seed=14245
  function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  const poly=new ConvexPolygonShape2D(Array.from({length:16},(_,i)=>v(Math.cos(i*Math.PI/8)*6,Math.sin(i*Math.PI/8)*4)))
  const shapes=[new CircleShape2D(3),new CapsuleShape2D(2,10),rect(9,4),poly]
  let contacts=0,sweeps=0
  for(let i=0;i<400;i++){
    const a=shapes[i%4],b=shapes[(i>>2)%4]
    const t=pose(rand()*20-10,rand()*20-10,rand()*6),s=pose(0,0,rand()*6)
    const box=shapeBoundary(a,t.affine),wall=shapeBoundary(b,s.affine)
    const initial=overlap(box,wall)
    assert.equal(pairs(core(box),core(wall)).length>0,initial,'initial '+i)
    if(initial){contacts++;continue}
    const motion=t.origin.times(-2),hit=sweep(core(box),core(wall),motion)
    assert.ok(hit,'sweep '+i)
    const {safe,unsafe}=bracket(hit.fraction)
    assert.ok(safe<=hit.fraction&&unsafe>=hit.fraction)
    function touching(fraction){
      return overlap(shapeBoundary(a,t.translated(motion.times(fraction)).affine),wall)
    }
    assert.equal(touching(Math.max(0,hit.fraction-.0005)),false,'before '+i)
    assert.equal(touching(hit.fraction+.0005),true,'after '+i)
    sweeps++
  }
  assert.ok(contacts>100&&sweeps>100)
})
