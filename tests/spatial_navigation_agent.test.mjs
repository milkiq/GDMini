import test from 'node:test'
import assert from 'node:assert/strict'
import {SpatialGame} from '../dist/spatial/runtime.js'
import {Vector3} from '../dist/value.js'

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
function fixture(){
  const scene={nodes:[{name:'Lab',path:'.',type:'Node3D',props:[]}],connections:[]}
  const game=new SpatialGame({
    project:{fps:60,entry:'scene',width:160,height:100,navigation3d:{}},autoloads:[],scenes:{scene},lineage:{},
    textures:{},catalog:{},aliases:{},dataFiles:{}
  },{classes:[],bind:()=>[]}).startGame()
  const root=game.tree.current_scene,nav=game.globals.NavigationServer3D
  const mesh=game.makeNative('NavigationMesh')
  mesh.set_vertices([v(),v(0,0,4),v(4,0,4),v(4,0,0)])
  mesh.add_polygon([0,1,2,3])
  const region=game.makeNative('NavigationRegion3D')
  region.navigation_mesh=mesh
  root.add_child(region)
  const actor=game.makeNative('Node3D')
  actor.position=v(1,0,1);root.add_child(actor)
  const agent=game.makeNative('NavigationAgent3D')
  actor.add_child(agent)
  const map=region.get_navigation_map(),frame=()=>game.step(1/60)
  return {game,root,nav,map,region,actor,agent,frame}
}

test('agent RIDs follow the owning world and become visible to the server at sync',()=>{
  const {agent,actor,nav,map,frame}=fixture(),other=fixture()
  const rid=agent.get_rid()
  assert.ok(rid.is_valid())
  assert.equal(agent.get_navigation_map(),map)
  assert.notEqual(map,other.map)
  assert.equal(nav.map_get_agents(map).length,0)
  frame()
  assert.deepEqual(nav.map_get_agents(map),[rid])
  assert.equal(nav.agent_get_map(rid),map)
  assert.equal(nav.agent_is_map_changed(rid),true)
  assert.equal(nav.agent_is_map_changed(rid),false)
  assert.throws(()=>other.nav.agent_get_map(rid),/Invalid/)
  actor.remove_child(agent)
  assert.equal(agent.get_navigation_map().is_valid(),false)
  frame();assert.equal(nav.map_get_agents(map).length,0)
  actor.add_child(agent);frame();assert.equal(nav.agent_get_map(rid),map)
  agent.free();frame();assert.equal(nav.map_get_agents(map).length,0)
})

test('querying consumes a new target, same-position submission and map revision exactly once',()=>{
  const {agent,region,frame}=fixture()
  frame()
  let changes=0
  agent.path_changed.connect(()=>changes++)
  agent.path_desired_distance=.25
  agent.target_position=v(3,0,1)
  const result=agent.get_current_navigation_result()
  assert.deepEqual([changes,result.path.length,agent.is_target_reached()],[0,0,false])
  assert.deepEqual(agent.get_next_path_position(),v(3,0,1))
  const path=agent.get_current_navigation_path()
  path.length=0
  assert.equal(result.path.length,2)
  assert.equal(agent.get_path_length(),2)
  assert.equal(agent.is_navigation_finished(),false)
  assert.equal(changes,1)
  agent.set_target_position(agent.get_target_position())
  assert.equal(result.path.length,0)
  agent.get_final_position();assert.equal(changes,2)
  region.travel_cost=2;frame();agent.is_target_reachable()
  assert.equal(changes,3)
  assert.equal(agent.get_current_navigation_result(),result)
})

test('height offset affects position tests but leaves waypoint metadata on the mesh',()=>{
  const {agent,actor,region,frame}=fixture(),points=[]
  region.position=v(0,3,0);actor.position=v(1,2.5,1);frame()
  agent.path_height_offset=.5
  agent.path_desired_distance=.3
  agent.path_max_distance=.5
  agent.waypoint_reached.connect(info=>points.push(info))
  agent.target_position=v(3,2.5,1)
  assert.deepEqual(agent.get_next_path_position(),v(3,2.5,1))
  assert.deepEqual(agent.get_final_position(),v(3,2.5,1))
  assert.deepEqual(points[0].get('position'),v(1,3,1))
  assert.equal(points[0].get('rid'),region.get_rid())
  assert.equal(points[0].get('owner'),region)
  assert.equal(points.length,1)
  actor.position=v(1,2.5,1.5)
  agent.path_metadata_flags=0
  agent.get_next_path_position()
  assert.equal(points.length,2)
  assert.equal(points[1].entries.size,1)
  agent.set_navigation_layer_value(32,true)
  assert.equal(agent.get_navigation_layer_value(32),true)
  agent.navigation_layers=2
  assert.deepEqual(agent.get_next_path_position(),actor.global_position)
  assert.equal(agent.get_current_navigation_path().length,0)
})

