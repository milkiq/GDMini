import test from 'node:test'
import assert from 'node:assert/strict'
import {Camera2D,Game,Node2D,Parallax2D,SubViewport,Vector2,Vector2i,Viewport2D} from '@gdmini/engine2d'

const v=(x,y)=>new Vector2(x,y)
function scene(){
  const root=new Node2D(),camera=new Camera2D(),layer=new Parallax2D()
  layer.scroll_scale=v(.5,.25)
  root.add_child(layer)
  camera.position=v(160,90)
  root.add_child(camera)
  const game=new Game(root,60,{viewport:new Viewport2D(320,180)})
  return {root,camera,layer,game}
}

test('Camera2D delays motion per axis, then crosses the margin at the current zoom',()=>{
  const {camera:c,layer}=scene()
  c.drag_horizontal_enabled=c.drag_vertical_enabled=true
  c.drag_left_margin=.125
  c.drag_right_margin=.25
  c.drag_top_margin=.5
  c.drag_bottom_margin=.25
  c.position=v(182,100)
  c.force_update_scroll()
  assert.deepEqual(c.get_target_position(),v(160,90))
  c.position=v(220,126)
  c.force_update_scroll()
  assert.deepEqual(c.get_target_position(),v(180,103.5))
  c.zoom=v(2,.5)
  assert.deepEqual(c.get_target_position(),v(200,103.5))
  assert.deepEqual(layer.screen_offset,v(40,13.5))
  c.drag_vertical_enabled=false
  c.position=v(180,90)
  c.force_update_scroll()
  assert.deepEqual(c.get_target_position(),v(190,90))
})

test('Camera2D explicit offsets, align and top-left anchor follow the 4.8 margin conventions',()=>{
  const {camera:c}=scene()
  c.set_drag_horizontal_enabled(true)
  c.set_drag_vertical_enabled(true)
  for(const [i,m] of [.25,.25,.5,.75].entries())c.set_drag_margin(i,m)
  c.zoom=v(2,.5)
  c.set_drag_horizontal_offset(-.75)
  assert.deepEqual(c.get_target_position(),v(100,90))
  c.set_drag_vertical_offset(.5)
  assert.deepEqual(c.get_target_position(),v(120,101.25))
  c.align()
  assert.deepEqual(c.get_target_position(),v(120,123.75))
  c.anchor_mode=0
  c.drag_vertical_offset=-1.25
  assert.deepEqual(c.get_target_position(),v(160,90))
  assert.deepEqual(c.get_screen_center_position(),v(240,270))
  c.anchor_mode=1
  assert.deepEqual(c.get_target_position(),v(160,5.625))
})

test('Camera2D transfers a live camera while preserving the old viewport canvas pose',()=>{
  const {root,camera:c,game,layer}=scene()
  const mini=new SubViewport(),other=new Parallax2D()
  mini.size=new Vector2i(100,60)
  mini.add_child(other)
  root.add_child(mini)
  c.position=v(192,78)
  c.force_update_scroll()
  const pose=game.viewport.canvasTransform
  c.custom_viewport=mini
  assert.equal(c.is_current(),false)
  assert.equal(mini.get_camera_2d(),null)
  c.make_current()
  c.position=v(800,812)
  c.force_update_scroll()
  assert.equal(c.is_current(),true)
  assert.equal(mini.get_camera_2d(),c)
  assert.equal(game.viewport.activeCamera,c)
  assert.deepEqual(game.viewport.canvasTransform,pose)
  assert.deepEqual(layer.screen_offset,v(32,-12))
  assert.deepEqual(other.screen_offset,v(750,782))
  c.free()
  assert.equal(game.viewport.activeCamera,null)
  assert.equal(mini.get_camera_2d(),null)
})

test('Camera2D selects the fallback immediately and applies its pose on the next update',()=>{
  const {root,camera:c,game}=scene()
  const backup=new Camera2D()
  backup.position=v(28,49)
  root.add_child(backup)
  const old=game.viewport.canvasTransform
  c.enabled=false
  assert.equal(backup.is_current(),true)
  assert.deepEqual(backup.get_target_position(),v(0,0))
  assert.deepEqual(game.viewport.canvasTransform,old)
  backup.force_update_scroll()
  assert.deepEqual(game.viewport.canvasTransform.slice(-2),[132,41])
  c.enabled=true
  assert.equal(c.is_current(),false)
  c.make_current()
  assert.equal(c.is_current(),true)
})
