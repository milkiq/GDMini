import assert from 'node:assert/strict'
import test from 'node:test'
import {Vector3} from '../dist/value.js'
import {Basis,Transform3D,Plane,plus,times,up,right,back,minus,length} from '../dist/spatial/math.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {makeValue,updated,vectorCall} from '../dist/spatial/values.js'
import {solid,separation,point,ray,sweep,zero} from '../dist/spatial/physics-geometry.js'

function near(a,b,epsilon=.0001){
  const distance=typeof a==='number'?Math.abs(a-b):length(minus(a,b))
  assert.ok(distance<epsilon,JSON.stringify({a,b,distance}))
}
const v=(x,y,z)=>new Vector3(x,y,z)
const cube=[-1,1].flatMap(x=>[-1,1].flatMap(y=>[-1,1].map(z=>v(x,y,z))))
const shape=(kind,p=zero,axes=new Basis(),extra={})=>solid({$kind:kind+'Shape3D',
  size:v(2,2,2),points:cube,radius:1,height:2,plane:new Plane(up),...extra},new Transform3D(axes,p))

test('Vector3 motion and Plane queries return new values',()=>{
  const normal=v(0,1,0),p=v(1,-2,3)
  near(vectorCall(p,'slide',[normal]),v(1,0,3))
  near(vectorCall(p,'bounce',[normal]),v(1,2,3))
  near(vectorCall(p,'reflect',[normal]),v(-1,-2,-3))
  near(vectorCall(p,'move_toward',[v(1,1,3),1]),v(1,-1,3))
  near(vectorCall(p,'project',[times(up,2)]),v(0,-2,0))
  near(vectorCall(right,'signed_angle_to',[back,up]),-Math.PI/2)
  const plane=makeValue('Plane',up,2)
  near(plane.intersects_ray(zero,up),v(0,2,0))
  assert.equal(plane.intersects_segment(zero,up),null)
  near(plane.intersect_3(new Plane(right,3),new Plane(back,-1)),v(3,2,-1))
  assert.equal(updated(plane,'d',3).d,3)
  assert.equal(plane.d,2)
})

test('rotated shapes, inside rays, corners and continuous sweeps against thin solids',()=>{
  const tilt=Basis.fromAxis(back,Math.PI/4),box=shape('Box',zero,tilt)
  near(ray(box,v(0,3,0),zero).point.y,Math.SQRT2)
  assert.equal(ray(box,v(1.2,1.2,-2),v(1.2,1.2,2)),null)
  for(const kind of ['Box','Capsule','Sphere','Cylinder','ConvexPolygon']){
    const s=shape(kind)
    near(ray(s,v(0,3,0),zero).normal,up)
    near(ray(s,v(0,3,0),zero).point,up)
    assert.equal(ray(s,zero,v(0,3,0)),null)
    near(ray(s,zero,v(0,3,0),true).normal,zero)
    near(separation(point(v(.1,.8,.1)),s).gap,kind==='Capsule'||kind==='Sphere'?Math.sqrt(.66)-1:-.2)
    const wall=shape('Box',zero,new Basis(),{size:v(.004,5,8)})
    const hit=sweep(shape(kind,v(-3,0,0)),wall,v(50,0,0),.001)
    near(hit.fraction,(3-1-.003)/50)
    near(hit.normal,v(-1,0,0),.001)
  }
  const pill=shape('Capsule',v(2.4,0,0),Basis.fromAxis(back,Math.PI/2),{height:4,radius:.5})
  near(separation(pill,shape('Box')).gap,-.6)
  const floor=shape('WorldBoundary',v(0,-3,0))
  near(sweep(shape('Sphere'),floor,v(0,-10,0)).fraction,.2)
})

test('rotated hulls agree with independent box queries at seeded random points',()=>{
  let seed=31298
  const next=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2147483648)-1
  for(let i=0;i<160;i++){
    const b=Basis.from_euler(v(next(),next(),next())),center=v(next(),next(),next())
    const box=shape('Box',center,b),hull=shape('ConvexPolygon',center,b)
    const p=point(plus(center,v(next()*1.5,next()*1.5,next()*1.5)))
    const a=separation(p,box),c=separation(p,hull)
    near(a.gap,c.gap,.0002)
    const start=plus(center,b.transform(v(2,next()*.8,next()*.8)))
    const h=ray(hull,start,center)
    near(h.fraction,.5)
    near(h.normal,b.x,.0003)
  }
})

