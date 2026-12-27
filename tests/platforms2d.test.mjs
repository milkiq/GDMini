import test from 'node:test'
import assert from 'node:assert/strict'
import {CharacterBody2D,CollisionShape2D,CollisionPolygon2D,ConcavePolygonShape2D,
  KinematicCollision2D,Node2D,PhysicsPointQueryParameters2D,PhysicsRayQueryParameters2D,
  PhysicsServer2D,PhysicsShapeQueryParameters2D,PhysicsSpace2D,RectangleShape2D,
  SceneTree,StaticBody2D,Transform2D,Vector2,WorldBoundaryShape2D,CircleShape2D,
  SeparationRayShape2D,PhysicsTestMotionParameters2D,PhysicsTestMotionResult2D} from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y)
const pose=(x,y,angle=0)=>new Transform2D(angle,v(x,y))
const rect=(x,y)=>new RectangleShape2D(v(x,y))
function attach(owner,child){
  child.name='Item'+owner.get_child_count()
  owner.add_child(child)
  return child
}
function make(){
  const root=new Node2D(),tree=new SceneTree(60,{motion:new PhysicsSpace2D()})
  tree.mount(root)
  const actor=attach(root,new CharacterBody2D())
  actor.position=v(0,60);actor.collision_layer=2
  attach(actor,new CollisionShape2D()).shape=rect(6,6)
  const body=attach(root,new StaticBody2D())
  const state=root.get_world_2d().direct_space_state
  const ray=x=>state.intersect_ray(PhysicsRayQueryParameters2D.create(v(x,-50),v(x,50),1))
  return {actor,body,tree,state,ray}
}

test('a separation ray extends along local Y and a slope rotates only the recovery vector',()=>{
  const ray=new SeparationRayShape2D(12),floor=rect(30,4)
  const slope=pose(0,11,.4),start=pose(0,0)
  const [tip,hit]=ray.collide_with_motion_and_get_contacts(start,v(25,2),floor,slope,v())
  assert.deepEqual(tip,v(0,14))
  assert.ok(Math.abs(hit.y-8.828591)<1e-5)
  const sliding=ray.duplicate()
  sliding.slide_on_slope=true
  const [end,point]=sliding.collide_with_motion_and_get_contacts(start,v(25,2),floor,slope,v())
  assert.deepEqual(tip,end)
  assert.ok(Math.abs(point.minus(end).length()-hit.minus(tip).length())<1e-5)
  assert.ok(Math.abs(point.x-2.013841)<1e-5)
  assert.equal(ray.slide_on_slope,false)
  assert.equal(ray.collide(start,sliding,start),false)
  assert.equal(ray.collide(start,floor,pose(0,0)),false)
  assert.equal(ray.collide_with_motion(start,v(0,-10),floor,pose(0,15),v(0,-10)),false)
  assert.equal(ray.collide(pose(0,0,-Math.PI/2),rect(2,12),pose(10,0)),true)
})

test('only opted-in separation rays sweep, and a reused miss keeps its previous contact geometry',()=>{
  const {actor,body,tree}=make()
  const ray=new SeparationRayShape2D(12)
  actor.get_child(0).shape=ray
  body.position=v(0,18)
  attach(body,new CollisionShape2D()).shape=rect(30,4)
  tree.physicsStep()
  const p=new PhysicsTestMotionParameters2D(),out=new PhysicsTestMotionResult2D(),rid=actor.get_rid()
  p.motion=v(0,10);p.margin=.08
  assert.equal(PhysicsServer2D.body_test_motion(rid,p,out),false)
  assert.equal(out.get_collision_safe_fraction(),0)
  p.collide_separation_ray=true
  assert.equal(PhysicsServer2D.body_test_motion(rid,p,out),true)
  assert.equal(out.get_collision_safe_fraction(),.3984375)
  const prior=out.get_collision_normal()
  p.exclude_bodies=[body.get_rid()]
  assert.equal(PhysicsServer2D.body_test_motion(rid,p,out),false)
  assert.equal(out.get_collider(),null)
  assert.equal(out.get_collider_id(),0)
  assert.deepEqual(out.get_collision_normal(),prior)
  assert.equal(out.get_collider_rid(),body.get_rid())
  p.exclude_bodies=[];p.collide_separation_ray=false
  ray.slide_on_slope=true
  assert.equal(PhysicsServer2D.body_test_motion(rid,p,out),true)
})

