import test from 'node:test'
import assert from 'node:assert/strict'
import {CircleShape2D,CollisionShape2D,DampedSpringJoint2D,GrooveJoint2D,Joint2D,
  Node2D,PhysicsServer2D as server,PhysicsSpace2D,PinJoint2D,RigidBody2D,SceneTree,
  StaticBody2D,Vector2} from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y)
const close=(x,y,epsilon=1e-4)=>assert.ok(Math.abs(x-y)<epsilon,x+' versus '+y)
function scene(joint,at=v(),setup=()=>{},a=new StaticBody2D()){
  const root=new Node2D(),tree=new SceneTree(60,{motion:new PhysicsSpace2D(),gravity2d:v(),damping2d:[0,0]})
  const b=new RigidBody2D()
  a.name='A';b.name='B';b.position=at;b.can_sleep=false
  joint.name='Joint';joint.node_a='../A';joint.node_b='../B'
  root.add_child(joint);root.add_child(a);root.add_child(b)
  setup(a,b)
  tree.mount(root)
  return {root,a,b,tree,step(count=1){for(let i=0;i<count;i++)tree.physicsStep()}}
}

test('post-enter binding, path changes, body removal, remount and destruction share a stable RID',()=>{
  const pin=new PinJoint2D(),rid=pin.get_rid(),events=[]
  assert.ok(pin instanceof Joint2D)
  pin.tree_entered.connect(()=>events.push(server.joint_get_type(rid)))
  pin.ready.connect(()=>events.push(server.joint_get_type(rid)))
  const {a,b,root}=scene(pin)
  assert.deepEqual(events,[3,0])
  assert.equal(a.get_collision_exceptions()[0]===b,true)
  assert.equal(b.get_collision_exceptions()[0]===a,true)
  pin.node_b='../A'
  assert.equal(server.joint_get_type(rid),3)
  assert.equal(b.get_collision_exceptions().length,0)
  pin.set_node_b('../B')
  assert.equal(server.joint_get_type(rid),0)
  root.remove_child(b)
  assert.equal(a.get_collision_exceptions().length,0)
  root.add_child(b);pin.node_b='../B'
  assert.equal(server.joint_get_type(rid),3)
  root.remove_child(pin);root.add_child(pin)
  assert.deepEqual(events,[3,0,3])
  assert.equal(server.joint_get_type(rid),0)
  assert.equal(pin.get_rid(),rid)
  pin.free()
  assert.equal(a.get_collision_exceptions().length,0)
  assert.throws(()=>server.joint_get_type(rid),/live Joint2D/)
})

test('collision exclusion reaches the existing rigid contact monitor in both directions',()=>{
  const spring=new DampedSpringJoint2D()
  spring.stiffness=spring.damping=0
  const {a,b,step}=scene(spring,v(5),(...bodies)=>{
    for(const body of bodies){
      const shape=new CollisionShape2D()
      shape.shape=new CircleShape2D(5)
      body.add_child(shape)
    }
  })
  b.max_contacts_reported=4;b.contact_monitor=true
  step(2)
  assert.equal(b.position.x,5)
  assert.equal(b.get_contact_count(),0)
  spring.disable_collision=false
  assert.equal(a.get_collision_exceptions().length,0)
  assert.equal(b.get_collision_exceptions().length,0)
  step(2)
  assert.ok(b.position.x>5)
  assert.ok(b.get_contact_count()>0)
  assert.equal(b.get_colliding_bodies()[0]===a,true)
  server.joint_disable_collisions_between_bodies(spring.get_rid(),true)
  step(2)
  assert.equal(b.get_contact_count(),0)
})

test('a dynamic pin shares momentum by mass, while the motor and angular limits affect rotation',()=>{
  const pair=new PinJoint2D()
  pair.position=v(10)
  const rig=scene(pair,v(20),(a,b)=>{
    a.lock_rotation=b.lock_rotation=true
    a.linear_velocity=v(40);b.linear_velocity=v(-20)
    b.mass=3
  },new RigidBody2D())
  rig.step(2)
  close(rig.a.linear_velocity.x,-5)
  close(rig.b.linear_velocity.x,-5)
  close(rig.b.position.x-rig.a.position.x,20)

  const motor=new PinJoint2D()
  motor.position=v(10);motor.motor_enabled=true;motor.motor_target_velocity=3
  const wheel=scene(motor,v(10),(_a,b)=>{b.inertia=4;b.linear_velocity=v(30)})
  wheel.step(2)
  close(wheel.b.angular_velocity,2.969932)
  close(wheel.b.position.x,10)
  const rid=motor.get_rid()
  server.pin_joint_set_param(rid,3,-2)
  assert.equal(motor.motor_target_velocity,3)
  wheel.step(4)
  close(wheel.b.angular_velocity,-1.999995)
  server.pin_joint_set_flag(rid,1,false)
  assert.equal(motor.is_motor_enabled(),true)
  assert.equal(server.pin_joint_get_flag(rid,1),false)
  motor.disable_collision=false
  assert.equal(server.pin_joint_get_param(rid,3),3)

  const stop=new PinJoint2D()
  stop.position=v(10);stop.angular_limit_enabled=true
  const limited=scene(stop,v(10),(_a,b)=>{b.inertia=1})
  server.joint_set_param(stop.get_rid(),1,1)
  limited.b.position=v(0,10)
  limited.step(2)
  close(limited.b.angular_velocity,-1)
  close(limited.b.position.x,2)
  close(limited.b.position.y,8)
})

test('a rotated spring uses the captured anchors and supports live rest length, damping and stiffness',()=>{
  const spring=new DampedSpringJoint2D()
  spring.rotation=-Math.PI/2;spring.length=30
  spring.rest_length=10;spring.stiffness=12;spring.damping=0
  const {b,step}=scene(spring,v(30),(_a,b)=>{b.mass=2})
  const rid=spring.get_rid()
  step(2)
  close(b.linear_velocity.x,-2)
  close(b.linear_velocity.y,0)
  spring.set_length(60)
  assert.equal(server.damped_spring_joint_get_param(rid,0),10)
  spring.set_rest_length(0)
  assert.equal(server.damped_spring_joint_get_param(rid,0),60)
  server.damped_spring_joint_set_param(rid,1,24)
  assert.equal(spring.stiffness,12)
  spring.damping=4
  step(2)
  assert.ok(b.linear_velocity.x>0)
  assert.throws(()=>server.pin_joint_get_param(rid,0),/different type/)
})

test('groove end stops release inward motion and bind new lengths only on reattachment',()=>{
  const rail=new GrooveJoint2D()
  rail.rotation=-Math.PI/2;rail.length=20;rail.initial_offset=10
  const {b,step}=scene(rail,v(10),(_a,b)=>{b.linear_velocity=v(120,-90)})
  rail.length=100
  step(8)
  close(b.position.x,20);close(b.position.y,0)
  close(b.linear_velocity.x,0);close(b.linear_velocity.y,0)
  b.linear_velocity=v(-60,40)
  step(3)
  assert.ok(b.position.x<20)
  close(b.position.y,0)
  rail.disable_collision=false
  b.linear_velocity=v(120)
  step(4)
  assert.ok(b.position.x>20)
})
