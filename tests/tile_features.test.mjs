import test from 'node:test'
import assert from 'node:assert/strict'
import {CharacterBody2D,CollisionShape2D,CircleShape2D,Node2D,PhysicsPointQueryParameters2D,
  KinematicCollision2D,PhysicsShapeQueryParameters2D,Transform2D,
  PhysicsRayQueryParameters2D,PhysicsSpace2D,SceneTree,TileMapLayer,TileMapPattern,TileSet,
  TileSetAtlasSource,Vector2,Vector2i,packedType} from '@gdmini/engine2d'

const p=(x=0,y=0)=>new Vector2i(x,y)
const v=(x=0,y=0)=>new Vector2(x,y)
const image={asset:'atlas',width:64,height:64}
const identity=[1,0,0,1,0,0]
function tiles(){
  return new TileSet({
    size:[12,12],clip:false,physics:[[8,3]],custom:[['kind',4],['force',5],['drop',27]],
    terrains:[{mode:2,items:[{name:'Reef',color:[.5,.75,1,1]}]}],
    sources:[{id:7,margins:[1,1],separation:[2,2],region:[8,6],padding:true,tiles:[
      {coords:[0,0],span:[1,1],animation:{columns:2,separation:[1,0],speed:2,durations:[1,3,1,1]},
       alternatives:[{id:0},{id:1,flags:4096}]},
      {coords:[4,0],span:[1,1],alternatives:[{id:0,probability:.25,y:2,terrainSet:0,terrain:0,peers:[[0,0],[4,-1]],
        custom:['reef',[5,[4.5,-1]],[27,[['count',2],['names',[28,['A','B']]]]]],
        outlines:[{layer:0,points:[[-3,0],[0,3],[3,0]],pieces:[[2,1,0]]}]}]},
      {coords:[5,0],span:[1,1],alternatives:[{id:0,rects:[[-6,-6,12,12,0]],
        outlines:[{layer:0,points:[[-6,-6],[6,-6],[6,6],[-6,6]]}]}]}
    ]}]
  },[image])
}
function scene(){
  const root=new Node2D(),tree=new SceneTree(60,{motion:new PhysicsSpace2D()}),board=new TileMapLayer()
  board.tile_set=tiles()
  board.name='Board';root.add_child(board)
  tree.mount(root)
  return {root,tree,board,space:board.get_world_2d().direct_space_state}
}

test('selection preserves missing cells, alternative flags, sparse holes and map origins',()=>{
  const {board}=scene()
  board.set_cell(p(-5,-4),7,p(4),0)
  board.set_cell(p(-2,-3),7,p(),4097)
  const pattern=board.get_pattern([p(-5,-4),p(-2,-3),p(-4,-4)])
  assert.ok(pattern instanceof TileMapPattern)
  assert.deepEqual(pattern.get_size(),p(4,2))
  assert.deepEqual(pattern.get_used_cells(),[p(),p(3,1),p(1,0)])
  assert.equal(pattern.get_cell_source_id(p(1,0)),-1)
  assert.ok(pattern.has_cell(p(1,0)))
  assert.ok(!pattern.has_cell(p(2,0)))
  board.set_cell(p(11,10),7,p())
  board.set_cell(p(12,10),7,p())
  board.set_pattern(p(10,10),pattern)
  assert.equal(board.get_cell_source_id(p(11,10)),-1)
  assert.equal(board.get_cell_source_id(p(12,10)),7)
  assert.equal(board.get_cell_alternative_tile(p(13,11)),4097)
  assert.deepEqual(board.get_used_cells_by_id(7,p(),4097),[p(-2,-3),p(13,11)])
  assert.deepEqual(board.map_pattern(p(10,10),p(3,1),pattern),p(13,11))
  assert.equal(board.tile_set.add_pattern(pattern),0)
  assert.equal(board.tile_set.get_pattern(),pattern)
  pattern.remove_cell(p(3,1),true)
  assert.deepEqual(pattern.get_size(),p(2,1))
  pattern.set_size(p(6,7))
  pattern.remove_cell(p(1,0),false)
  assert.deepEqual(pattern.get_size(),p(6,7))
  assert.throws(()=>pattern.set_cell(p(-1,0)),RangeError)
  board.tile_set.remove_pattern(0)
  assert.equal(board.tile_set.get_patterns_count(),0)
})