test('world boundaries stay unbounded through transform edits and finite shape replacements',()=>{
  const {state,body,ray,tree}=make()
  const edge=attach(body,new CollisionShape2D())
  const wall=new WorldBoundaryShape2D(v(0,-1),4)
  edge.shape=wall
  tree.physicsStep()
  for(const x of [-1e7,0,1e7]){
    const hit=ray(x)
    assert.equal(hit.get('collider'),body)
    assert.equal(hit.get('position').y,-4)
  }
  const query=new PhysicsShapeQueryParameters2D()
  query.collision_mask=1
  query.shape=new CircleShape2D(4)
  query.transform=pose(0,-24)
  query.motion=v(0,32)
  assert.deepEqual([...state.cast_motion(query)],[.5,.50390625])
  edge.shape=rect(5,8)
  assert.equal(ray(1e7).size,0)
  assert.equal(ray(0).get('position').y,-4)
  edge.shape=wall
  edge.rotation=Math.PI/2
  body.position=v(15,0)
  tree.physicsStep()
  const rotated=state.intersect_ray(PhysicsRayQueryParameters2D.create(v(60,0),v(0,0),1))
  assert.ok(Math.abs(rotated.get('position').x-19)<1e-4)
  assert.ok(Math.abs(rotated.get('normal').x-1)<1e-6)
  assert.equal(wall.collide(pose(0,0),wall,pose(0,0)),false)
  const copy=wall.duplicate()
  copy.distance=-12
  assert.equal(wall.distance,4)
})

test('half-space contacts agree with support radii and exclude exact tangency',()=>{
  const ball=new CircleShape2D(3),box=rect(4,6)
  for(let i=0;i<80;i++){
    const theta=i*Math.PI/40,n=v(Math.cos(theta),Math.sin(theta))
    const plane=new WorldBoundaryShape2D(n,2)
    for(const [item,radius] of [[ball,3],[box,2*Math.abs(n.x)+3*Math.abs(n.y)]]){
      for(const d of [-.125,.125]){
        const point=n.times(2+radius+d),local=pose(point.x,point.y)
        const contacts=item.collide_and_get_contacts(local,plane,pose(0,0))
        assert.equal(contacts.length>0,d<0)
        if(contacts.length){
          const depth=contacts[1].minus(contacts[0])
          assert.ok(depth.minus(n.times(-d)).length()<1e-5)
        }
      }
    }
  }
  const flat=new WorldBoundaryShape2D()
  assert.equal(flat.collide(pose(0,0),box,pose(0,-3)),false)
  assert.equal(flat.collide(pose(0,0),ball,pose(0,-3)),false)
})

test('orientation and margins select the blocking surface without affecting direct rays',()=>{
  const {actor,body,tree,ray}=make()
  const face=attach(body,new CollisionShape2D())
  face.shape=rect(40,6)
  face.one_way_collision=true
  tree.physicsStep()
  const contact=new KinematicCollision2D()
  assert.equal(actor.test_move(pose(0,-12),v(0,24),contact),true)
  assert.equal(contact.get_collider_shape(),face)
  assert.equal(actor.test_move(pose(0,12),v(0,-24)),false)
  assert.equal(actor.test_move(pose(0,-4),v(),contact,.08,true),false)
  face.one_way_collision_margin=3
  assert.equal(actor.test_move(pose(0,-4),v(),contact,.08,true),true)
  face.one_way_collision_direction=v(0,-8)
  assert.deepEqual(face.one_way_collision_direction,v(0,-1))
  assert.equal(actor.test_move(pose(0,-12),v(0,24)),false)
  assert.equal(actor.test_move(pose(0,12),v(0,-24)),true)
  assert.equal(ray(0).get('position').y,-3)
  face.rotation=Math.PI/2
  tree.physicsStep()
  assert.equal(actor.test_move(pose(-12,0),v(24)),true)
  assert.equal(actor.test_move(pose(12,0),v(-24)),false)
  assert.throws(()=>{face.one_way_collision_direction=v()},RangeError)
  assert.throws(()=>{face.one_way_collision_margin=-1},RangeError)
})

test('segment chains preserve a single shape index and an empty interior',()=>{
  const {state,body,ray}=make()
  const fence=attach(body,new CollisionPolygon2D())
  fence.build_mode=1
  fence.polygon=[v(-8,-4),v(8,-4),v(8,4),v(-8,4)]
  const owner=body.get_shape_owners()[0],resource=body.shape_owner_get_shape(owner,0)
  assert.equal(body.shape_owner_get_shape_count(owner),1)
  assert.ok(resource instanceof ConcavePolygonShape2D)
  assert.deepEqual(resource.segments.slice(-2),[v(-8,4),v(-8,-4)])
  const pt=new PhysicsPointQueryParameters2D()
  assert.equal(state.intersect_point(pt).length,0)
  assert.equal(ray(0).get('shape'),0)
  const all=new PhysicsShapeQueryParameters2D()
  all.shape=rect(25,25);all.collision_mask=1
  assert.equal(state.intersect_shape(all).length,1)
  assert.equal(all.shape.collide(pose(0,0),resource,pose(0,0)),true)
  assert.equal(rect(2,2).collide(pose(0,0),resource,pose(0,0)),false)
  fence.build_mode=0
  assert.equal(state.intersect_point(pt).length,1)
  const lines=new ConcavePolygonShape2D()
  assert.throws(()=>{lines.segments=[v()]},RangeError)
  assert.throws(()=>{lines.segments=[v(),v()]},RangeError)
  lines.segments=[v(-1,0),v(1,0)]
  const copy=lines.duplicate()
  lines.segments=[]
  assert.equal(copy.segments.length,2)
})

