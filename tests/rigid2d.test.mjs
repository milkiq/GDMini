import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimatableBody2D,Area2D,CharacterBody2D,CircleShape2D,CollisionShape2D,
  Node2D,PhysicsMaterial,PhysicsServer2D as server,PhysicsSpace2D,PhysicsTestMotionParameters2D,
  PhysicsTestMotionResult2D,RectangleShape2D,RigidBody2D,SceneTree,StaticBody2D,
  Transform2D,Vector2} from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y)
const rect=(w,h)=>new RectangleShape2D(v(w,h))
const close=(actual,expected,epsilon=1e-4)=>assert.ok(Math.abs(actual-expected)<epsilon,actual+' versus '+expected)
function add(node,child){
  child.name='Item'+node.get_child_count()
  node.add_child(child)
  return child
}
function shape(node,resource,offset=v()){
  const child=new CollisionShape2D()
  child.shape=resource
  child.position=offset
  return add(node,child)
}
function scene(gravity=v()){
  const root=new Node2D(),tree=new SceneTree(60,{motion:new PhysicsSpace2D(),gravity2d:gravity,damping2d:[0,0]})
  tree.mount(root)
  function spawn(node,at,resource,offset){
    node.position=at
    if(resource)shape(node,resource,offset)
    return add(root,node)
  }
  function tick(count=1){for(let i=0;i<count;i++)tree.physicsStep()}
  return {root,tree,spawn,tick}
}

test('force accumulation, impulses, custom centers of mass and fixed-step synchronization',()=>{
  const {tree,spawn,tick}=scene(v(0,120))
  const b=spawn(new RigidBody2D(),v(),rect(20,10),v(2,1))
  b.mass=2
  b.gravity_scale=.5
  b.can_sleep=false
  const rid=b.get_rid(),s=server.body_get_direct_state(rid)
  tick(2)
  close(s.inverse_mass,.5);close(s.inverse_inertia,.012)
  close(s.center_of_mass_local.x,2);close(s.center_of_mass_local.y,1)
  assert.deepEqual(b.get_gravity(),v(0,60))
  b.apply_impulse(v(2,0),v(2,3))
  close(s.angular_velocity,-.048)
  b.apply_torque_impulse(4)
  b.add_constant_force(v(60,0),v(2,1))
  b.apply_central_force(v(120,0))
  tick(2)
  close(b.linear_velocity.x,2.5)
  close(b.angular_velocity,0)
  close(b.constant_torque,0)
  b.lock_rotation=true
  b.apply_torque_impulse(100)
  b.constant_force=v()
  b.set_axis_velocity(v(0,-20))
  close(b.linear_velocity.x,2.5);close(b.linear_velocity.y,-20)
  tree.physicsStep(undefined,.5)
  close(s.step,1/120);close(s.inverse_inertia,0)
  b.center_of_mass_mode=1
  b.center_of_mass=v(1,1)
  tick(2)
  close(s.center_of_mass_local.x,1)
  assert.throws(()=>{b.mass=0},RangeError)
  assert.throws(()=>{b.linear_damp=-1},RangeError)
})

test('custom integration runs after the physics step and can replace the next pose',()=>{
  class Pilot extends RigidBody2D {
    calls=0
    _integrate_forces(s){
      this.calls++
      assert.deepEqual(this.position,s.transform.origin)
      s.integrate_forces()
      if(this.calls===1)s.transform=new Transform2D(0,v(40,20))
    }
  }
  const {spawn,tick}=scene(v(0,60))
  const p=spawn(new Pilot(),v(),new CircleShape2D(5))
  p.custom_integrator=true;p.linear_velocity=v(60,0)
  tick()
  assert.equal(p.calls,0)
  tick()
  assert.equal(p.calls,1);assert.deepEqual(p.position,v(40,20))
  assert.deepEqual(p.linear_velocity,v(60,1))
  tick()
  close(p.position.x,41);close(p.position.y,20+1/60)
  assert.equal(p.linear_velocity.y,2)
})

test('two dynamic disks exchange momentum with material restitution and symmetric layer masks',()=>{
  const {spawn,tick}=scene()
  const a=spawn(new RigidBody2D(),v(-6,0),new CircleShape2D(5))
  const b=spawn(new RigidBody2D(),v(6,0),new CircleShape2D(5))
  a.linear_velocity=v(60,0);b.linear_velocity=v(-60,0)
  a.collision_layer=2;a.collision_mask=0;b.collision_layer=0;b.collision_mask=2
  a.physics_material_override=new PhysicsMaterial(0,.6)
  b.physics_material_override=new PhysicsMaterial(0,.4)
  a.contact_monitor=b.contact_monitor=true;a.max_contacts_reported=b.max_contacts_reported=4
  const entered=[],exited=[]
  a.body_shape_entered.connect((rid,node,remote,local)=>entered.push([rid===b.get_rid(),node===b,remote,local]))
  a.body_shape_exited.connect((rid,node)=>exited.push([rid===b.get_rid(),node===b]))
  tick(3)
  close(a.linear_velocity.x,-60);close(b.linear_velocity.x,60)
  assert.deepEqual(entered,[[true,true,0,0]])
  assert.deepEqual(a.get_colliding_bodies(),[b])
  tick(2)
  assert.deepEqual(exited,[[true,true]])
  assert.deepEqual(a.get_colliding_bodies(),[])
  assert.throws(()=>{b.physics_material_override.bounce=-1},RangeError)
})

