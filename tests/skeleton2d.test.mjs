import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone2D,Node2D,Polygon2D,SceneTree,Skeleton2D,SkeletonModificationStack2D,
  Transform2D,Vector2} from '@gdmini/engine2d'

const v=(x=0,y=0)=>new Vector2(x,y)
const at=(x=0,y=0)=>new Transform2D(0,v(x,y))
const close=(x,y)=>assert.ok(Math.abs(x-y)<.0001,x+' versus '+y)
function bone(name,x=0,y=0){
  const item=new Bone2D()
  item.name=name;item.rest=at(x,y);item.apply_rest()
  return item
}
function stage(){
  const tree=new SceneTree(60),root=new Node2D(),rig=new Skeleton2D(),mesh=new Polygon2D()
  rig.name='Rig';mesh.name='Mesh'
  root.add_child(rig);root.add_child(mesh)
  mesh.polygon=[v(1,1),v(11,1),v(11,11),v(1,11)]
  mesh.skeleton='../Rig'
  return {tree,root,rig,mesh}
}
function draw(mesh){
  const rows=[]
  mesh.drawCommands([1,0,0,1,0,0],rows)
  assert.equal(rows.length,1)
  return rows[0]
}

test('bone order and signals track only continuous parent chains and bind changes',()=>{
  const {tree,root,rig}=stage(),events=[]
  const a=bone('A',2,3),b=bone('B',3,4),c=bone('C',7,1)
  const socket=new Node2D(),loose=bone('Loose')
  rig.add_child(a);a.add_child(socket);socket.add_child(loose);a.add_child(b);rig.add_child(c)
  rig.bone_setup_changed.connect(()=>events.push(rig.get_bone_count()))
  tree.mount(root)
  assert.deepEqual(events,[3])
  assert.equal(loose.get_index_in_skeleton(),-1)
  assert.equal(b.get_index_in_skeleton(),1)
  assert.equal(a.get_length(),5)
  assert.deepEqual(b.get_skeleton_rest().origin,v(5,7))
  b.position=v(0,10)
  tree.process(.01)
  assert.equal(a.get_length(),5)
  assert.deepEqual(events,[3])
  rig.move_child(c,0)
  assert.equal(b.get_index_in_skeleton(),2)
  b.rest=at(4,4);b.rest=at(4,5)
  tree.process(.01)
  assert.deepEqual(events,[3,3,3])
  rig.remove_child(a)
  assert.equal(rig.get_bone_count(),1)
  assert.deepEqual(b.get_skeleton_rest().origin,v(4,5))
  rig.add_child(a)
  assert.equal(rig.get_bone_count(),3)
  assert.deepEqual(events,[3,3,3,1,3])
})

test('stored pose, empty stack and local animation use separate baseline transforms',()=>{
  const {tree,root,rig}=stage(),arm=bone('Arm',2,4),stack=new SkeletonModificationStack2D()
  rig.add_child(arm);tree.mount(root)
  const rid=rig.get_skeleton()
  rig.set_bone_local_pose_override(0,at(6,8),.5,false)
  tree.process(.01)
  assert.deepEqual(arm.position,v(2,4))
  rig.modification_stack=stack
  assert.equal(stack.get_skeleton(),rig)
  tree.physicsStep()
  assert.deepEqual(arm.position,v(2,4))
  tree.process(.01);tree.process(.01)
  assert.deepEqual(arm.position,v(4,6))
  arm.position=v(12,16)
  tree.process(.01)
  assert.deepEqual(arm.position,v(9,12))
  root.remove_child(rig)
  assert.deepEqual(arm.position,v(12,16))
  root.add_child(rig)
  assert.equal(rig.get_skeleton(),rid)
  rig.set_modification_stack(null)
  assert.equal(stack.get_is_setup(),false)
})

test('four strongest weights use stable tie order, UNORM16 and the skeleton origin for zero sums',()=>{
  const {tree,root,rig,mesh}=stage()
  rig.position=v(4,6)
  for(let i=1;i<=5;i++){
    const item=bone('B'+i)
    rig.add_child(item);item.position=v(i*10,0)
    mesh.add_bone(item.name,[1,i,0,0])
  }
  tree.mount(root)
  let p=draw(mesh).points
  close(p[0].x,4+(-3+25)*4*16383/65535)
  close(p[1].x,4+[2,3,4,5].reduce((s,w)=>s+(7+10*w)*Math.trunc(65535*w/14)/65535,0))
  assert.deepEqual(p[2],v(4,6))
  const copy=mesh.get_bone_weights(0)
  copy[2]=1
  assert.equal(mesh.get_bone_weights(0)[2],0)
  mesh.set_bone_weights(0,copy)
  mesh.set_bone_path(0,'B4')
  p=draw(mesh).points
  close(p[2].x,51)
  mesh.clear_bones()
  assert.deepEqual(draw(mesh).points,mesh.polygon)
})

test('skin follows changed rest and path, keeps source UVs and triangulates before folding',()=>{
  const {tree,root,rig,mesh}=stage(),arm=bone('Arm')
  rig.add_child(arm);tree.mount(root)
  mesh.bones=['Arm',[0,0,1,1],'Arm',[1,1,0,0]]
  mesh.uv=mesh.polygon
  const bind=draw(mesh)
  arm.position=v(0,-10)
  mesh.add_bone('Invalid',[1,1,1,1])
  mesh.add_bone('Arm',[1])
  const anchor=bone('Anchor');rig.add_child(anchor)
  mesh.set_bone_path(1,'Anchor')
  const line=draw(mesh)
  assert.deepEqual(line.points[2],v(11,1))
  assert.deepEqual(line.mesh.indices,bind.mesh.indices)
  assert.deepEqual(line.mesh.uv,mesh.polygon)
  arm.rest=at(0,-10)
  assert.deepEqual(draw(mesh).points,mesh.polygon)
  arm.rest=at();arm.position=v(30,20)
  mesh.invert_enabled=true
  const inverse=draw(mesh).points
  mesh.clear_bones()
  assert.deepEqual(draw(mesh).points,inverse)
})
