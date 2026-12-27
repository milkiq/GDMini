import test from 'node:test'
import assert from 'node:assert/strict'
import {Node2D,Color,Vector2,Renderer2D,Game,CanvasLayer,Viewport2D,ViewportMapping,Window} from '@gdmini/engine2d'

class Block extends Node2D{
  drawCommands(transform,out){
    out.push({kind:'rect',transform,color:new Color(1,0,0),size:new Vector2(3,3)})
  }
}

test('culling a CanvasItem skips its own canvas descendants, not a separate CanvasLayer',()=>{
  const view=new Viewport2D(160,120),root=new Window(view),parent=new Block(),child=new Block()
  const layer=new CanvasLayer(),popup=new Block()
  root.add_child(parent)
  parent.add_child(child)
  parent.add_child(layer)
  layer.add_child(popup)
  new Game(root,60,{viewport:view})
  const renderer=new Renderer2D(view),count=()=>renderer.collect(root).length
  assert.equal(count(),3)
  parent.visibility_layer=2
  root.canvas_cull_mask=1
  assert.equal(count(),1)
  assert.equal(parent.is_visible_in_tree(),true)
  assert.equal(child.is_visible_in_tree(),true)
  root.set_canvas_cull_mask_bit(1,true)
  assert.equal(count(),3)
  root.set_canvas_cull_mask_bit(0,false)
  assert.equal(count(),1)
  child.set_visibility_layer_bit(31,true)
  root.set_canvas_cull_mask_bit(31,true)
  assert.equal(count(),2)
  assert.equal(child.visibility_layer,2147483649)
  assert.equal(root.get_canvas_cull_mask(),2147483650)
})

test('screen and viewport transforms include host letterboxing, pointer coordinates do not',()=>{
  const mapping=new ViewportMapping(160,120,400,240),view=new Viewport2D(160,120,'nearest',false,mapping)
  const root=new Window(view),child=new Block()
  root.add_child(child)
  child.position=new Vector2(10,5)
  new Game(root,60,{viewport:view})
  assert.deepEqual(child.get_viewport_transform().origin,mapping.toPixels(new Vector2()))
  assert.deepEqual(child.get_screen_transform().origin,mapping.toPixels(child.position))
  assert.deepEqual(child.make_canvas_position_local(new Vector2(11,7)),new Vector2(1,2))
})
