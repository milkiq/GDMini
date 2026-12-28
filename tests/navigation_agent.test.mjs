import test from 'node:test'
import assert from 'node:assert/strict'
import {NavigationAgent2D,NavigationObstacle2D,NavigationPathQueryParameters2D,NavigationPathQueryResult2D,
  NavigationPolygon,NavigationRegion2D,NavigationServer2D as nav,Node2D,SceneTree,Transform2D,Vector2,packedType} from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y)
const box={vertices:[[0,0],[20,0],[20,20],[0,20]],faces:[[0,1,2,3]]}
function scene(){
  const tree=new SceneTree(),root=new Node2D(),actor=new Node2D(),agent=new NavigationAgent2D()
  const mesh=new NavigationPolygon({mesh:box,outlines:[],raster:1,margin:1,connect:true})
  const regions=[]
  for(let i=0;i<3;i++){
    const r=new NavigationRegion2D()
    r.name='Area'+i
    r.navigation_polygon=mesh
    r.position=v(i*20)
    regions.push(r)
    root.add_child(r)
  }
  actor.name='Actor'
  actor.position=v(5,10)
  agent.path_desired_distance=.5
  agent.target_desired_distance=1
  agent.path_max_distance=6
  root.add_child(actor)
  actor.add_child(agent)
  tree.mount(root)
  tree.physicsStep()
  const map=actor.get_world_2d().navigation_map
  return {tree,root,map,regions,actor,agent}
}

test('navigation shares a World2D without a motion provider and remains local to each tree',()=>{
  const {tree,root,map,regions,agent,actor}=scene()
  assert.equal(root.get_world_2d(),actor.get_world_2d())
  assert.equal(agent.get_navigation_map(),map)
  assert.equal(regions[0].get_navigation_map(),map)
  assert.notEqual(scene().map,map)
  assert.deepEqual(nav.map_get_regions(map),regions.map(r=>r.get_rid()))
  assert.deepEqual(nav.map_get_agents(map),[agent.get_rid()])
  assert.equal(nav.map_get_closest_point_owner(map,v(30,12)),regions[1].get_rid())
  assert.deepEqual(regions[1].get_bounds().position,v(20))
  const before=nav.map_get_iteration_id(map)
  regions[1].enabled=false
  tree.physicsStep()
  assert.ok(nav.map_get_iteration_id(map)>before)
  assert.deepEqual(nav.map_get_path(map,v(5,10),v(55,10),true),[v(5,10),v(20,10)])
  agent.avoidance_enabled=true
  assert.equal(agent.get_avoidance_enabled(),true)
  assert.throws(()=>agent.set_navigation_map(scene().map),/Custom/)
  actor.remove_child(agent)
  assert.deepEqual(nav.map_get_agents(map),[agent.get_rid()])
  tree.physicsStep()
  assert.deepEqual(nav.map_get_agents(map),[])
  assert.equal(agent.get_navigation_map(),null)
})

test('query metadata follows path clipping and simplification, callbacks see complete results',()=>{
  const {map,regions}=scene()
  const q=new NavigationPathQueryParameters2D(),r=new NavigationPathQueryResult2D()
  q.map=map
  q.start_position=v(5,10);q.target_position=v(55,10)
  let called=0
  nav.query_path(q,r,()=>{called++;assert.equal(r.path_length,50)})
  assert.equal(called,1)
  assert.deepEqual(r.path,[v(5,10),v(20,10),v(40,10),v(55,10)])
  assert.equal(packedType(r.path),35)
  assert.equal(packedType(r.path_types),30)
  assert.equal(packedType(r.path_owner_ids),31)
  assert.deepEqual(r.path_types,[0,0,0,0])
  assert.deepEqual(r.path_rids,[regions[0],regions[0],regions[1],regions[2]].map(x=>x.get_rid()))
  assert.deepEqual(r.path_owner_ids,[regions[0],regions[0],regions[1],regions[2]].map(x=>x.get_instance_id()))
  r.path.length=0
  assert.equal(r.path.length,4)
  q.simplify_path=true
  nav.query_path(q,r)
  assert.deepEqual(r.path,[v(5,10),v(55,10)])
  assert.deepEqual(r.path_rids,regions.filter((_,i)=>i!==1).map(x=>x.get_rid()))
  q.simplify_path=false;q.path_return_max_length=21
  nav.query_path(q,r)
  assert.deepEqual(r.path,[v(5,10),v(20,10),v(26,10)])
  assert.equal(r.path_length,21)
  r.reset()
  assert.equal(r.path_length,21)
  assert.deepEqual(r.path,[])
  q.path_return_max_length=0;q.metadata_flags=2;q.excluded_regions=[regions[1].get_rid()]
  nav.query_path(q,r)
  assert.deepEqual(r.path,[v(5,10),v(20,10)])
  assert.equal(r.path_rids.length,2)
  assert.deepEqual(r.path_types,[])
  assert.deepEqual(r.path_owner_ids,[])
  q.navigation_layers=2
  nav.query_path(q,r)
  assert.deepEqual(r.path,[])
  assert.equal(r.path_length,0)
})

