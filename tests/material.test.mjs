import assert from 'node:assert/strict'
import test from 'node:test'
import {
  Canvas2DRenderer, CanvasItemMaterial, Color, ColorRect, Material, Node, Node2D,
  Renderer2D, Resource, Vector2, ViewportMapping, checkedCast, nativeAs
} from '@gdmini/engine2d'

class Mark extends Node2D {
  drawCommands(transform,out){
    out.push({kind:'rect',transform,color:new Color(1,0,0,0.5),size:new Vector2(4,4)})
  }
}
const frame=n=>new Renderer2D().collect(n)
const flags=n=>frame(n).map(c=>Object.hasOwn(c,'additive')?c.additive:false)

test('CanvasItemMaterial defaults, accessors, invalid values and shared identity',()=>{
  const node=new Node2D(),material=new CanvasItemMaterial()
  assert.ok(material instanceof Material&&material instanceof Resource)
  assert.equal(material.get_blend_mode(),CanvasItemMaterial.BLEND_MODE_MIX)
  assert.equal(node.material,null)
  assert.equal(node.get_use_parent_material(),false)
  node.set_material(material)
  assert.equal(node.get_material(),material)
  node.material.blend_mode=CanvasItemMaterial.BLEND_MODE_ADD
  assert.equal(material.blend_mode,1)
  for(const invalid of [-1,2,3,4,1.5,'1',true,null,NaN,Infinity]){
    assert.throws(()=>material.set_blend_mode(invalid),/MIX or ADD/)
  }
  assert.equal(material.blend_mode,1)
  assert.throws(()=>node.material=new Resource(),/CanvasItemMaterial/)
  assert.equal(node.material,material)
  node.set_material(null)
  assert.equal(node.material,null)
})

test('inheritance crosses no null owner, canvas root or non-CanvasItem boundary',()=>{
  const root=new Mark(),branch=new Mark(),leaf=new Mark(),gap=new Node(),separate=new Mark()
  const add=new CanvasItemMaterial(1),mix=new CanvasItemMaterial()
  root.add_child(branch);branch.add_child(leaf);branch.add_child(gap);gap.add_child(separate)
  root.material=add;root.use_parent_material=true
  branch.material=mix;branch.use_parent_material=true
  leaf.material=add;leaf.use_parent_material=true
  separate.material=add;separate.use_parent_material=true
  assert.deepEqual(flags(root),[true,true,true,true])
  branch.use_parent_material=false
  assert.deepEqual(flags(root),[true,false,false,true])
  branch.material=null
  assert.deepEqual(flags(root),[true,false,false,true])
  leaf.set_use_parent_material(false)
  assert.deepEqual(flags(root),[true,false,true,true])
  add.blend_mode=0
  assert.deepEqual(flags(root),[false,false,false,false])
  assert.ok(frame(root).every(c=>!Object.hasOwn(c,'additive')))
})

test('blend follows the command through behind-parent and z ordering',()=>{
  const root=new Mark(),a=new Mark(),b=new Mark()
  root.material=new CanvasItemMaterial(1)
  a.show_behind_parent=true
  root.add_child(a);root.add_child(b)
  assert.deepEqual(flags(root),[false,true,false])
  a.z_index=1
  assert.deepEqual(flags(root),[true,false,false])
  b.use_parent_material=true
  assert.deepEqual(flags(root),[true,true,false])
})

test('missing Canvas ADD support fails explicitly and restores the caller state',()=>{
  let depth=0
  const ctx={save(){depth++},restore(){depth--},setTransform(){},transform(){},fillRect(){},
             beginPath(){},clip(){},rect(){}}
  const renderer=new Canvas2DRenderer(ctx,()=>null,[0,0,0,1])
  const view=new ViewportMapping(8,8,8,8),node=new Mark()
  renderer.present(view,frame(node))
  node.material=new CanvasItemMaterial(1)
  assert.throws(()=>renderer.present(view,frame(node)),/Canvas ADD unavailable/)
  assert.equal(depth,0)
  Object.defineProperty(ctx,'globalCompositeOperation',{get:()=> 'source-over',set(){}})
  assert.throws(()=>renderer.present(view,frame(node)),/Canvas ADD unavailable/)
  assert.equal(depth,0)
})

test('soft native casts preserve object identity and never weaken checked assignments',()=>{
  const rect=new ColorRect(),mat=new CanvasItemMaterial()
  assert.equal(nativeAs(rect,Node),rect)
  assert.equal(nativeAs(rect,ColorRect),rect)
  assert.equal(nativeAs(mat,Material),mat)
  assert.equal(nativeAs(rect,Material),null)
  assert.equal(nativeAs(null,Node2D),null)
  assert.throws(()=>checkedCast(rect,Material),/Incompatible script reference/)
  assert.equal(checkedCast(mat,Material),mat)
})
