import assert from 'node:assert/strict'
import {test} from 'node:test'
import {ArrayMesh,MeshInstance2D,MultiMesh,MultiMeshInstance2D,QuadMesh,PlaneMesh,
  Vector2,Vector3,Color,Transform2D,packedType} from '../dist/index.js'

const identity=[1,0,0,1,0,0]
function draw(node,transform=identity){
  const out=[]
  node.drawCommands(transform,out)
  return out
}
test('shared quad refreshes size, UV, topology and winding without leaking returned arrays',()=>{
  const quad=new QuadMesh(),item=new MeshInstance2D()
  item.mesh=quad
  assert.deepEqual(draw(item)[0].points[0],new Vector2(.5,-.5))
  const first=quad.get_mesh_arrays()
  assert.deepEqual(first[12],[0,1,2,1,3,2])
  assert.deepEqual(first[4],[new Vector2(1,1),new Vector2(0,1),new Vector2(1,0),new Vector2(0,0)])
  first[12][0]=1234
  assert.equal(draw(item)[0].mesh.indices[0],0)
  quad.size=new Vector2(12,10)
  quad.center_offset=new Vector3(5,7,2)
  quad.flip_faces=true
  quad.subdivide_depth=1
  const frame=draw(item)[0]
  assert.deepEqual(frame.points[0],new Vector2(11,2))
  assert.deepEqual(frame.mesh.indices.slice(0,3),[1,0,2])
  assert.equal(quad.get_faces().length,12)
  assert.equal(packedType(quad.get_faces()),36)
  const other=quad.duplicate()
  assert(other instanceof QuadMesh)
  other.subdivide_width=1048576
  assert.throws(()=>other.get_faces(),/MESH2D_PLANE/)
  assert.equal(quad.subdivide_width,0)
  assert.equal(new PlaneMesh().orientation,1)
})

test('2D ArrayMesh surfaces own vertex data and reject malformed attribute streams',()=>{
  const mesh=new ArrayMesh(),n=new MeshInstance2D(),a=Array(13).fill(null)
  n.mesh=mesh
  a[0]=[new Vector2(0,0),new Vector2(3,0),new Vector2(0,4)]
  a[3]=[new Color(1,0,0),new Color(0,1,0),new Color(0,0,1)]
  a[4]=[new Vector2(),new Vector2(1,0),new Vector2(0,1)]
  mesh.add_surface_from_arrays(3,a)
  a[0][0]=new Vector2(-1,-1)
  a[3][0]=new Color()
  const cmd=draw(n)[0]
  assert.deepEqual(cmd.points[0],new Vector2())
  assert.deepEqual(cmd.mesh.colors[0],new Color(1,0,0))
  assert.equal(mesh.surface_get_array_index_len(0),0)
  assert.deepEqual(cmd.mesh.indices,[0,1,2])
  a[12]=[0,1,5]
  assert.throws(()=>mesh.add_surface_from_arrays(3,a),/MESH2D_SURFACE/)
  a[12]=[2,1,0]
  mesh.add_surface_from_arrays(3,a)
  assert.equal(mesh.surface_get_array_index_len(1),3)
  mesh.surface_remove(0)
  const second=mesh.duplicate()
  mesh.clear_surfaces()
  assert.equal(second.get_surface_count(),1)
  assert.deepEqual(draw(n),[])
  assert.throws(()=>mesh.add_surface_from_arrays(1,a),/MESH2D_SURFACE/)
})

test('MultiMesh public buffers are copied, transformed in local space and use half precision',()=>{
  const m=new MultiMesh(),n=new MultiMeshInstance2D()
  n.multimesh=m
  m.mesh=new QuadMesh()
  m.use_colors=true
  m.use_custom_data=true
  m.instance_count=2
  m.use_colors=false
  assert(m.use_colors)
  m.set_instance_transform_2d(0,new Transform2D(new Vector2(2,3),new Vector2(4,5),new Vector2(6,7)))
  m.set_instance_color(0,new Color(.25,.5,1,.2))
  m.set_instance_custom_data(0,new Color(.75,.625,.125,.0625))
  const b=m.buffer
  assert.equal(packedType(b),32)
  assert.equal(b.length,32)
  assert.deepEqual(b.slice(0,16),[2,4,0,6,3,5,0,7,.25,.5,1,.199951171875,.75,.625,.125,.0625])
  b[3]=400
  assert.equal(m.get_instance_transform_2d(0).origin.x,6)
  assert.deepEqual(draw(n,[2,0,0,3,1,1])[0].transform,[4,9,8,15,13,22])
  m.buffer=b
  assert.equal(m.get_instance_transform_2d(0).origin.x,400)
  const copy=m.duplicate(true)
  assert.notEqual(copy.mesh,m.mesh)
  assert.deepEqual(copy.buffer,b)
  m.visible_instance_count=0
  assert.deepEqual(draw(n),[])
  assert.throws(()=>{m.buffer=[1]},/MESH2D_BUFFER/)
  assert.throws(()=>m.get_instance_transform_2d(2),/instance index/)
  assert.throws(()=>{m.instance_count=1e10},/MESH2D_INSTANCES/)
  m.instance_count=0
  assert.throws(()=>{m.transform_format=1},/TRANSFORM_2D/)
})

test('both mesh nodes signal a texture identity change once and retain the draw attributes',()=>{
  for(const node of [new MeshInstance2D(),new MultiMeshInstance2D()]){
    const texture={asset:'sheet',width:2,height:2}
    let changes=0
    node.texture_changed.connect(()=>changes++)
    node.set_texture(texture)
    node.texture=texture
    assert.equal(changes,1)
    assert.equal(node.get_texture(),texture)
    node.set_texture(null)
    assert.equal(changes,2)
  }
})
