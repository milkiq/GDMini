import test from 'node:test'
import assert from 'node:assert/strict'
import {NavigationAgent2D,NavigationPathQueryParameters2D,NavigationPathQueryResult2D,NavigationPolygon,
  NavigationRegion2D,NavigationServer2D as nav,Node2D,SceneTree,Vector2,packedType} from '@gdmini/engine2d'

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
  assert.throws(()=>{agent.avoidance_enabled=true},/avoidance/)
  assert.throws(()=>agent.set_navigation_map(scene().map),/Custom/)
  actor.remove_child(agent)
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