test('manual owners retain insertion order across interleaved shapes and removals',()=>{
  const {body,ray}=make()
  const child=attach(body,new CollisionShape2D())
  child.shape=rect(4,4)
  const initial=body.get_shape_owners()[0],a=body.create_shape_owner(body),b=body.create_shape_owner(null)
  body.shape_owner_set_transform(a,pose(10,0))
  body.shape_owner_set_transform(b,pose(-10,0))
  const small=rect(2,2),large=rect(4,4)
  body.shape_owner_add_shape(a,small)
  body.shape_owner_add_shape(b,small)
  body.shape_owner_add_shape(a,large)
  assert.equal(body.get_child_count(),1)
  assert.equal(body.shape_owner_get_owner(initial),child)
  assert.equal(body.shape_owner_get_owner(b),null)
  assert.equal(body.shape_owner_get_shape_index(a,1),3)
  assert.equal(PhysicsServer2D.body_get_shape(body.get_rid(),3),large.get_rid())
  assert.equal(ray(10).get('shape'),3)
  body.shape_owner_remove_shape(a,0)
  assert.equal(ray(10).get('shape'),2)
  assert.equal(body.shape_find_owner(1),b)
  body.shape_owner_set_transform(initial,pose(0,5))
  body.shape_owner_set_disabled(initial,true)
  assert.equal(child.disabled,false)
  assert.deepEqual(child.position,v())
  assert.equal(ray(0).size,0)
  body.shape_owner_set_disabled(initial,false)
  assert.ok(Math.abs(ray(0).get('position').y-3)<1e-5)
  body.shape_owner_clear_shapes(b)
  assert.equal(ray(-10).size,0)
  body.remove_shape_owner(initial)
  assert.equal(body.shape_find_owner(0),a)
  assert.equal(body.get_child_count(),1)
  assert.equal(ray(0).size,0)
})

test('new proxies become visible when the physics callback drains',()=>{
  const {body,tree,ray}=make()
  const id=body.create_shape_owner(null)
  tree.physics_frame.connect(()=>{
    if(tree.ticks===1)body.shape_owner_add_shape(id,rect(8,6))
    else {
      body.shape_owner_set_disabled(id,true)
      body.shape_owner_set_disabled(id,false)
    }
    assert.equal(ray(0).size,0)
  })
  tree.physicsStep()
  assert.equal(ray(0).get('position').y,-3)
  tree.physicsStep()
  assert.equal(ray(0).get('position').y,-3)
})

test('a character re-enabling its own local shape can immediately test movement',()=>{
  const {actor,body,tree,ray}=make()
  const obstacle=attach(body,new CollisionShape2D())
  obstacle.shape=rect(40,6)
  const foot=actor.get_child(0)
  foot.disabled=true
  tree.physics_frame.connect(()=>{
    assert.equal(actor.test_move(pose(0,-12),v(0,24)),false)
    foot.disabled=false
    obstacle.disabled=true
    obstacle.disabled=false
    assert.equal(ray(0).size,0)
    assert.equal(actor.test_move(pose(0,-12),v(0,24)),true)
    assert.equal(ray(0).get('position').y,-3)
  })
  tree.physicsStep()
})

test('normalized priority favors the stronger wall and direct server writes leave scene values untouched',()=>{
  const {actor,body,tree}=make(),floor=attach(body.get_parent(),new StaticBody2D())
  body.position=v(5,0);floor.position=v(0,5)
  attach(body,new CollisionShape2D()).shape=rect(6,36)
  attach(floor,new CollisionShape2D()).shape=rect(36,6)
  tree.physicsStep()
  const c=new KinematicCollision2D(),rid=body.get_rid()
  for(const [p,x,y] of [[.1,-.487872,-1.075967],[1,-1.057927,-1.057927],[4,-1.075696,-.809285]]){
    body.collision_priority=p
    assert.ok(actor.test_move(pose(0,0),v(),c,.08,true))
    assert.ok(Math.abs(c.get_travel().x-x)<.0001)
    assert.ok(Math.abs(c.get_travel().y-y)<.0001)
  }
  PhysicsServer2D.body_set_collision_priority(rid,.5)
  assert.equal(PhysicsServer2D.body_get_collision_priority(rid),.5)
  assert.equal(body.collision_priority,4)
  assert.ok(actor.test_move(pose(0,0),v(),c,.08,true))
  assert.ok(c.get_travel().x>c.get_travel().y)
  assert.throws(()=>{body.collision_priority=0},RangeError)
})
