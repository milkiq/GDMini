import test from 'node:test'
import assert from 'node:assert/strict'
import {NavigationAgent2D,NavigationLink2D,NavigationPathQueryParameters2D,NavigationPathQueryResult2D,
  NavigationPolygon,NavigationRegion2D,NavigationServer2D,Node2D,SceneTree,Vector2} from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y)
function islands(){
  const tree=new SceneTree(),root=new Node2D(),bridge=new NavigationLink2D()
  const west=new NavigationRegion2D(),east=new NavigationRegion2D()
  const actor=new Node2D(),agent=new NavigationAgent2D()
  const mesh={vertices:[[0,0],[20,0],[20,20],[0,20]],faces:[[0,1,2,3]]}
  west.navigation_polygon=east.navigation_polygon=new NavigationPolygon({mesh,outlines:[],raster:1,margin:1,connect:true})
  east.position=v(60)
  bridge.position=v(10,4)
  bridge.start_position=v(12,1)
  bridge.end_position=v(48,11)
  actor.position=v(5,5)
  agent.path_desired_distance=.5
  agent.target_desired_distance=.25
  root.add_child(west);root.add_child(east);root.add_child(bridge);root.add_child(actor)
  actor.add_child(agent)
  tree.mount(root)
  const map=west.get_navigation_map(),nav=NavigationServer2D.forTree(tree)
  const sync=()=>nav.map_force_update(map)
  const route=(layers=1)=>nav.map_get_path(map,v(5,5),v(75,15),true,layers)
  return {tree,root,map,nav,west,east,bridge,actor,agent,sync,route}
}

test('2D link updates publish at synchronization and follow parent transforms on physics steps',()=>{
  const {tree,root,map,nav,bridge,sync,route}=islands(),id=bridge.get_rid()
  assert.equal(nav.map_get_link_connection_radius(map),4)
  assert.deepEqual(nav.map_get_links(map),[])
  assert.deepEqual(nav.link_get_start_position(id),v())
  sync()
  assert.equal(nav.link_get_iteration_id(id),1)
  assert.deepEqual(nav.map_get_links(map),[id])
  assert.deepEqual(route(),[v(5,5),v(20,5),v(60,15),v(75,15)])
  assert.equal(nav.link_get_owner_id(id),bridge.get_instance_id())
  assert.notEqual(nav.map_get_closest_point_owner(map,v(40,10)),id)
  bridge.enabled=false
  assert.equal(nav.link_get_enabled(id),true)
  assert.equal(route().length,4)
  sync()
  assert.equal(nav.link_get_iteration_id(id),2)
  assert.equal(route().length,2)
  bridge.enabled=true;bridge.position=v(10,40)
  sync()
  assert.equal(route().length,4)
  tree.physicsStep()
  assert.equal(route().length,2)
  bridge.set_global_start_position(v(22,5))
  bridge.set_global_end_position(v(58,15))
  sync()
  assert.deepEqual(bridge.start_position,v(12,-35))
  assert.equal(route().length,4)
  root.remove_child(bridge);sync()
  assert.equal(route().length,2)
  assert.deepEqual(nav.map_get_links(map),[])
  assert.deepEqual(bridge.get_global_start_position(),bridge.start_position)
  root.add_child(bridge);sync();assert.equal(route().length,4)
  bridge.free();sync();assert.equal(route().length,2)
})

test('2D link entries carry the connection metadata while exits belong to the destination region',()=>{
  const {map,nav,bridge,west,east,sync,route}=islands()
  const q=new NavigationPathQueryParameters2D(),result=new NavigationPathQueryResult2D()
  q.map=map;q.start_position=v(5,5);q.target_position=v(75,15)
  sync()
  for(const mode of [0,1,2]){
    q.path_postprocessing=mode
    nav.query_path(q,result)
    assert.deepEqual(result.path_types,[0,1,0,0])
    assert.deepEqual(result.path_owner_ids,[west,bridge,east,east].map(n=>n.get_instance_id()))
    assert.deepEqual(result.path_rids,[west,bridge,east,east].map(n=>n.get_rid()))
  }
  q.included_regions=[west.get_rid(),east.get_rid()]
  nav.query_path(q,result);assert.equal(result.path.length,2)
  bridge.bidirectional=false;sync()
  assert.equal(nav.map_get_path(map,v(75,15),v(5,5),true).length,2)
  bridge.set_navigation_layer_value(1,false);bridge.set_navigation_layer_value(32,true);sync()
  assert.equal(route().length,2)
  assert.equal(route(0x80000001).length,4)
  nav.map_set_link_connection_radius(map,2);sync()
  assert.equal(route(0x80000001).length,2)
  nav.map_set_link_connection_radius(map,2.01);sync()
  assert.equal(route(0x80000001).length,4)
})

test('agents emit waypoint then link, reverse the world ends and repath after a connection closes',()=>{
  const {actor,agent,bridge,sync}=islands(),events=[]
  sync()
  agent.waypoint_reached.connect(data=>events.push(['point',data.get('type')]))
  agent.link_reached.connect(data=>events.push(['link',data.get('owner')===bridge,data.get('link_entry_position'),
    data.get('link_exit_position')]))
  const walk=goal=>{
    events.length=0
    agent.target_position=goal
    actor.position=agent.get_next_path_position()
    return agent.get_next_path_position()
  }
  assert.deepEqual(walk(v(75,15)),v(60,15))
  assert.deepEqual(events,[['point',0],['point',1],['link',true,v(22,5),v(58,15)]])
  actor.position=v(75,15)
  assert.deepEqual(walk(v(5,5)),v(20,5))
  assert.deepEqual(events[2],['link',true,v(58,15),v(22,5)])
  bridge.enabled=false;sync()
  assert.deepEqual(agent.get_final_position(),v(60,5))
  assert.equal(agent.is_target_reachable(),false)
  bridge.enabled=true;sync()
  agent.path_metadata_flags=1
  actor.position=v(5,5)
  walk(v(75,15))
  assert.deepEqual(events[2],['link',false,undefined,undefined])
  actor.position=v(5,5)
  agent.path_metadata_flags=6
  walk(v(75,15))
  assert.deepEqual(events,[['point',undefined],['point',undefined]])
})

test('server-created 2D links select cheaper routes and are released independently of the map',()=>{
  const {bridge,map,nav,sync,route}=islands(),id=nav.link_create(),custom=nav.map_create()
  nav.link_set_start_position(id,v(18,18));nav.link_set_end_position(id,v(62,18))
  nav.link_set_map(id,map);sync()
  assert.deepEqual(route()[1],v(20,5))
  bridge.travel_cost=8;bridge.enter_cost=.5;sync()
  assert.deepEqual(route()[1],v(18,18))
  nav.link_set_travel_cost(id,10);nav.link_set_enter_cost(id,2);sync()
  assert.deepEqual(route()[1],v(20,5))
  nav.link_set_map(id,custom);nav.map_force_update(custom)
  assert.deepEqual(nav.map_get_links(custom),[id])
  assert.deepEqual(nav.map_get_links(map),[bridge.get_rid()])
  assert.throws(()=>nav.link_set_map(id,islands().map),/SceneTree/)
  assert.throws(()=>nav.free_rid(bridge.get_rid()),/node-owned/)
  nav.free_rid(custom);sync()
  assert.equal(nav.link_get_map(id),null)
  nav.free_rid(id);sync()
  assert.throws(()=>nav.link_get_map(id),/Invalid/)
})