test('waypoints are delivered once, target is separate from arrival at an inaccessible destination',()=>{
  const {agent,actor}=scene()
  const events=[]
  agent.path_changed.connect(()=>events.push('path'))
  agent.waypoint_reached.connect(d=>events.push(d.get('position').x))
  agent.target_reached.connect(()=>events.push('target'))
  agent.navigation_finished.connect(()=>events.push('finish'))
  assert.ok(agent.is_navigation_finished())
  agent.target_position=v(35,10)
  assert.deepEqual(agent.get_next_path_position(),v(20,10))
  assert.deepEqual(agent.get_next_path_position(),v(20,10))
  actor.position=v(20,10)
  assert.deepEqual(agent.get_next_path_position(),v(35,10))
  actor.position=v(35,10)
  assert.ok(agent.is_navigation_finished())
  assert.deepEqual(events,['path',5,20,35,'target','finish'])
  events.length=0
  agent.target_position=v(80,10)
  assert.equal(agent.is_target_reachable(),false)
  assert.deepEqual(agent.get_final_position(),v(60,10))
  actor.position=v(40,10);agent.get_next_path_position()
  actor.position=v(60,10)
  assert.ok(agent.is_navigation_finished())
  assert.ok(!agent.is_target_reached())
  assert.deepEqual(events,['path',35,40,60,'finish'])
})

test('repath after deviation and retargeting from a signal cannot advance the stale path',()=>{
  const {agent,actor}=scene()
  let count=0
  agent.path_changed.connect(()=>count++)
  agent.target_position=v(55,10)
  assert.deepEqual(agent.get_next_path_position(),v(20,10))
  actor.position=v(45,10)
  assert.deepEqual(agent.get_next_path_position(),v(55,10))
  assert.equal(count,2)
  agent.waypoint_reached.connect(()=>{if(count===3)agent.target_position=v(48,10)})
  agent.target_position=v(5,10)
  agent.get_next_path_position()
  assert.ok(agent.get_next_path_position().minus(v(48,10)).length()<1e-5)
  assert.equal(count,4)
})

function rectangle(width=20){
  const poly=new NavigationPolygon()
  poly.vertices=[v(),v(width),v(width,20),v(0,20)]
  poly.add_polygon([0,1,2,3])
  return poly
}