test('neighbor ordering follows the square grid and v0 bytes retain deferred erasures',()=>{
  const {board,tree}=scene()
  assert.deepEqual(board.get_surrounding_cells(p()),[p(1),p(0,1),p(-1),p(0,-1)])
  for(const [i,dx,dy] of [[3,1,1],[7,-1,1],[11,-1,-1],[15,1,-1]]){
    assert.deepEqual(board.get_neighbor_cell(p(2,3),i),p(2+dx,3+dy))
  }
  assert.throws(()=>board.get_neighbor_cell(p(),1),RangeError)
  board.set_cell(p(-7,-2),7,p())
  board.set_cell(p(0,2),7,p(),4097)
  board.erase_cell(p(-7,-2))
  const bytes=board.get_tile_map_data_as_array()
  assert.equal(packedType(bytes),29)
  assert.equal(bytes.length,26)
  assert.deepEqual(bytes.slice(6,14),Array(8).fill(255))
  assert.deepEqual(board.get_used_cells(),[p(0,2)])
  tree.process(1/60)
  assert.equal(board.tile_map_data.length,14)
  board.set_tile_map_data_from_array(bytes)
  assert.deepEqual(board.get_used_cells(),[p(0,2)])
  board.set_cell(p(-1),7,p())
  board.erase_cell(p(0,2))
  assert.equal(board.get_cell_tile_data(p(0,2)),null)
  board.set_cell(p(0,2),7,p(),4097)
  assert.deepEqual(board.get_used_cells(),[p(0,2),p(-1)])
  board.set_tile_map_data_from_array(bytes)
  assert.deepEqual(board.get_used_cells(),[p(0,2)])
  assert.equal(board.tile_map_data.length,26)
  board.clear()
  assert.deepEqual(board.get_used_rect().size,p())
  board.update_internals()
  assert.equal(board.tile_map_data.length,0)
})

test('atlas frames advance synchronously without repainting and remain independent across scene trees',()=>{
  const {root,board,tree}=scene(),second=scene()
  const source=board.tile_set.get_source(7)
  assert.ok(source instanceof TileSetAtlasSource)
  assert.equal(source.get_tile_animation_total_duration(p()),6)
  assert.deepEqual(source.get_tile_animation_separation(p()),p(1,0))
  assert.deepEqual(source.get_tile_texture_region(p(),3).position,p(21,9))
  assert.deepEqual(source.get_tile_at_coords(p(2,1)),p())
  assert.deepEqual(source.get_tile_at_coords(p(1,0)),p(-1,-1))
  assert.throws(()=>source.get_tile_texture_region(p(),4),RangeError)
  function frames(layer){
    const out=[]
    layer.drawCommands(identity,out)
    return out.map(command=>command.texture.source)
  }
  for(const b of [board,second.board])b.set_cell(p(),7,p())
  assert.deepEqual(frames(board),[[1,1,8,6]])
  tree.process(.6)
  board.set_cell(p(1),7,p(),4096)
  assert.deepEqual(frames(board),[[21,1,8,6],[21,1,8,6]])
  assert.deepEqual(frames(second.board),[[1,1,8,6]])
  const late=new TileMapLayer()
  late.tile_set=board.tile_set
  late.name='Late'
  late.set_cell(p(),7,p())
  root.add_child(late)
  assert.deepEqual(frames(late),[[21,1,8,6]])
  for(const [delta,expected] of [[1.5,[1,9,8,6]],[.5,[21,9,8,6]],[.5,[1,1,8,6]]]){
    tree.process(delta)
    assert.deepEqual(frames(board),[expected,expected])
    assert.deepEqual(frames(late),[expected])
  }
})

test('typed custom data, terrain metadata and collision contours preserve authored values',()=>{
  const set=tiles(),source=set.get_source(7),tile=source.get_tile_data(p(4),0)
  assert.equal(tile,source.get_tile_data(p(4),16384))
  assert.equal(set.get_custom_data_layer_by_name('force'),1)
  assert.equal(set.get_custom_data_layer_type(1),5)
  assert.equal(tile.get_custom_data('kind'),'reef')
  assert.deepEqual(tile.get_custom_data_by_layer_id(1),v(4.5,-1))
  assert.deepEqual(tile.get_custom_data('drop').get('names'),['A','B'])
  assert.equal(tile.get_terrain_peering_bit(TileSet.CELL_NEIGHBOR_RIGHT_SIDE),0)
  assert.ok(!tile.is_valid_terrain_peering_bit(TileSet.CELL_NEIGHBOR_TOP_RIGHT_CORNER))
  assert.equal(set.get_terrain_name(0,0),'Reef')
  assert.equal(set.get_terrain_color(0,0).g,.75)
  assert.equal(tile.get_y_sort_origin(),2)
  assert.equal(tile.get_probability(),.25)
  assert.equal(tile.get_collision_polygons_count(0),1)
  const polygon=tile.get_collision_polygon_points(0,0)
  assert.equal(packedType(polygon),35)
  assert.deepEqual([...polygon],[v(-3),v(0,3),v(3)])
  polygon.pop()
  assert.equal(tile.get_collision_polygon_points(0,0).length,3)
})