test('stable resting contact auto-sleeps and a new impulse wakes it',()=>{
  const {spawn,tick}=scene(v(0,980))
  const body=spawn(new RigidBody2D(),v(0,-10),rect(20,10))
  const floor=spawn(new StaticBody2D(),v(0,5),rect(100,10))
  body.contact_monitor=true;body.max_contacts_reported=2
  const changes=[]
  body.sleeping_state_changed.connect(()=>changes.push(body.sleeping))
  tick(120)
  assert.equal(body.sleeping,true)
  assert.ok(body.position.y>=-5.01&&body.position.y<=-4.69,body.position.y)
  assert.deepEqual(body.get_colliding_bodies(),[floor])
  assert.deepEqual(changes,[true])
  body.apply_central_impulse(v(0,-200))
  tick(3)
  assert.deepEqual(changes,[true,false])
  assert.ok(body.position.y< -7)
  body.freeze=true
  const p=body.position
  tick(5)
  assert.deepEqual(body.position,p)
  body.freeze=false;tick(2)
  assert.ok(body.position.y>p.y)
})

test('small initial tilt settles on a full face instead of alternating between corners',()=>{
  const {spawn,tick}=scene(v(0,980))
  const b=spawn(new RigidBody2D(),v(0,-10),rect(20,10))
  b.rotation=.03
  spawn(new StaticBody2D(),v(0,5),rect(100,10))
  tick(150)
  assert.ok(b.sleeping)
  assert.ok(Math.abs(b.rotation)<.05)
  assert.ok(Math.abs(b.position.y+5)<.6)
})

test('continuous motion stops a fast projectile at the nearest thin blocker and respects exceptions',()=>{
  for(const skip of [false,true]){
    const {spawn,tick}=scene()
    const b=spawn(new RigidBody2D(),v(),new CircleShape2D(2))
    const far=spawn(new StaticBody2D(),v(70,0),rect(1,100))
    const near=spawn(new StaticBody2D(),v(20,0),rect(1,100))
    if(skip)b.add_collision_exception_with(near)
    b.linear_velocity=v(6000,0);b.continuous_cd=2
    b.contact_monitor=true;b.max_contacts_reported=5
    tick(2)
    close(b.position.x,skip?67.5:17.5,.001)
    close(b.linear_velocity.x,0)
    assert.deepEqual(b.get_colliding_bodies(),[skip?far:near])
  }
})

test('space gravity overrides, server state, body shape RIDs and motion exclusions',()=>{
  const {spawn,tick}=scene(v(0,60))
  const zone=spawn(new Area2D(),v(),rect(100,100))
  zone.gravity_space_override=3;zone.gravity_direction=v(1,0);zone.gravity=120
  const b=spawn(new RigidBody2D(),v(),new CircleShape2D(2))
  b.gravity_scale=.5
  const rid=b.get_rid(),s=server.body_get_direct_state(rid)
  const wall=spawn(new StaticBody2D(),v(20,0),rect(2,100))
  // The first integration precedes the first area overlap. The server's
  // velocity is published to the node at the next query flush.
  tick()
  assert.deepEqual(b.get_gravity(),v(0,30))
  tick()
  assert.deepEqual(b.get_gravity(),v(60,0))
  close(b.linear_velocity.x,0)
  close(b.linear_velocity.y,.5)
  tick()
  close(b.linear_velocity.x,1)
  assert.equal(server.body_get_shape_count(rid),1)
  assert.equal(server.body_get_shape(rid,0),b.get_child(0).shape.get_rid())
  assert.equal(server.space_get_direct_state(server.body_get_space(rid)),s.get_space_state())
  server.body_set_param(rid,2,3)
  assert.equal(server.body_get_param(rid,2),3)
  server.body_set_state(rid,1,v(12,0))
  assert.deepEqual(server.body_get_state(rid,1),v(12,0))
  const p=new PhysicsTestMotionParameters2D(),out=new PhysicsTestMotionResult2D()
  p.motion=v(50,0)
  assert.ok(server.body_test_motion(rid,p,out))
  close(out.get_collision_normal().x,-1)
  assert.equal(out.get_collider(),wall)
  p.exclude_objects=[wall.get_instance_id()]
  assert.equal(server.body_test_motion(rid,p,out),false)
  assert.deepEqual(out.get_travel(),p.motion)
  p.exclude_objects=[];p.exclude_bodies=[wall.get_rid()]
  assert.equal(server.body_test_motion(rid,p),false)
  server.body_set_shape_disabled(rid,0,true)
  p.exclude_bodies=[]
  assert.equal(server.body_test_motion(rid,p),false)
})

test('animatable platforms delay synchronized poses and carry standing characters',()=>{
  const {spawn,tree,tick}=scene()
  const platform=spawn(new AnimatableBody2D(),v(0,10),rect(200,10))
  const rider=spawn(new CharacterBody2D(),v(0,-1),rect(10,10))
  let i=0
  tree.physics_frame.connect(()=>{
    rider.velocity=v(0,180)
    rider.move_and_slide()
    i++
    platform.position=v(i,10)
    assert.equal(platform.position.x,i-1)
  })
  tick(6)
  assert.equal(platform.position.x,5)
  close(rider.get_platform_velocity().x,60)
  close(rider.position.x,5)
  platform.sync_to_physics=false
  platform.position=v(30,10)
  assert.equal(platform.position.x,30)
})
