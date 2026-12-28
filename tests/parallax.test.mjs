import test from 'node:test'
import assert from 'node:assert/strict'
import {Game,Viewport2D,Camera2D,Node2D,Parallax2D,ColorRect,Vector2,Color} from '@gdmini/engine2d'

const v=(x,y)=>new Vector2(x,y)

test('Parallax2D uses the current camera center, logical viewport parity and per-view listeners',()=>{
  const root=new Node2D(),layer=new Parallax2D(),cam=new Camera2D()
  const viewport=new Viewport2D(320,180,'linear',true)
  new Game(root,20,{viewport})
  root.add_child(layer)
  layer.scroll_scale=v(.5,.25)
  layer.scroll_offset=v(2,3)
  cam.position=v(280.25,102.75)
  root.add_child(cam)
  cam.force_update_scroll()
  assert.deepEqual(layer.screen_offset,v(120,13))
  assert.deepEqual(layer.position,v(62,12.75))
  viewport.resize(321,181)
  assert.deepEqual(layer.screen_offset,v(119,12))
  layer.ignore_camera_scroll=true
  layer.screen_offset=v(-23,55)
  cam.position=v(4,5)
  cam.force_update_scroll()
  assert.deepEqual(layer.position,v(-9.5,44.25))
  layer.ignore_camera_scroll=false
  assert.deepEqual(layer.screen_offset,v(-23,55))
  cam.force_update_scroll()
  assert.deepEqual(layer.screen_offset,v(-157,-86))
  root.remove_child(layer)
  cam.position=v(700,800)
  cam.force_update_scroll()
  root.add_child(layer)
  assert.deepEqual(layer.screen_offset,v(-157,-86))
  cam.force_update_scroll()
  assert.deepEqual(layer.screen_offset,v(539,709))
  const other=new Node2D(),camera=new Camera2D()
  new Game(other,20,{viewport:new Viewport2D(80,120)})
  other.add_child(camera)
  camera.position=v(42,12)
  camera.force_update_scroll()
  assert.deepEqual(layer.screen_offset,v(539,709))
})

test('Parallax2D defers scale and limit changes until a scroll update and skips invalid intervals',()=>{
  const root=new Node2D(),p=new Parallax2D()
  new Game(root,20,{viewport:new Viewport2D(320,180)})
  p.position=v(900,-200)
  p.scroll_scale=v(.5,1.5)
  p.scroll_offset=v(-10,7)
  p.screen_offset=v(80,-22)
  p.repeat_times=0
  p.repeat_size=v(-12,-16)
  assert.equal(p.repeat_times,1)
  assert.deepEqual(p.repeat_size,v(0,0))
  assert.deepEqual(p.position,v(900,-200))
  root.add_child(p)
  assert.equal(p.physics_interpolation_mode,2)
  assert.deepEqual(p.position,v(30,18))
  p.scroll_scale=v(.25,-.5)
  p.limit_begin=v(0,30)
  p.limit_end=v(360,170)
  p.screen_offset=v(80,-22)
  assert.deepEqual(p.position,v(30,18))
  p.screen_offset=v(81,-21)
  assert.deepEqual(p.position,v(61,-24.5))
  p.follow_viewport=false
  assert.deepEqual(p.position,v(61,-24.5))
  p.scroll_offset=v(-11,7)
  assert.deepEqual(p.position,v(-21,-3.5))
})

test('Parallax2D only autoscrolls active layers and wraps by the unscaled period',()=>{
  const p=new Parallax2D(),game=new Game(p,20)
  p.scroll_scale=v(.5,.25)
  p.screen_offset=v(4,7)
  p.scroll_offset=v(-8,15)
  p.autoscroll=v(-120,100)
  game.frame(.05)
  assert.deepEqual(p.scroll_offset,v(-8,15))
  p.repeat_size=v(16,0)
  game.frame(.05)
  assert.deepEqual(p.scroll_offset,v(2,20))
  game.frame(.05)
  assert.deepEqual(p.scroll_offset,v(12,25))
  p.repeat_size=v(16,12)
  p.scale=v(2,1.5)
  game.frame(.05)
  assert.deepEqual(p.scroll_offset,v(6,6))
  assert.deepEqual(p.position,v(-24,-6.75))
  game.tree.paused=true
  game.frame(.05)
  assert.deepEqual(p.scroll_offset,v(6,6))
  game.tree.paused=false
  p.autoscroll=v(0,0)
  game.frame(.05)
  assert.deepEqual(p.scroll_offset,v(6,6))
})