test('polygon collections are copied, explicit submissions invalidate only their own regions',()=>{
  const {tree,map,regions}=scene(),poly=rectangle()
  const indices=poly.get_polygon(0),points=poly.vertices
  indices.pop();points[1]=v(500)
  assert.deepEqual(poly.get_polygon(0),[0,1,2,3])
  assert.deepEqual(poly.vertices[1],v(20))
  assert.equal(packedType(poly.vertices),35)
  assert.equal(packedType(poly.get_polygon(0)),30)
  const a=regions[0],b=regions[1]
  a.navigation_polygon=poly;b.navigation_polygon=poly
  tree.physicsStep()
  const before=nav.map_get_iteration_id(map)
  poly.vertices=rectangle(10).vertices
  tree.physicsStep()
  assert.equal(nav.map_get_iteration_id(map),before)
  assert.deepEqual(nav.region_get_bounds(a.get_rid()).size,v(20,20))
  a.navigation_polygon=poly
  tree.physicsStep()
  assert.deepEqual(nav.region_get_bounds(a.get_rid()).size,v(10,20))
  assert.deepEqual(nav.region_get_bounds(b.get_rid()).size,v(20,20))
  poly.emit_changed()
  tree.physicsStep()
  assert.deepEqual(nav.region_get_bounds(b.get_rid()).size,v(10,20))
  poly.add_outline(poly.vertices)
  const copy=poly.duplicate()
  poly.clear()
  assert.equal(poly.get_polygon_count(),0)
  assert.equal(poly.get_outline_count(),1)
  assert.equal(copy.get_polygon_count(),1)
  copy.clear_outlines()
  poly.make_polygons_from_outlines()
  tree.physicsStep()
  assert.equal(poly.get_polygon_count(),1)
  assert.deepEqual(nav.region_get_bounds(a.get_rid()).size,v(10,20))
  poly.clear_polygons()
  assert.equal(poly.vertices.length,4)
})

test('custom maps apply server commands at synchronization and expose margin connections',()=>{
  const tree=new SceneTree(),root=new Node2D(),server=nav.forTree(tree)
  tree.mount(root)
  const world=root.get_world_2d().navigation_map,map=server.map_create()
  const a=server.region_create(),b=server.region_create(),poly=rectangle()
  const changes=[]
  server.map_changed.connect(id=>{if(id===map)changes.push(server.map_get_iteration_id(map))})
  for(const r of [a,b]){
    server.region_set_navigation_polygon(r,poly)
    server.region_set_map(r,map)
  }
  server.region_set_transform(b,new Transform2D(0,v(20.5)))
  server.map_set_cell_size(map,2)
  server.map_set_merge_rasterizer_cell_scale(map,.05)
  assert.deepEqual(server.map_get_regions(map),[])
  tree.physicsStep()
  assert.deepEqual(server.map_get_regions(map),[a,b])
  assert.equal(server.map_get_iteration_id(map),0)
  server.map_force_update(map)
  assert.equal(server.map_get_cell_size(map),2)
  assert.equal(server.map_get_merge_rasterizer_cell_scale(map),Math.fround(.05))
  assert.equal(server.region_get_connections_count(a),1)
  assert.deepEqual(server.region_get_connection_pathway_start(a,0),v(20.25,20))
  assert.deepEqual(server.region_get_connection_pathway_end(a,0),v(20.25,0))
  const route=()=>server.map_get_path(map,v(2,10),v(35,10),true)
  assert.deepEqual(route().at(-1),v(35,10))
  server.map_set_active(map,true)
  server.map_set_edge_connection_margin(map,.25)
  assert.deepEqual(route().at(-1),v(35,10))
  tree.physicsStep()
  assert.deepEqual(route().at(-1),v(20,10))
  assert.equal(server.region_get_connections_count(a),0)
  server.region_set_map(b,world)
  server.region_set_navigation_layers(b,2)
  server.region_set_owner_id(b,42)
  server.map_force_update(world)
  assert.equal(server.region_get_owner_id(b),42)
  assert.deepEqual(server.map_get_regions(world),[b])
  assert.deepEqual(server.map_get_path(world,v(23,10),v(25,10),true),[])
  assert.equal(server.region_owns_point(b,v(2,10)),true)
  server.free_rid(a)
  server.map_force_update(map)
  assert.deepEqual(changes,[1,2,3])
  assert.deepEqual(server.map_get_regions(map),[])
  assert.throws(()=>server.region_get_map(a),/region RID/)
  server.free_rid(map)
  server.map_force_update(world)
  assert.deepEqual(server.get_maps(),[world])
  assert.throws(()=>server.map_get_iteration_id(map),/map RID/)
})

