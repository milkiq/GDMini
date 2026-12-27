import test from 'node:test'
import assert from 'node:assert/strict'
import {AStarGrid2D,Vector2i,Rect2i,Vector2} from '@gdmini/engine2d'

const id=(x=0,y=0)=>new Vector2i(x,y)
const box=(x,y,w,h)=>new Rect2i(id(x,y),id(w,h))
const path=(g,a,b,partial=false)=>g.get_id_path(a,b,partial).map(p=>[p.x,p.y])

test('AStarGrid2D initialization uses the region origin and only dirty updates reset cells',()=>{
  const g=new AStarGrid2D()
  assert.equal(g.is_dirty(),false)
  g.region=box(-5,-3,9,7)
  assert.equal(g.is_in_bounds(-5,-3),true)
  assert.equal(g.is_in_boundsv(id(4,3)),false)
  assert.equal(g.is_dirty(),true)
  assert.throws(()=>g.set_point_solid(id()),/update/)
  g.update()
  g.set_point_solid(id())
  g.set_point_weight_scale(id(1,1),3.5)
  g.region=box(-5,-3,9,7)
  g.update()
  assert.equal(g.is_point_solid(id()),true)
  assert.equal(g.get_point_weight_scale(id(1,1)),3.5)
  g.offset=new Vector2(2,3);g.update()
  assert.equal(g.is_point_solid(id()),false)
  assert.equal(g.get_point_weight_scale(id(1,1)),1)
  g.offset=new Vector2(2.000001,3)
  assert.equal(g.is_dirty(),false)
  g.clear()
  assert.equal(g.is_dirty(),false)
  assert.deepEqual(g.get_region(),new Rect2i())
  assert.deepEqual(g.offset,new Vector2(2,3))
})
test('equal-cost alternatives follow the Godot heap order, including after repeated queries',()=>{
  const g=new AStarGrid2D()
  g.region=box(-4,-3,11,9);g.update()
  g.diagonal_mode=AStarGrid2D.DIAGONAL_MODE_NEVER
  g.default_estimate_heuristic=AStarGrid2D.HEURISTIC_MANHATTAN
  g.default_compute_heuristic=AStarGrid2D.HEURISTIC_MANHATTAN
  g.fill_solid_region(box(0,0,3,3))
  for(let i=0;i<3;i++)assert.deepEqual(path(g,id(-3,1),id(5,1)),
    [[-3,1],[-2,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1],[2,-1],[3,-1],[4,-1],[5,-1],[5,0],[5,1]])
})
test('diagonals distinguish two blocked sides from one and never escape the grid',()=>{
  const g=new AStarGrid2D()
  g.set_region(box(0,0,2,2));g.update()
  g.set_point_solid(id(1,0));g.set_point_solid(id(0,1))
  const route=()=>path(g,id(),id(1,1))
  const modes=()=>[0,1,2,3].map(mode=>{g.diagonal_mode=mode;return route().length})
  assert.deepEqual(modes(),[2,0,0,0])
  g.set_point_solid(id(1,0),false)
  assert.deepEqual(modes(),[2,3,2,3])
  g.set_point_solid(id(0,1),false)
  assert.deepEqual(modes(),[2,3,2,2])
})
test('partial paths choose a reachable endpoint and zero weights participate in search',()=>{
  const g=new AStarGrid2D()
  g.region=box(-2,0,5,3);g.update()
  g.fill_solid_region(box(0,-8,1,50),true)
  g.fill_weight_scale_region(box(-6,1,6,1),0)
  assert.equal(g.get_point_weight_scale(id(-1,1)),0)
  assert.equal(g.get_point_weight_scale(id(1,1)),1)
  assert.deepEqual(path(g,id(-2,1),id(2,1)),[])
  assert.deepEqual(path(g,id(-2,1),id(2,1),true),[[-2,1],[-1,1]])
  assert.deepEqual(path(g,id(0,1),id(0,1),true),[])
  assert.deepEqual(path(g,id(2,0),id(2,0)),[[2,0]])
  g.fill_solid_region(box(0,-8,1,50),false)
  assert.ok(path(g,id(-2,1),id(2,1)).length>0)
})
test('isometric projection changes positions without changing grid IDs',()=>{
  const g=new AStarGrid2D()
  g.region=box(-2,-2,5,5);g.cell_size=new Vector2(8,4);g.offset=new Vector2(4,-1)
  for(const [shape,p] of [[0,[12,7]],[1,[20,3]],[2,[4,7]]]){
    g.cell_shape=shape;g.update()
    assert.deepEqual(g.get_point_position(id(1,2)),new Vector2(...p))
    assert.deepEqual(g.get_point_path(id(1,2),id(1,2)),[new Vector2(...p)])
  }
})
test('invalid bounds, modes and costs fail at the public API boundary',()=>{
  const g=new AStarGrid2D()
  assert.throws(()=>{g.region=box(0,0,-1,2)},RangeError)
  assert.throws(()=>{g.diagonal_mode=4},RangeError)
  assert.throws(()=>{g.cell_shape=3},RangeError)
  assert.throws(()=>{g.default_compute_heuristic=-1},RangeError)
  g.region=box(0,0,2,2);g.update()
  assert.throws(()=>g.set_point_weight_scale(id(),-1),RangeError)
  assert.throws(()=>g.get_id_path(id(),id(2,2)),RangeError)
  assert.throws(()=>g.set_point_weight_scale(id(),NaN),RangeError)
})
