import test from 'node:test'
import assert from 'node:assert/strict'
import {SceneTree,Node,canvasTransforms} from '../dist/tree.js'
import {Node2D} from '../dist/canvas.js'
import {Transform2D} from '../dist/affine.js'
import {Vector2,Vector3} from '../dist/value.js'
import {Basis,Transform3D} from '../dist/space-math.js'
import {RemoteTransform2D} from '../dist/remote-transform-2d.js'
import {Node3D} from '../dist/spatial/nodes.js'
import {CanvasNode} from '../dist/spatial/canvas.js'
import {RemoteTransform3D} from '../dist/spatial/remote-3d.js'
import {SpatialRemoteTransform2D} from '../dist/spatial/remote-2d.js'

for(const [label,Base,Remote] of [
  ['2D',Node2D,RemoteTransform2D],['3D',Node3D,RemoteTransform3D],
  ['2D in 3D',CanvasNode,SpatialRemoteTransform2D],
]){
  const space=Base===Node3D
  const world={project:{lineage:{}},destroy:n=>Node.prototype.free.call(n)}
  const v=x=>space?new Vector3(x,2*x,-x||0):new Vector2(x,2*x)
  const make=name=>Object.assign(new Base(world,space?'Node3D':'Node2D'),{name})
  class Link extends Remote {
    events=[]
    _notification(what){if([35,44,2000,2001].includes(what))this.events.push(what)}
  }
  const link=(name,remote_path,use_global_coordinates)=>Object.assign(
    new Link(world,space?'RemoteTransform3D':'RemoteTransform2D'),{name,remote_path,use_global_coordinates})
  function setup(global){
    const tree=new SceneTree(),root=make('Root'),a=make('A'),b=make('B'),dst=make('Target')
    const src=link('Source','../../B/Target',global)
    a.position=v(10);b.position=v(3);src.position=v(1);dst.position=v(50)
    a.add_child(src);b.add_child(dst);root.add_child(a);root.add_child(b)
    tree.mount(root)
    return {tree,src,dst,a,b}
  }

  test(label+' remote notification timing, interpolation and top level',()=>{
    const {tree,src,dst,a}=setup(true)
    assert.deepEqual(dst.position,v(50))
    tree.process(1/60)
    assert.deepEqual(dst.position,v(8))
    src.position=v(2);a.position=v(20)
    assert.deepEqual(dst.position,v(8))
    src.force_update_transform()
    assert.deepEqual(dst.position,v(19))
    assert.deepEqual(src.events,[2000,2000])
    src.top_level=true
    src.force_update_transform()
    assert.deepEqual(src.global_position,v(space?22:2))
    dst.position=v(55);a.position=v(30);tree.process(1/60)
    assert.deepEqual(dst.position,v(55))
    tree.physics_interpolation=true
    dst.position=v(99);src.events.length=0
    src.reset_physics_interpolation()
    assert.deepEqual(dst.position,v(space?19:-1))
    assert.deepEqual(src.events,[2001])
  })

  test(label+' local matrix write is atomic, masks keep the reflected basis',()=>{
    const {tree,src,dst}=setup(false)
    tree.process(1/60)
    assert.deepEqual(dst.position,v(space?50:1))
    const source=space?new Transform3D(new Basis(new Vector3(-3,-4,0),new Vector3(-6,2,1)),v(4)):
      new Transform2D(new Vector2(-3,-4),new Vector2(-6,2),v(4))
    src.events.length=0
    src.transform=source
    assert.deepEqual(src.events,[space?44:35])
    assert.deepEqual(dst.transform,source)
    src.update_position=false;src.update_rotation=false
    dst.transform=space?new Transform3D(new Basis(),v(9)):new Transform2D(0,v(9))
    src.position=v(10)
    assert.deepEqual(dst.position,v(9))
    const b=space?dst.basis:dst.transform
    assert.equal(b.x.x,5)
    assert.ok(Math.abs(b.y.y-(space?Math.sqrt(41):-Math.sqrt(40)))<0.000002)
  })

  test(label+' cache follows identity, refresh waits for a change, reentry resolves again',()=>{
    const {tree,src,dst,a,b}=setup(false)
    tree.process(1/60)
    src.position=v(2)
    b.remove_child(dst);src.position=v(3)
    assert.deepEqual(dst.position,v(2))
    dst.name='Old';a.add_child(dst)
    const replacement=make('Target');b.add_child(replacement)
    src.position=v(4)
    assert.deepEqual(dst.position,v(4))
    src.force_update_cache()
    assert.deepEqual(replacement.position,v(0))
    src.position=v(5)
    assert.deepEqual(replacement.position,v(5))
    replacement.free()
    const next=make('Target');b.add_child(next)
    src.position=v(6)
    assert.deepEqual(next.position,v(0))
    a.remove_child(src);a.add_child(src);src.position=v(7)
    assert.deepEqual(next.position,v(7))
    for(const path of ['.','..','../Missing']){
      src.remote_path=path;src.position=v(8)
    }
    assert.deepEqual(a.position,v(10))
    assert.deepEqual(next.position,v(7))
  })

  test(label+' local, queued and cross-parent cycles settle and recover',()=>{
    for(const [global,ancestor] of [[false,false],[true,false],[true,true]]){
      const {tree,src,a,b}=setup(global)
      const peer=link('Peer',ancestor?'../../A':'../../A/Source',global)
      b.add_child(peer)
      src.remote_path=ancestor?'../../B':'../../B/Peer'
      src.position=v(12);peer.position=v(8)
      tree.process(1/60);tree.process(1/60)
      assert.equal(tree[canvasTransforms]?.size??0,0)
      assert.deepEqual(peer.position,v(8))
      assert.deepEqual(a.position,v(10))
      peer.remote_path=''
      src.position=v(9);src.force_update_transform()
      assert.deepEqual((ancestor?b:peer).position,v(global?(ancestor?19:16):9))
    }
  })
}