test('region travel costs select the same alternate corridor as Godot 4.8',()=>{
  const tree=new SceneTree(),server=nav.forTree(tree),map=server.map_create(),regions=[]
  for(let i=0;i<6;i++){
    const id=server.region_create()
    server.region_set_map(id,map)
    server.region_set_transform(id,new Transform2D(0,v(20*(i%3),20*Math.floor(i/3))))
    server.region_set_navigation_polygon(id,rectangle())
    regions.push(id)
  }
  const route=()=>{server.map_force_update(map);return server.map_get_path(map,v(5,10),v(55,10),false)}
  const direct=[v(5,10),v(20,10),v(40,10),v(55,10)]
  assert.deepEqual(route(),direct)
  server.region_set_travel_cost(regions[1],10)
  assert.deepEqual(route(),[v(5,10),v(10,20),v(20,30),v(40,30),v(50,20),v(55,10)])
  server.region_set_travel_cost(regions[1],1)
  server.region_set_enter_cost(regions[1],10)
  assert.deepEqual(route(),direct)
})

test('velocity avoidance follows layers, radius, forced state and pause',()=>{
  const {tree,agent,map,root,actor}=scene()
  const obstacle=new NavigationObstacle2D(),values=[]
  obstacle.radius=10;obstacle.position=v(45,10)
  root.add_child(obstacle)
  agent.avoidance_enabled=true
  agent.velocity=v(150,0)
  agent.velocity_computed.connect(value=>values.push(value))
  tree.physicsStep()
  assert.deepEqual(values,[v()])
  assert.deepEqual(nav.map_get_obstacles(map),[obstacle.get_rid()])
  assert.equal(nav.map_get_agents(map).length,2)
  agent.target_position=v(55,10)
  tree.physicsStep();tree.physicsStep()
  assert.deepEqual(values.slice(1),[v(10),v(15)])
  agent.avoidance_mask=2
  tree.physicsStep()
  assert.deepEqual(values.at(-1),v(100))
  obstacle.avoidance_layers=2
  agent.set_velocity_forced(v())
  tree.physicsStep()
  assert.deepEqual(values.at(-1),v(10))
  assert.deepEqual(agent.velocity,v(150))
  const count=values.length
  tree.paused=true;tree.physicsStep()
  assert.equal(values.length,count)
  tree.paused=false
  obstacle.avoidance_enabled=false
  tree.physicsStep()
  assert.deepEqual(values.at(-1),v(100))
  agent.avoidance_enabled=false
  assert.equal(nav.agent_has_avoidance_callback(agent.get_rid()),false)
  assert.deepEqual(actor.position,v(5,10))
})

test('server avoidance callbacks receive completed velocities, wall projection and hidden-agent cleanup',()=>{
  const tree=new SceneTree(),server=nav.forTree(tree),root=new Node2D()
  tree.mount(root)
  const map=root.get_world_2d().navigation_map,a=server.agent_create(),b=server.obstacle_create()
  server.agent_set_map(a,map);server.obstacle_set_map(b,map)
  server.agent_set_avoidance_enabled(a,true);server.obstacle_set_avoidance_enabled(b,true)
  server.agent_set_max_neighbors(a,0)
  server.agent_set_radius(a,5)
  server.agent_set_time_horizon_obstacles(a,1)
  server.agent_set_velocity(a,v(80,4))
  server.obstacle_set_vertices(b,[v(25,-30),v(25,30)])
  const results=[]
  server.agent_set_avoidance_callback(a,value=>results.push(value))
  server.map_force_update(map)
  assert.deepEqual(server.agent_get_velocity(a),v(80,4))
  assert.equal(server.map_get_agents(map).length,2)
  tree.physicsStep()
  assert.deepEqual(results,[v(20,4)])
  tree.physicsStep()
  assert.ok(results[1].minus(v(19.66667,4)).length()<1e-5)
  server.agent_set_paused(a,true)
  server.free_rid(b);tree.physicsStep()
  assert.deepEqual(server.map_get_obstacles(map),[])
  assert.deepEqual(server.map_get_agents(map),[a])
  assert.equal(results.length,2)
  server.agent_set_paused(a,false)
  tree.physicsStep()
  assert.deepEqual(results.at(-1),v(80,4))
  server.free_rid(a);tree.physicsStep()
  assert.deepEqual(server.map_get_agents(map),[])
})
