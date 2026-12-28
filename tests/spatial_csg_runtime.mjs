import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {Vector2,Vector3} from '../dist/value.js'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {cross,dot} from '../dist/spatial/math.js'

const scene={nodes:[{name:'Scene',path:'.',type:'Node3D',props:[]}],connections:[]}
function world(){
  return new SpatialGame({project:{fps:60,entry:'scene',width:800,height:600},autoloads:[],scenes:{scene},
    lineage:{},textures:{},catalog:{},aliases:{},translations:{},dataFiles:{}},{classes:[],bind:()=>[]}).startGame()
}
const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const near=(a,b,tolerance=1e-5)=>assert.ok(Math.abs(a-b)<tolerance,a+' vs '+b)
function volume(node){
  const p=node.bake_static_mesh().get_faces()
  let total=0
  for(let i=0;i<p.length;i+=3)total-=dot(p[i],cross(p[i+1],p[i+2]))
  return total/6
}
const game=world(),root=game.tree.current_scene,make=kind=>game.makeNative(kind),tick=()=>game.step(1/60)
function add(type,parent=root){
  const node=make(type)
  parent.add_child(node)
  return node
}
const shapes=['Box','Sphere','Cylinder','Torus','Polygon','Mesh','Combiner'].map(kind=>add('CSG'+kind+'3D'))
assert.equal(shapes[0].bake_static_mesh(),null)
tick()
for(const [i,count] of [36,360,96,288,36,0,0].entries()){
  const node=shapes[i],mesh=node.bake_static_mesh()
  assert.equal(mesh.get_faces().length,count,node.$kind)
  assert.equal(node.get_meshes()[1],mesh)
  assert.equal(node.bake_collision_shape().get_faces().length,count)
  if(!count)continue
  const arrays=mesh.surface_get_arrays(0)
  assert.equal(arrays[0].length,count)
  assert.equal(arrays[1].length,count)
  assert.equal(arrays[2].length,count*4)
  assert.equal(arrays[4].length,count)
  assert.equal(arrays[12],null)
  assert.ok(arrays[2].every(Number.isFinite))
  for(const n of arrays[1])near(dot(n,n),1)
  assert.ok(volume(node)>0)
}
const [box,ball,pin,ring,poly,tile]=shapes
ball.radial_segments=2;ball.rings=0
assert.equal(ball.radial_segments,4);assert.equal(ball.rings,1)
ball.rings=6
box.set_flip_faces(true);box.calculate_tangents=false
pin.cone=true;ring.inner_radius=ring.outer_radius
poly.polygon=[new Vector2(0,0),new Vector2(0,2),new Vector2(1,1),new Vector2(2,2),new Vector2(2,0)]
tile.mesh=make('BoxMesh')
tick()
near(volume(box),-1)
assert.equal(box.bake_static_mesh().surface_get_arrays(0)[2],null)
assert.equal(pin.bake_static_mesh().get_faces().length,48)
assert.equal(ring.bake_static_mesh().get_surface_count(),0)
near(volume(poly),3)
near(volume(tile),1)
box.flip_faces=false
box.autosmooth=true
box.smoothing_angle=45
tick()
const sharp=box.bake_static_mesh().surface_get_arrays(0)[1]
assert.ok(sharp.every(n=>Math.max(Math.abs(n.x),Math.abs(n.y),Math.abs(n.z))===1))
box.smoothing_angle=120
tick()
const soft=box.bake_static_mesh().surface_get_arrays(0)[1]
assert.ok(soft.every(n=>Math.max(Math.abs(n.x),Math.abs(n.y),Math.abs(n.z))<1))
tile.mesh.size=v(2,2,2)
tick()
near(volume(tile),8)
const empty=shapes[6],first=add('CSGBox3D',empty)
first.operation=2
tick()
near(volume(empty),0)
first.operation=0
const group=add('CSGCombiner3D'),wall=add('CSGBox3D',group),cut=add('CSGBox3D',group)
wall.size=v(4,2,2)
wall.material=make('StandardMaterial3D')
cut.size=v(1,1,5);cut.operation=2;cut.material=make('StandardMaterial3D')
group.use_collision=true
group.collision_layer=2
group.set_collision_mask_value(32,true)
assert.equal(group.get_collision_mask(),0x80000001)
assert.equal(group.get_collision_mask_value(32),true)
tick()
near(volume(group),14)
assert.equal(group.bake_static_mesh().get_surface_count(),2)
assert.equal(group.get_active_material(0),wall.material)
assert.equal(group.get_active_material(1),cut.material)
assert.equal(cut.bake_static_mesh(),null)
assert.equal(cut.bake_collision_shape(),null)
const baked=group.bake_collision_shape(),original=group.bake_static_mesh()
const recycled=add('CSGMesh3D')
recycled.mesh=original
tick()
near(volume(recycled),14)
assert.equal(recycled.bake_static_mesh().get_surface_count(),2)
assert.notEqual(group.bake_collision_shape(),baked)
assert.equal(baked.get_faces().length,original.get_faces().length)
const space=game.physics.direct_space_state
function ray(x,mask=2,from=4,exclude=[]){
  const q=make('PhysicsRayQueryParameters3D')
  q.from=v(x,0,from);q.to=v(x,0,-4);q.collision_mask=mask;q.exclude=exclude
  return space.intersect_ray(q)
}
assert.ok(ray(0).is_empty())
const hit=ray(1)
assert.equal(hit.get('collider'),group)
assert.equal(hit.get('collider_id'),group.get_instance_id())
assert.equal(hit.get('shape'),0)
assert.ok(hit.get('face_index')>=0)
assert.ok(ray(1,2,4,[hit.get('rid')]).is_empty())
assert.ok(ray(1,2,0).is_empty())
assert.ok(ray(1,1).is_empty())
near(hit.get('position').z,1)
near(hit.get('normal').z,1)
const actor=add('CharacterBody3D'),actorShape=add('CollisionShape3D',actor)
actorShape.shape=make('SphereShape3D');actorShape.shape.radius=.1
actor.collision_mask=2
actor.position=v(0,0,4)
assert.equal(actor.move_and_collide(v(0,0,-8)),null)
actor.position=v(1,0,4)
const motion=actor.move_and_collide(v(0,0,-8))
assert.equal(motion.get_collider(),group);near(actor.position.z,1.101,.0002)
actor.free()
const fixed=add('StaticBody3D'),shape=add('CollisionShape3D',fixed)
fixed.collision_layer=4
shape.shape=baked.duplicate()
assert.ok(ray(0,4).is_empty());assert.equal(ray(1,4).get('collider'),fixed)
shape.shape.backface_collision=true
assert.equal(ray(1,4,0).get('collider'),fixed)
shape.shape.set_faces([])
assert.ok(ray(1,4).is_empty())
shape.shape=baked
const cast=add('RayCast3D')
cast.position=v(1,0,4);cast.target_position=v(0,0,-8);cast.collision_mask=2
cast.force_raycast_update()
assert.equal(cast.get_collider(),group)
assert.equal(cast.get_collision_face_index(),hit.get('face_index'))
const query=make('PhysicsShapeQueryParameters3D')
query.shape=make('SphereShape3D');query.shape.radius=.1;query.collision_mask=2
query.transform=group.transform.translated(v(1,0,1.05))
assert.equal(space.intersect_shape(query).length,1)
query.transform=group.transform.translated(v(0,0,1.05))
assert.equal(space.intersect_shape(query).length,0)
group.position=v(1)
tick()
assert.equal(group.bake_static_mesh(),original)
assert.ok(ray(1).is_empty())
assert.equal(ray(0).get('collider'),group)
group.position=v()
cut.hide()
assert.equal(group.bake_static_mesh(),original)
tick()
near(volume(group),16)
assert.equal(ray(0).get('collider'),group)
assert.ok(ray(0,4).is_empty())
const sensor=add('Area3D'),sensorShape=add('CollisionShape3D',sensor)
sensor.collision_mask=2
sensor.position=v(0,0,1.05)
sensorShape.shape=make('SphereShape3D');sensorShape.shape.radius=.1
tick();tick()
assert.deepEqual(sensor.get_overlapping_bodies(),[group])
group.use_collision=false
assert.equal(game.globals.$ids.instance_from_id(group.get_instance_id()),group)
assert.equal(sensor.overlaps_body(group),false)
sensor.free()
assert.ok(ray(0).is_empty())
cut.show()
cut.rotation_degrees=v(0,0,45)
tick()
near(volume(group),14)
cut.rotation=v();cut.position=v(1);cut.operation=1
tick()
near(volume(group),2)
near(group.get_aabb().position.x,.5)
group.remove_child(cut)
tick()
near(volume(group),16);near(volume(cut),5)
group.add_child(cut)
cut.size=wall.size
for(const [op,volumes] of [[0,[16,20,24,32,32]],[1,[16,12,8,0,0]],[2,[0,4,8,16,16]]]){
  cut.operation=op
  for(const [i,x] of [0,1,2,4,5].entries()){
    cut.position=v(x)
    tick()
    near(volume(group),volumes[i])
  }
}
// Nested operands, scaled and rotated in their parent's frame. The round
// subtraction goes through the cube and leaves a real, queryable opening.
const round=add('CSGCombiner3D',group),drill=add('CSGCylinder3D',round)
cut.hide()
drill.height=6;drill.radius=.5;drill.sides=12
round.operation=2;round.rotation_degrees=v(90);round.scale=v(1.5,1,1)
group.use_collision=true
tick()
near(volume(group),16-2*.75*1.5,.00005)
assert.ok(ray(0).is_empty())
assert.equal(ray(1).get('collider'),group)
recycled.mesh=group.bake_static_mesh()
tick()
near(volume(recycled),volume(group),.00005)
const curved=add('CSGSphere3D',group)
round.hide()
curved.radius=1.2
curved.operation=2
curved.rotation_degrees=v(13,27,34)
tick()
recycled.mesh=group.bake_static_mesh()
tick()
near(volume(recycled),volume(group),.0001)
group.free()
assert.ok(ray(1).is_empty())
console.log('PASS CSG primitives, deferred rebuilds, booleans, collision queries and baked resource reuse')