function grid(){
  const scene=new Node2D(),layer=new Parallax2D()
  scene.add_child(layer)
  const game=new Game(scene,20,{viewport:new Viewport2D(200,120)})
  const block=new ColorRect()
  block.size=v(8,5)
  block.position=v(75,48)
  layer.add_child(block)
  const draw=()=>game.frame(0)
  const coords=()=>draw().map(c=>c.transform.slice(-2))
  return {scene,layer,block,draw,coords}
}
function renderer(name,checkCase){
  test('Parallax2D '+name,()=>checkCase(grid()))
}
renderer('1 axis, odd and even copy counts',({layer,coords})=>{
  layer.repeat_size=v(20,0)
  assert.deepEqual(coords(),[[75,48],[95,48]])
  layer.repeat_times=2
  assert.deepEqual(coords(),[[55,48],[75,48],[95,48]])
  layer.repeat_times=3
  assert.deepEqual(coords(),[[55,48],[75,48],[95,48],[115,48]])
})
renderer('2 axes in scanline order',({layer,coords})=>{
  layer.repeat_size=v(20,15)
  assert.deepEqual(coords(),[[75,48],[95,48],[75,63],[95,63]])
})
renderer('source transform, independent child transform',({layer,block,coords})=>{
  layer.scale=v(2,3)
  block.scale=v(.4,.75)
  block.position=v(10,10)
  layer.repeat_size=v(12,8)
  assert.deepEqual(coords(),[[20,30],[44,30],[20,54],[44,54]])
})
renderer('rotated repeat axis',({layer,scene,block,coords})=>{
  scene.position=v(80,0)
  layer.rotation=Math.PI/2
  block.position=v(20,10)
  layer.repeat_size=v(30,0)
  const got=coords()
  assert.equal(got.length,2)
  for(const [i,[x,y]] of got.entries()){
    assert.ok(Math.abs(x-70)<.0001)
    assert.ok(Math.abs(y-(20+30*i))<.0001)
  }
})
renderer('nearest active repeat and top_level',({layer,block,coords})=>{
  layer.repeat_size=v(20,0)
  layer.remove_child(block)
  const inner=new Parallax2D()
  layer.add_child(inner)
  inner.add_child(block)
  assert.deepEqual(coords(),[[75,48],[95,48]])
  inner.repeat_size=v(0,11)
  assert.deepEqual(coords(),[[75,48],[75,59]])
  block.top_level=true
  assert.deepEqual(coords(),[[75,48]])
})
renderer('Control clip uses union and outer intersection',({scene,layer,block,draw})=>{
  layer.repeat_size=v(20,15)
  block.clip_contents=true
  const inner=new ColorRect()
  inner.size=v(30,18)
  block.add_child(inner)
  for(const cmd of draw())assert.deepEqual(cmd.clip,[75,48,28,20])
  scene.remove_child(layer)
  const outer=new ColorRect()
  outer.size=v(86,54)
  outer.clip_contents=true
  scene.add_child(outer)
  outer.add_child(layer)
  const cmds=draw().slice(1)
  assert.ok(cmds.length>0)
  for(const cmd of cmds)assert.deepEqual(cmd.clip,[75,48,11,6])
})
renderer('million repeats bounded by visible copies',({layer,coords})=>{
  layer.repeat_size=v(20,15)
  layer.repeat_times=1000000
  const count=coords().length
  assert.ok(count>60&&count<160,'unbounded repetitions')
})
renderer('one call per item, grouped commands and stable sibling order',({layer,block,draw})=>{
  layer.repeat_size=v(20,0)
  let calls=0
  block.drawCommands=(m,commands)=>{
    calls++
    for(const n of [1,2])commands.push({kind:'rect',size:v(8,5),color:new Color(n,0,0,1),transform:m})
  }
  const second=new ColorRect()
  second.size=v(5,5)
  second.position=v(85,50)
  second.color=new Color(3,0,0,1)
  layer.add_child(second)
  const commands=draw()
  assert.equal(calls,1)
  assert.deepEqual(commands.map(c=>[c.color.r,c.transform[4]]),[[1,75],[2,75],[1,95],[2,95],[3,85],[3,105]])
  layer.visible=false
  assert.equal(draw().length,0)
  assert.equal(calls,1)
})
renderer('repeated clip_children is diagnosed separately from a Control clip',({layer,block,draw})=>{
  layer.repeat_size=v(20,0)
  block.clip_children=1
  assert.throws(draw,/Repeated clip_children/)
})