test('a reachable final waypoint waits for the target, a partial path finishes without it',()=>{
  const {agent,actor,frame}=fixture(),order=[]
  frame()
  agent.path_desired_distance=.5;agent.target_desired_distance=.125
  agent.waypoint_reached.connect(()=>order.push('waypoint'))
  agent.target_reached.connect(()=>order.push('target'))
  agent.navigation_finished.connect(()=>order.push('finish'))
  agent.target_position=v(3,0,1);agent.get_next_path_position()
  actor.position=v(2.75,0,1);assert.equal(agent.is_navigation_finished(),false)
  actor.position=v(2.875,0,1);assert.equal(agent.is_navigation_finished(),false)
  actor.position=v(3,0,1);assert.equal(agent.is_navigation_finished(),true)
  assert.deepEqual(order,['waypoint','waypoint','target','finish'])
  order.length=0
  agent.target_position=v(9,0,1)
  assert.deepEqual(agent.get_final_position(),v(4,0,1))
  actor.position=v(4,0,1)
  assert.equal(agent.is_navigation_finished(),true)
  assert.equal(agent.is_target_reached(),false)
  assert.deepEqual(order,['waypoint','waypoint','finish'])
})

test('a signal may replace a path request without advancing stale waypoints',()=>{
  const {agent,actor,frame}=fixture()
  frame()
  let requests=0
  agent.path_changed.connect(()=>{
    if(!requests++)agent.target_position=v(3,0,3)
  })
  agent.target_position=v(2,0,1)
  assert.deepEqual(agent.get_next_path_position(),actor.position)
  assert.deepEqual(agent.get_next_path_position(),v(3,0,3))
  assert.equal(requests,2)
  agent.set_simplify_epsilon(-1)
  agent.set_path_return_max_radius(-3)
  assert.deepEqual([agent.get_simplify_epsilon(),agent.path_return_max_radius],[0,0])
})

test('ground agents solve neighbors in height bands, apply masks and retain vertical motion',()=>{
  const {game,agent,root,frame}=fixture(),right=game.makeNative('Node3D'),b=game.makeNative('NavigationAgent3D')
  right.position=v(5,0,1);root.add_child(right);right.add_child(b)
  const events=[]
  agent.velocity_computed.connect(velocity=>events.push(velocity))
  for(const node of [agent,b]){
    node.avoidance_enabled=true
    node.target_position=v(2,0,2)
    node.max_speed=2
  }
  agent.velocity=v(3,3,0);b.velocity=v(-3,0,0)
  frame();assert.deepEqual(events.at(-1),v(1.5,3,0))
  assert.deepEqual(agent.velocity,v(3,0,0))
  right.position=v(5,3,1);frame();assert.deepEqual(events.at(-1),v(2,3,0))
  right.position=v(5,0,1)
  agent.keep_y_velocity=false;agent.set_avoidance_mask_value(1,false);frame()
  assert.deepEqual(events.at(-1),v(2,0,0))
  game.tree.paused=true;frame();assert.equal(events.length,3)
  game.tree.paused=false;agent.avoidance_enabled=false;frame();assert.equal(events.length,3)
  assert.throws(()=>agent.set_use_3d_avoidance(true),/volumetric avoidance/)
})

function islands(){
  const scene=fixture()
  const {game,region,root,frame}=scene
  const east=game.makeNative('NavigationRegion3D'),bridge=game.makeNative('NavigationLink3D')
  east.navigation_mesh=region.navigation_mesh
  east.position=v(8,2,0);root.add_child(east)
  bridge.position=v(1,0,0)
  bridge.start_position=v(2.5,.25,1.5)
  bridge.end_position=v(7.5,2.25,2.5)
  root.add_child(bridge)
  frame()
  return {...scene,east,bridge}
}