test('triangle occupancy, shape motion, quadrant RIDs and exclusions survive layer transforms and edits',()=>{
  const {root,board,space}=scene()
  board.position=v(30,20)
  board.rotation=Math.PI/2
  board.set_cell(p(),7,p(4))
  board.set_cell(p(1),7,p(4))
  board.set_cell(p(-1),7,p(4))
  const query=new PhysicsPointQueryParameters2D()
  query.collision_mask=8
  function hit(x,y){
    query.position=board.to_global(v(x,y))
    return space.intersect_point(query)[0]
  }
  assert.equal(hit(8,8),undefined)
  const rid=hit(6,7).get('rid')
  assert.equal(hit(18,7).get('rid'),rid)
  assert.ok(board.has_body_rid(rid))
  assert.deepEqual(board.get_coords_for_body_rid(hit(-6,7).get('rid')),p(-1,0))
  query.exclude=[rid]
  assert.equal(hit(6,7),undefined)
  query.exclude=[]
  board.physics_quadrant_size=1
  const newRid=hit(18,7).get('rid')
  assert.notEqual(newRid,hit(6,7).get('rid'))
  assert.ok(!board.has_body_rid(rid))
  assert.deepEqual(board.get_coords_for_body_rid(newRid),p(1,0))
  const ray=PhysicsRayQueryParameters2D.create(board.to_global(v(18,-4)),board.to_global(v(18,12)),8)
  assert.equal(space.intersect_ray(ray).get('rid'),newRid)
  const actor=new CharacterBody2D(),child=new CollisionShape2D()
  actor.name='Actor';actor.collision_mask=8;actor.position=board.to_global(v(18,-4))
  child.shape=new CircleShape2D(1)
  actor.add_child(child)
  root.add_child(actor)
  assert.equal(actor.test_move(actor.global_transform,v(-20)),true)
  board.erase_cell(p(1))
  assert.ok(!board.has_body_rid(newRid))
  assert.equal(actor.test_move(actor.global_transform,v(-20)),false)
})

test('one-way contours, linear and angular belts use distinct quadrant bodies',()=>{
  const {board,space,root,tree}=scene()
  const tile=(x,options,outline={})=>({
    coords:[x,0],span:[1,1],alternatives:[{id:0,rects:[[-5,-2,10,4,0]],...options,
      outlines:[{layer:0,points:[[-5,-2],[5,-2],[5,2],[-5,2]],...outline}]}]
  })
  board.tile_set=new TileSet({size:[12,12],clip:false,physics:[[8,3]],priorities:[2.5],
    sources:[{id:7,margins:[0,0],separation:[0,0],region:[8,6],padding:true,tiles:[
      tile(0,{},{oneWay:true,margin:2}),tile(1,{motion:[[0,60,0,0]]}),tile(2,{motion:[[0,0,0,2]]})
    ]}]},[image])
  for(const [i,x] of [0,1,1,2].entries())board.set_cell(p(i),7,p(x))
  assert.equal(board.tile_set.get_physics_layer_collision_priority(0),2.5)
  const query=new PhysicsPointQueryParameters2D()
  query.collision_mask=8
  const rids=[0,1,2,3].map(i=>{
    query.position=board.map_to_local(p(i))
    return space.intersect_point(query)[0].get('rid')
  })
  assert.equal(new Set(rids).size,3)
  assert.equal(rids[1],rids[2])
  for(const rid of rids)assert.deepEqual(board.get_coords_for_body_rid(rid),p())
  const actor=new CharacterBody2D(),foot=new CollisionShape2D()
  actor.collision_mask=8;actor.position=v(0,-100);actor.name='Actor'
  foot.shape=new CircleShape2D(1)
  actor.add_child(foot);root.add_child(actor)
  tree.physicsStep()
  const c=new KinematicCollision2D()
  assert.equal(actor.test_move(new Transform2D(0,v(6,10)),v(0,-3)),false)
  assert.equal(actor.test_move(new Transform2D(0,v(6,2)),v(0,3),c),true)
  assert.equal(c.get_collider_rid(),rids[0])
  assert.equal(actor.test_move(new Transform2D(0,v(42,2)),v(0,3),c),true)
  assert.equal(c.get_collider_rid(),rids[3])
  const pos=c.get_position().minus(v(6,6))
  assert.deepEqual(c.get_collider_velocity(),v(-pos.y*2,pos.x*2))
  const shape=new PhysicsShapeQueryParameters2D()
  shape.collision_mask=8;shape.shape=foot.shape
  shape.transform=new Transform2D(0,v(18,3.5))
  const rest=space.get_rest_info(shape)
  assert.equal(rest.get('rid'),rids[1])
  assert.deepEqual(rest.get('linear_velocity'),v(60))
  board.erase_cell(p(1));assert.ok(board.has_body_rid(rids[1]))
  board.erase_cell(p(2));assert.ok(!board.has_body_rid(rids[1]))
})
