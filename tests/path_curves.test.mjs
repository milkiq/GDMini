import test from 'node:test'
import assert from 'node:assert/strict'
import {Curve2D,Node2D,Path2D,PathFollow2D,SceneTree,Vector2,packedType} from '@gdmini/engine2d'
const v=(x=0,y=0)=>new Vector2(x,y)
const close=(a,b,eps=1e-5)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)
function corner(){
  const curve=new Curve2D()
  curve.add_point(v())
  curve.add_point(v(10,0))
  curve.add_point(v(10,10))
  return curve
}

test('adaptive sampling, cubic posture, packed array copies and projections',()=>{
  const c=corner(),points=c.get_baked_points()
  assert.equal(packedType(points),35)
  assert.deepEqual(Array.from(points),[v(),v(5,0),v(10,0),v(10,5),v(10,10)])
  points.pop()
  assert.equal(c.get_baked_points().length,5)
  assert.equal(c.tessellate().length,3)
  assert.equal(c.tessellate_even_length(5,4).length,9)
  assert.deepEqual(c.sample_baked(-10),v())
  assert.deepEqual(c.sample_baked(21),v(10,10))
  close(c.sample_baked_with_rotation(10).get_rotation(),0)
  close(c.sample_baked_with_rotation(12).get_rotation(),Math.PI/5)
  close(c.sample_baked(12,true).x,10.36)
  assert.deepEqual(c.get_closest_point(v(7,3)),v(7,0))
  assert.equal(c.get_closest_offset(v(7,3)),7)
})

test('editing handles and knots invalidates the copied curve without changing its source',()=>{
  const source=corner(),copy=source.duplicate()
  let changed=0
  copy.changed.connect(()=>changed++)
  copy.remove_point(1)
  copy.set_point_out(0,v(8,-3))
  copy.set_point_in(1,v(-4,8))
  copy.bake_interval=1
  assert.equal(changed,4)
  assert.ok(copy.get_baked_length()>Math.sqrt(200))
  assert.equal(source.get_baked_length(),20)
  assert.deepEqual(source.get_point_in(1),v())
  assert.deepEqual(copy.sample(0,.5),v(6.5,6.875))
  const baked=copy.get_baked_points()
  for(let i=1;i<baked.length;i++)assert.ok(baked[i].minus(baked[i-1]).length()<=1.0001)
  copy.clear_points()
  assert.equal(copy.get_baked_length(),0)
  assert.throws(()=>{copy.bake_interval=0},RangeError)
})

test('follower updates on curve replacement, preserves scale and stops observing detached paths',()=>{
  const root=new Node2D(),tree=new SceneTree(60),path=new Path2D(),cart=new PathFollow2D()
  const first=corner(),second=corner()
  path.curve=first;cart.progress=15;cart.scale=v(2,3);cart.h_offset=2;cart.v_offset=1
  path.add_child(cart);root.add_child(path);tree.mount(root)
  close(cart.position.x,9);close(cart.position.y,7)
  assert.deepEqual(cart.scale,v(2,3))
  cart.progress=-20
  assert.equal(cart.progress,20)
  cart.progress_ratio=.75
  second.set_point_position(2,v(20,0))
  path.curve=second
  assert.deepEqual(cart.position,v(17,1))
  first.set_point_position(2,v(5,4))
  assert.deepEqual(cart.position,v(17,1))
  cart.rotates=false
  cart.rotation=.6
  cart.loop=false
  cart.progress=25
  close(cart.rotation,.6)
  assert.equal(cart.progress,20)
  root.remove_child(path)
  const p=cart.position
  second.set_point_position(2,v(10,10))
  assert.deepEqual(cart.position,p)
  root.add_child(path)
  assert.deepEqual(cart.position,v(12,11))
})
