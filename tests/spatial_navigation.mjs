import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const {createGame,Vector3,Basis,Transform3D}=await import(pathToFileURL(process.argv[2]))
const game=createGame().startGame(),lab=game.tree.current_scene,nav=game.globals.NavigationServer3D
function frames(){game.step(1/60);game.step(1/60)}
const expected=JSON.parse(readFileSync(process.argv[3],'utf8'))
function compare(actual,reference,at='trace'){
  if(Array.isArray(reference)){
    assert.equal(actual.length,reference.length,at+' length')
    reference.forEach((v,i)=>compare(actual[i],v,at+'['+i+']'))
  }else if(typeof reference==='number'){
    assert.ok(typeof actual==='number'&&Math.abs(actual-reference)<.00002,at+' '+actual+' vs '+reference)
  }else assert.equal(actual,reference,at)
}
frames()
lab.inspect_lab()
frames()
lab.after_edit()
frames()
lab.after_clear()
compare(lab.trace,expected)
console.log('PASS',expected.length,'baked navigation results against Godot 4.8')

const v=(x=0,y=0,z=0)=>new Vector3(x,y,z)
const pose=(x=0,y=0,z=0)=>new Transform3D(new Basis(),v(x,y,z))
const make=type=>game.makeNative(type)
const mesh=make('NavigationMesh'),map=nav.map_create(),empty=game.make('RID')
mesh.set_vertices([v(),v(0,0,2),v(2,0,2),v(2,0,0)])
mesh.add_polygon([0,1,2,3])
mesh.get_polygon(0)[0]=3
assert.equal(mesh.get_polygon(0)[0],0)
const copy=mesh.duplicate()
copy.clear()
assert.equal(mesh.get_polygon_count(),1)
assert.equal(copy.get_vertices().length,0)
assert.equal(nav.map_is_active(map),false)
let changed=0
nav.map_changed.connect(id=>{if(id===map)changed++})
const first=nav.region_create(),second=nav.region_create()
for(const id of [first,second]){
  nav.region_set_navigation_mesh(id,mesh)
  nav.region_set_map(id,map)
}
nav.region_set_transform(second,pose(2.125))
nav.map_set_edge_connection_margin(map,.15)
nav.map_force_update(map)
assert.equal(changed,1)
const a=v(1,0,1),b=v(3,0,1)
assert.equal(nav.region_get_connections_count(first),0)
assert.equal(nav.map_get_path(map,a,b,true)[1].x,2.125)
nav.map_set_merge_rasterizer_cell_scale(map,1)
nav.map_force_update(map)
assert.equal(nav.region_get_connections_count(first),1)
assert.equal(nav.region_get_connection_pathway_start(first,0).x,2.0625)
assert.equal(nav.region_get_connection_pathway_end(first,0).x,2.0625)
assert.equal(nav.map_get_path(map,a,b,true)[1].x,2.0625)
assert.equal(nav.map_get_path(map,a,b,true).at(-1).x,3)
nav.map_set_use_edge_connections(map,false)
nav.map_force_update(map)
assert.equal(nav.map_get_path(map,a,b,true).at(-1).x,2)
nav.region_set_transform(second,pose(2))
nav.map_force_update(map)
assert.equal(nav.map_get_path(map,a,b,true).at(-1).x,3)
assert.equal(nav.simplify_path(nav.map_get_path(map,a,b,true),.001).length,2)
assert.equal(nav.map_get_closest_point_to_segment(map,v(9,3,1),v(9,-1,1),false).x,4)
assert.deepEqual(nav.map_get_closest_point_to_segment(map,v(9,3,1),v(9,-1,1),true),v())
const q=make('NavigationPathQueryParameters3D'),res=make('NavigationPathQueryResult3D')
q.simplify_epsilon=-1
assert.equal(q.get_simplify_epsilon(),0)
q.set_map(map);q.start_position=a;q.target_position=b;q.path_return_max_radius=.5
nav.query_path(q,res)
assert.equal(res.path_length,.5)
assert.equal(res.path.at(-1).x,1.5)
q.path_return_max_radius=0;q.excluded_regions=[second]
nav.query_path(q,res)
assert.equal(res.path.at(-1).x,2)
assert.equal(res.path_rids.at(-1),first)
nav.region_set_map(first,empty)
nav.map_force_update(map)
assert.equal(nav.map_get_regions(map).length,1)
nav.free_rid(second)
nav.map_force_update(map)
assert.equal(nav.map_get_path(map,a,b,true).length,0)
nav.free_rid(first)
// Six adjacent squares, with a direct route through the middle square
// and a longer one around it. These paths follow a stock 4.8 map probe.
const ring=Array.from({length:6},(_,i)=>{
  const id=nav.region_create()
  nav.region_set_navigation_mesh(id,mesh)
  nav.region_set_transform(id,pose((i%3)*2,0,Math.floor(i/3)*2))
  nav.region_set_map(id,map)
  return id
})
const across=(optimize=true)=>nav.map_get_path(map,a,v(5,0,1),optimize).map(p=>[p.x,p.z])
nav.region_set_enter_cost(ring[1],100)
nav.map_force_update(map)
assert.deepEqual(across(),[[1,1],[2,1],[4,1],[5,1]])
nav.region_set_enter_cost(ring[1],0)
nav.region_set_travel_cost(ring[1],100)
nav.map_force_update(map)
assert.deepEqual(across(),[[1,1],[2,2],[4,2],[5,1]])
assert.deepEqual(across(false),[[1,1],[1,2],[2,3],[4,3],[5,2],[5,1]])
for(const id of ring)nav.free_rid(id)
const board=lab.board
board.set_navigation_map(map)
board.cell_scale=.5
board.set_cell_item(game.make('Vector3i',0,0,0),4)
nav.map_force_update(map)
const cell=nav.map_get_regions(map)[0]
assert.deepEqual(nav.region_get_bounds(cell).size,v(1,0,1))
assert.deepEqual(nav.region_get_bounds(cell).position,v(3.5,.5,.5))
board.mesh_library.set_item_navigation_layers(4,8)
board.position=v(5,0,0)
nav.map_force_update(map)
assert.equal(nav.map_get_path(map,a,b,true).length,0)
assert.equal(nav.map_get_path(map,a,b,true,8)[0].x,5.5)
board.set_navigation_map(empty)
nav.map_force_update(map)
assert.equal(nav.map_get_regions(map).length,0)
assert.equal(board.get_navigation_map(),lab.start.get_navigation_map())
board.set_navigation_map(map)
nav.map_force_update(map)
assert.equal(nav.map_get_regions(map).length,1)
board.bake_navigation=false
nav.map_force_update(map)
assert.equal(nav.map_get_regions(map).length,0)
nav.free_rid(map)
assert.ok(!nav.get_maps().includes(map))
assert.throws(()=>lab.start.bake_navigation_mesh(),/baked NavigationMesh/)
console.log('PASS manual maps, edge margins, path limits, GridMap ownership, scale, edits and release')