test('a 3D link contributes a pair of point portals, never a walkable surface',()=>{
  const {bridge,nav,map,root,frame}=islands()
  const id=bridge.get_rid(),start=v(1,0,1),end=v(11,2,3)
  const route=(layers=1)=>nav.map_get_path(map,start,end,true,layers)
  assert.equal(nav.link_get_owner_id(id),bridge.get_instance_id())
  assert.deepEqual(nav.map_get_links(map),[id])
  assert.deepEqual(route(),[start,v(3.5,0,1.5),v(8.5,2,2.5),end])
  assert.notEqual(nav.map_get_closest_point_owner(map,v(6,1,2)),id)
  const revision=nav.link_get_iteration_id(id)
  bridge.bidirectional=false;frame()
  assert.equal(nav.link_get_iteration_id(id),revision+1)
  assert.equal(route().length,4)
  assert.equal(nav.map_get_path(map,end,start,true).length,2)
  bridge.set_navigation_layer_value(1,false);bridge.set_navigation_layer_value(32,true);frame()
  assert.equal(route().length,2);assert.equal(route(0x80000001).length,4)
  bridge.enabled=false;frame();assert.equal(route(0x80000001).length,2)
  bridge.enabled=true;bridge.navigation_layers=1;bridge.position=v(1,8,0);frame()
  assert.equal(route().length,2)
  bridge.set_global_start_position(v(3.5,0,1.5))
  bridge.set_global_end_position(v(8.5,2,2.5))
  nav.map_force_update(map)
  assert.deepEqual(bridge.start_position,v(2.5,-8,1.5))
  assert.equal(route().length,4)
  const published=nav.link_get_iteration_id(id)
  root.remove_child(bridge);frame()
  assert.equal(nav.link_get_iteration_id(id),published)
  assert.equal(bridge.get_navigation_map().is_valid(),false)
  assert.deepEqual(bridge.get_global_start_position(),bridge.start_position)
  assert.equal(nav.map_get_links(map).length,0)
  assert.equal(route().length,2)
})

test('link callbacks follow waypoint metadata and omit owner fields when not requested',()=>{
  const {actor,agent,bridge}=islands(),events=[]
  agent.path_desired_distance=.1
  agent.waypoint_reached.connect(info=>events.push(['waypoint',info.get('type')]))
  agent.link_reached.connect(info=>events.push(['link',info.get('owner')===bridge,info.get('link_entry_position')]))
  agent.target_position=v(11,2,3)
  actor.position=agent.get_next_path_position()
  agent.get_next_path_position()
  assert.deepEqual(events,[['waypoint',0],['waypoint',1],['link',true,v(3.5,.25,1.5)]])
  events.length=0
  actor.position=v(11,2,3)
  agent.path_metadata_flags=1
  agent.target_position=v(1,0,1)
  actor.position=agent.get_next_path_position()
  agent.get_next_path_position()
  assert.deepEqual(events,[['waypoint',0],['waypoint',1],['link',false,null]])
  events.length=0
  actor.position=v(1,0,1)
  agent.path_metadata_flags=6
  agent.target_position=v(11,2,3)
  actor.position=agent.get_next_path_position()
  agent.get_next_path_position()
  assert.deepEqual(events,[['waypoint',null],['waypoint',null]])
})

test('a server link can move between maps and be released independently of its regions',()=>{
  const {game,nav,map,bridge,frame}=islands(),id=nav.link_create(),custom=nav.map_create()
  bridge.enabled=false
  nav.link_set_start_position(id,v(3,0,3))
  nav.link_set_end_position(id,v(9,2,3))
  nav.link_set_navigation_layers(id,2)
  nav.link_set_bidirectional(id,false)
  nav.link_set_owner_id(id,game.tree.current_scene.get_instance_id())
  nav.link_set_map(id,map);frame()
  assert.equal(nav.link_get_map(id),map)
  assert.equal(nav.link_get_navigation_layers(id),2)
  const path=()=>nav.map_get_path(map,v(1,0,1),v(11,2,3),false,3)
  assert.equal(path().length,4)
  nav.link_set_enabled(id,false);frame();assert.equal(path().length,2)
  nav.link_set_map(id,custom);nav.map_force_update(custom)
  assert.deepEqual(nav.map_get_links(custom),[id])
  nav.free_rid(id);nav.map_force_update(custom)
  assert.deepEqual(nav.map_get_links(custom),[])
  nav.free_rid(custom)
})