function game(cfg){
  const scene={nodes:[{type:'Node3D',path:'.',name:'Root',props:[]}],connections:[]}
  const data={project:{fps:60,width:800,height:600,entry:'main',aspect:'keep',physics3d:cfg},
    scenes:{main:scene},aliases:{},textures:{},catalog:{},autoloads:[],lineage:{},dataFiles:{},translations:{}}
  const g=new SpatialGame(data,{classes:[],bind:()=>[]}).startGame()
  const root=g.tree.current_scene,make=type=>g.makeNative(type)
  function collider(type,pos,size,kind='BoxShape3D'){
    const body=make(type),holder=make('CollisionShape3D')
    holder.shape=Object.assign(make(kind),kind==='BoxShape3D'?{size}:{radius:size})
    body.position=pos;body.add_child(holder);root.add_child(body)
    return body
  }
  return {g,make,root,space:root.get_world_3d().direct_space_state,collider,step:()=>g.step(1/60)}
}

test('layer 32, disabled compound shapes, stable owner IDs and per-game RID exclusion',()=>{
  const {g,make,root,collider,space}=game()
  const a=collider('StaticBody3D',zero,v(1,1,1)),b=collider('StaticBody3D',v(4,0,0),v(1,1,1))
  a.set_collision_layer(0)
  a.set_collision_layer_value(32,true)
  assert.equal(a.get_collision_layer(),0x80000000)
  assert.equal(a.get_collision_layer_value(32),true)
  const id=a.create_shape_owner(a)
  a.shape_owner_add_shape(id,make('SphereShape3D'))
  a.shape_owner_set_transform(id,new Transform3D(new Basis(),v(2,0,0)))
  const q=g.staticCall('PhysicsRayQueryParameters3D','create',v(-2,0,0),v(6,0,0))
  assert.equal(space.intersect_ray(q).get('collider'),a)
  a.get_child(0).set_disabled(true)
  const h=space.intersect_ray(q)
  near(h.get('position'),v(1.5,0,0))
  assert.equal(a.shape_find_owner(h.get('shape')),id)
  q.set_exclude([a.get_rid()])
  assert.equal(space.intersect_ray(q).get('collider'),b)
  q.set_collision_mask(0x80000000)
  assert.equal(space.intersect_ray(q).is_empty(),true)
  q.exclude=[]
  const reused=make('PhysicsIntersectRayResult3D')
  assert.ok(space.intersect_ray_into(q,reused))
  assert.equal(reused.get_collider(),a)
  a.remove_child(a.get_child(0))
  assert.equal(a.shape_find_owner(0),id)
  a.shape_owner_set_disabled(id,true)
  assert.equal(space.intersect_ray_into(q,reused),false)
  assert.equal(reused.get_collider(),a)
  assert.equal(reused.collider_rid,a.get_rid())
  assert.equal(game().space.intersect_ray(q).is_empty(),true)
  root.remove_child(a)
  assert.equal(g.physics.$objects.has(a),false)
})

test('sensor overlap delivery, compound shapes, gravity overrides, pause and removal',()=>{
  const {root,collider,make,step,g}=game()
  const sensor=collider('Area3D',zero,v(3,3,3)),b=collider('CharacterBody3D',zero,.2,'SphereShape3D')
  sensor.gravity=7;sensor.gravity_direction=right;sensor.gravity_space_override=3
  const extra=make('CollisionShape3D')
  extra.shape=b.get_child(0).shape
  b.add_child(extra)
  const events=[]
  sensor.body_entered.connect(n=>events.push(['enter',n===b]))
  sensor.body_shape_entered.connect((rid,n,i,j)=>events.push(['+',rid===n.get_rid(),i,j]))
  sensor.body_shape_exited.connect((rid,n,i,j)=>events.push(['-',rid===n.get_rid(),i,j]))
  sensor.body_exited.connect(n=>events.push(['exit',n===b]))
  step()
  assert.deepEqual(events,[])
  near(b.get_gravity(),v(7,0,0))
  g.tree.paused=true;step()
  assert.deepEqual(events,[])
  g.tree.paused=false;step()
  assert.deepEqual(events,[['enter',true],['+',true,0,0],['+',true,1,0]])
  assert.deepEqual(sensor.get_overlapping_bodies(),[b])
  extra.set_deferred('disabled',true);step();step()
  assert.deepEqual(events.at(-1),['-',true,1,0])
  assert.ok(sensor.overlaps_body(b))
  root.remove_child(b)
  assert.deepEqual(events.slice(-2),[['exit',true],['-',true,0,0]])
  assert.equal(sensor.has_overlapping_bodies(),false)
})