function rejects(kind,setup,reason){
  const bad=world(),n=bad.makeNative('CSG'+kind+'3D')
  bad.tree.current_scene.add_child(n)
  assert.throws(()=>{setup(n,bad);bad.step(1/60)},reason)
}
rejects('Mesh',(n,g)=>{n.mesh=g.makeNative('QuadMesh')},/closed/)
rejects('Polygon',n=>{n.mode=2;n.path_node='../Missing'},/Path3D/)
rejects('Polygon',n=>{n.polygon=[new Vector2(),new Vector2(1,1),new Vector2(1,0),new Vector2(0,1)]},/outline/)
rejects('Box',n=>{n.operation=7},/operation/)
rejects('Sphere',n=>{n.radial_segments=1000000},/triangles/)
assert.throws(()=>baked.set_faces([v()]),/complete finite triangles/)
console.log('PASS CSG unsupported geometry and workload diagnostics')

if(process.argv[2]){
  const {createGame}=await import(pathToFileURL(process.argv[2]))
  const expected=JSON.parse(readFileSync(process.argv[3],'utf8')),exported=createGame().startGame()
  const lab=exported.tree.current_scene
  const advance=()=>{for(let i=0;i<3;i++)exported.step(1/60)}
  const authored=lab.get_node('Baked').bake_static_mesh()
  advance()
  assert.equal(lab.get_node('Baked').bake_static_mesh(),authored)
  const trace=[lab.sample(),lab.edit()]
  advance()
  assert.notEqual(lab.get_node('Baked').bake_static_mesh(),authored)
  trace.push(lab.sample())
  lab.intersect()
  advance()
  trace.push(lab.finish())
  assert.equal(trace.length,expected.length)
  for(const [phase,actual] of trace.entries()){
    assert.equal(actual.length,expected[phase].length)
    for(const [i,a] of actual.entries()){
      const b=expected[phase][i]
      if(typeof b==='number'){
        // Native Manifold welds nearby vertices. Only the signed volumes
        // of tessellated primitives need a larger numeric tolerance.
        const tolerance=(phase===0||phase===2)&&[37,46,55,64].includes(i)?.00005:.000005
        assert.ok(typeof a==='number'&&Math.abs(a-b)<tolerance,phase+' ['+i+'] '+a+' vs '+b)
      }else assert.equal(a,b,phase+' ['+i+']')
    }
  }
  console.log('PASS stock Godot and exported CSG runtime',trace.flat().length,'values')
}
