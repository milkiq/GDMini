import test from 'node:test'
import assert from 'node:assert/strict'
import {AStar2D,AStarGrid2D,Rect2i,Vector2,Vector2i,packedType} from '@gdmini/engine2d'

const vec=(x=0,y=0)=>new Vector2(x,y)
const id=(x=0,y=0)=>new Vector2i(x,y)

test('dense point order, directional disconnect and released IDs follow Godot',()=>{
  const g=new AStar2D()
  assert.equal(g.get_point_capacity(),16)
  assert.equal(g.get_closest_point(vec()),-1)
  assert.deepEqual(g.get_closest_position_in_segment(vec(5,1)),vec())
  for(let i=0;i<13;i++)g.add_point(i,vec(i))
  assert.equal(g.get_point_capacity(),32)
  g.reserve_space(100)
  assert.equal(g.get_point_capacity(),128)
  assert.equal(g.get_available_point_id(),13)
  for(let i=1;i<=6;i++)g.connect_points(0,i,false)
  assert.ok(g.are_points_connected(1,0))
  assert.ok(!g.are_points_connected(1,0,false))
  g.connect_points(1,0,false)
  g.disconnect_points(0,1,false)
  assert.ok(g.are_points_connected(1,0,false))
  g.connect_points(0,1)
  g.disconnect_points(0,2)
  g.remove_point(3)
  assert.deepEqual(g.get_point_connections(0),[6,1,5,4])
  assert.deepEqual(g.get_point_ids(),[0,1,2,12,4,5,6,7,8,9,10,11])
  assert.equal(g.get_available_point_id(),3)
  g.add_point(3,vec(3))
  assert.equal(g.get_available_point_id(),13)
  g.clear()
  assert.equal(g.get_point_count(),0)
  assert.equal(g.get_available_point_id(),0)
  assert.equal(g.get_point_capacity(),128)
})

test('disabled points retain edges and duplicate insert updates weight and position',()=>{
  const g=new AStar2D()
  for(const i of [4,0,2])g.add_point(i,vec(i))
  g.connect_points(0,2)
  g.connect_points(2,4)
  assert.equal(g.get_closest_point(vec(3)),2)
  assert.deepEqual(g.get_closest_position_in_segment(vec(1,2)),vec(1))
  g.set_point_disabled(0)
  assert.deepEqual(g.get_closest_position_in_segment(vec(1,2)),vec(2))
  assert.deepEqual(g.get_id_path(0,0,true),[])
  assert.deepEqual(g.get_id_path(4,0,true),[4,2])
  g.add_point(0,vec(0,1),1.5)
  assert.ok(g.is_point_disabled(0))
  assert.equal(g.get_closest_point(vec(0,1),true),0)
  assert.equal(g.get_point_weight_scale(0),1.5)
  g.set_point_disabled(0,false)
  const ids=g.get_id_path(0,4),path=g.get_point_path(0,4)
  assert.equal(packedType(ids),31)
  assert.equal(packedType(path),35)
  assert.deepEqual(path,[vec(0,1),vec(2),vec(4)])
  ids.length=0
  assert.deepEqual(g.get_id_path(0,4),[0,2,4])
  g.remove_point(2)
  assert.deepEqual(g.get_point_connections(0),[])
  assert.deepEqual(g.get_point_connections(4),[])
  assert.throws(()=>g.add_point(-1,vec()),RangeError)
  assert.throws(()=>g.add_point(1,vec(),-1),RangeError)
  assert.throws(()=>g.set_point_weight_scale(0,Infinity),RangeError)
})

test('an independent all-pairs solver agrees on directed graphs with weights >= 1',()=>{
  let state=154591
  const next=n=>(state=state*48271%2147483647)%n
  for(let field=0;field<15;field++){
    const g=new AStar2D(),n=14,dist=Array.from({length:n},()=>new Array(n).fill(Infinity))
    for(let i=0;i<n;i++){
      g.add_point(i,vec(next(12),next(12)),1+next(6)*.5)
      dist[i][i]=0
    }
    const cost=(a,b)=>g.get_point_position(a).minus(g.get_point_position(b)).length()*g.get_point_weight_scale(b)
    for(let i=0;i<43;i++){
      const a=next(n),b=next(n)
      if(a===b)continue
      g.connect_points(a,b,false)
      dist[a][b]=cost(a,b)
    }
    for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++)
      dist[i][j]=Math.min(dist[i][j],dist[i][k]+dist[k][j])
    for(let i=0;i<n;i++)for(let j=0;j<n;j++){
      const path=g.get_id_path(i,j)
      if(!path.length){assert.equal(dist[i][j],Infinity);continue}
      assert.equal(path[0],i);assert.equal(path.at(-1),j)
      const total=path.slice(1).reduce((s,b,k)=>s+cost(path[k],b),0)
      assert.ok(Math.abs(total-dist[i][j])<.0001)
    }
  }
})

test('grid point dictionaries are fresh row-major snapshots clipped to the region',()=>{
  const grid=new AStarGrid2D()
  grid.region=new Rect2i(id(-2,-1),id(3,3))
  grid.size=id(4,4)
  grid.update()
  assert.deepEqual(grid.region,new Rect2i(id(-2,-1),id(4,4)))
  grid.set_point_solid(id())
  grid.set_point_weight_scale(id(1),2.5)
  const cells=grid.get_point_data_in_region(new Rect2i(id(),id(8,2)))
  assert.deepEqual(cells.map(c=>c.get('id')),[id(),id(1),id(0,1),id(1,1)])
  assert.ok(cells[0].get('solid'))
  assert.equal(cells[1].get('weight_scale'),2.5)
  cells[0].set('solid',false)
  assert.ok(grid.is_point_solid(id()))
  assert.equal(packedType(grid.get_point_path(id(1),id(1,1))),35)
})

test('jump mode skips intermediate cells, ignores weights and scans long corridors iteratively',()=>{
  const grid=new AStarGrid2D()
  grid.region=new Rect2i(id(-20000,4),id(40001,1))
  grid.update()
  grid.set_jumping_enabled(true)
  grid.set_point_weight_scale(id(0,4),999)
  assert.ok(grid.is_jumping_enabled())
  for(let mode=0;mode<4;mode++){
    grid.diagonal_mode=mode
    assert.deepEqual(grid.get_id_path(id(-20000,4),id(20000,4)),[id(-20000,4),id(20000,4)])
  }
  grid.set_point_solid(id(0,4))
  assert.deepEqual(grid.get_id_path(id(-20000,4),id(20000,4)),[])
  grid.jumping_enabled=false
  assert.deepEqual(grid.get_id_path(id(1,4),id(4,4)),[id(1,4),id(2,4),id(3,4),id(4,4)])
})