test('area monitoring is directional and independent from gravity',()=>{
  const {collider,step}=game()
  const a=collider('Area3D',zero,v(2,2,2)),b=collider('Area3D',zero,v(1,1,1))
  a.monitorable=false
  step();step()
  assert.ok(a.overlaps_area(b))
  assert.equal(b.has_overlapping_areas(),false)
  b.monitorable=false
  step();step()
  assert.equal(a.overlaps_area(b),false)
})

test('character sliding, test-only motion, floor snap and a moving floor',()=>{
  const {collider,make}=game()
  const floor=collider('StaticBody3D',v(0,-.5,0),v(20,1,20))
  const wall=collider('StaticBody3D',v(1.5,1,0),v(1,4,10))
  const hero=collider('CharacterBody3D',v(0,.55,0),.5,'SphereShape3D')
  const before=hero.position,out=make('KinematicCollision3D')
  assert.ok(hero.test_move(hero.global_transform,v(2,0,0),out))
  assert.equal(out.get_collider(),wall)
  near(out.get_normal(),v(-1,0,0))
  near(plus(out.get_travel(),out.get_remainder()),v(2,0,0))
  assert.equal(hero.position,before)
  hero.add_collision_exception_with(wall)
  assert.equal(hero.move_and_collide(v(2,0,0),true),null)
  hero.remove_collision_exception_with(wall)
  floor.constant_linear_velocity=back
  hero.apply_floor_snap()
  assert.ok(hero.is_on_floor_only())
  near(hero.position.y,.501)
  near(hero.get_platform_velocity(),back)
  hero.velocity=v(90,-3,12)
  assert.ok(hero.move_and_slide())
  near(hero.position,v(.499,.501,13/60))
  assert.ok(hero.is_on_wall()&&hero.is_on_floor())
  near(hero.velocity,v(0,0,12))
  near(hero.get_real_velocity(),times(hero.get_position_delta(),60))
  hero.velocity=v(0,10,0)
  hero.move_and_slide()
  assert.ok(!hero.is_on_floor())
  near(hero.velocity,v(0,10,1))
})

test('rotated floor classification, floating motion and one-sided masks',()=>{
  const {collider}=game()
  const slope=collider('StaticBody3D',v(0,-.5,0),v(6,1,4))
  slope.rotation=v(0,0,Math.PI/6)
  const hero=collider('CharacterBody3D',v(0,2,0),.25,'SphereShape3D')
  hero.collision_mask=0
  assert.equal(hero.move_and_collide(v(0,-4,0),true),null)
  hero.collision_mask=1
  hero.velocity=v(0,-120,0)
  hero.move_and_slide()
  assert.ok(hero.is_on_floor_only())
  near(hero.get_floor_angle(),Math.PI/6)
  near(hero.velocity,zero)
  hero.motion_mode=1
  hero.velocity=v(0,-2,0)
  hero.move_and_slide()
  assert.ok(hero.is_on_wall_only())
})

test('ray and shape casts respect parent exclusions and forced updates while disabled',()=>{
  const {collider,make}=game()
  const hero=collider('CharacterBody3D',zero,v(1,1,1))
  const wall=collider('StaticBody3D',v(2,0,0),v(1,3,3))
  const beam=make('RayCast3D')
  beam.enabled=false;beam.target_position=v(4,0,0);beam.hit_from_inside=true
  hero.add_child(beam)
  beam.force_raycast_update()
  assert.equal(beam.get_collider(),wall)
  beam.add_exception(wall);beam.force_raycast_update()
  assert.equal(beam.is_colliding(),false)
  beam.exclude_parent=false;beam.force_raycast_update()
  assert.equal(beam.get_collider(),hero)
  near(beam.get_collision_normal(),zero)
  const cast=make('ShapeCast3D')
  cast.shape=make('SphereShape3D');cast.target_position=v(4,0,0);hero.add_child(cast)
  cast.force_shapecast_update()
  near(cast.get_closest_collision_safe_fraction(),.25)
  assert.equal(cast.collision_result[0].get('collider'),wall)
  near(cast.get_collision_point(0),v(1.5,0,0))
})
