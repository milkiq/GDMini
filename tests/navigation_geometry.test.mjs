import test from 'node:test'
import assert from 'node:assert/strict'
import {NavigationMeshSourceGeometryData2D as Geometry,Vector2,Rect2,keyBuiltin,packedType} from '@gdmini/engine2d'

const v=(x,y)=>new Vector2(x,y)
const box=(x,y,w,h)=>new Rect2(v(x,y),v(w,h))

test('has_data depends only on traversable rows, while bounds visit all three collections',()=>{
  const data=new Geometry()
  data.add_traversable_outline([v(1,1)])
  data.add_obstruction_outline([v(80,20)])
  assert.equal(data.has_data(),false)
  assert.deepEqual(data.get_bounds(),new Rect2())
  data.add_obstruction_outline([v(3,-4),v(7,6)])
  data.add_projected_obstruction([v(-9,0),v(3,10)],true)
  assert.deepEqual(data.get_bounds(),box(-9,-4,16,14))
  assert.equal(data.has_data(),false)
  data.traversable_outlines=[[]]
  assert.equal(data.has_data(),true)
  data.clear_projected_obstructions()
  assert.deepEqual(data.get_bounds(),box(3,-4,4,10))
  data.clear()
  assert.deepEqual(data.get_bounds(),new Rect2())
})

test('typed and packed outline snapshots preserve the Godot 4.8 append indices',()=>{
  const data=new Geometry(),a=[v(1,1),v(2,2)],b=[v(3,3),v(4,4)],c=[v(5,5),v(6,6)]
  data.set_traversable_outlines([a])
  data.append_traversable_outlines([b,c])
  data.append_obstruction_outlines([a,b])
  data.append_obstruction_outlines([c])
  const walk=data.get_traversable_outlines()
  assert.equal(keyBuiltin(walk),35)
  assert.equal(packedType(walk[2]),35)
  assert.deepEqual(walk,[a,c,[]])
  assert.deepEqual(data.obstruction_outlines,[a,b,[]])
  walk[0][0]=v(-500,10)
  a[0]=v(300,10)
  assert.deepEqual(data.get_bounds(),box(1,1,5,5))
})

test('projected obstruction dictionaries are snapshots of packed float coordinates',()=>{
  const data=new Geometry()
  data.add_projected_obstruction([v(0.1,5),v(17,11)],true)
  const row=data.get_projected_obstructions()[0]
  assert.deepEqual([...row.keys()],['version','vertices','carve'])
  assert.equal(row.get('version'),1)
  assert.equal(packedType(row.get('vertices')),32)
  assert.deepEqual(row.get('vertices'),[Math.fround(.1),5,17,11])
  row.get('vertices')[0]=-1
  row.set('carve',false)
  assert.equal(data.get_bounds().position.x,Math.fround(.1))
  assert.equal(data.projected_obstructions[0].get('carve'),true)
  data.set_projected_obstructions([row])
  row.get('vertices')[0]=-4
  assert.deepEqual(data.get_bounds(),box(-1,5,18,6))
  assert.equal(data.projected_obstructions[0].get('carve'),false)
})

test('merging preserves all rows, including self merge and later source changes',()=>{
  const data=new Geometry(),other=new Geometry()
  other.add_traversable_outline([v(-4,9),v(6,3)])
  other.set_obstruction_outlines([[v(2,12)]])
  other.add_projected_obstruction([v(0,-8),v(7,2)],false)
  data.get_bounds()
  data.merge(other)
  other.clear()
  data.merge(data)
  assert.equal(data.traversable_outlines.length,2)
  assert.equal(data.obstruction_outlines.length,2)
  assert.equal(data.projected_obstructions.length,2)
  assert.deepEqual(data.get_bounds(),box(-4,-8,11,20))
})
