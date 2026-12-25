import test from 'node:test'
import assert from 'node:assert/strict'
import * as gd from '@gdmini/engine2d'

const v=(x,y)=>new gd.Vector2(x,y)
const close=(a,b,e=.00025)=>assert(Math.abs(a-b)<=e, a+' differs from '+b)
const same=(p,q,e)=>{close(p.x,q.x,e);close(p.y,q.y,e)}
const touch=(x,y,pressed=true,index=1,cancel=false)=>new gd.InputEventScreenTouch(v(x,y),index,pressed,cancel)
const mount=(root,w=256,h=144)=>new gd.Game(root,60,{viewport:new gd.Viewport2D(w,h)})
const child=(p,n)=>{p.add_child(n);return n}
function square(p,x,y){
  const n=child(p,new gd.Polygon2D())
  n.position=v(x,y)
  n.polygon=[v(-4,-4),v(4,-4),v(4,4),v(-4,4)]
  return n
}

test('display mapping round trips odd surfaces and fractional DPR with half-open edges',()=>{
  for(const [w,h] of [[256,144],[640,288],[384,892],[777,1413],[1337,675],[375,667]]){
    for(const dpr of [1,1.25,1.5,2,2.625,3]){
      for(const aspect of ['keep','ignore']){
        const px=Math.round(w*dpr),py=Math.round(h*dpr)
        const m=new gd.ViewportMapping(256,144,px,py,aspect)
        // Godot rounds a half-pixel margin up after fitting whole pixels.
        const fittedW=aspect==='keep'?Math.min(px,Math.floor(py*16/9)):px
        const fittedH=aspect==='keep'?Math.min(py,Math.floor(px*9/16)):py
        same(m.toPixels(v(128,72)),v(Math.round((px-fittedW)/2)+fittedW/2,Math.round((py-fittedH)/2)+fittedH/2))
        assert.deepEqual([m.renderWidth,m.renderHeight],[fittedW,fittedH])
        for(let i=0;i<=31;i++){
          const p=v(i*9-12,160-i*5)
          same(m.toViewport(m.toPixels(p)),p)
          const screen=m.toPixels(p)
          same(m.fromClient(screen.x*w/px+13,screen.y*h/py+9,{left:13,top:9,width:w,height:h}),p)
        }
        if(aspect==='ignore'){same(m.toPixels(v(0,0)),v(0,0));same(m.toPixels(v(256,144)),v(px,py))}
      }
    }
  }
  const m=new gd.ViewportMapping(256,144,640,288)
  same(m.toViewport(v(32,128)),v(-16,64))
  assert(m.contains(v(0,0)));assert(!m.contains(v(256,144)));assert(!m.contains(v(-1,42)))
  assert.throws(()=>new gd.ViewportMapping(1,1,0,1))
  assert.throws(()=>new gd.ViewportMapping(1,1,100,100,'undefined'))
})

test('camera, layer and local transforms invert the same view as the draw calls',()=>{
  const world=new gd.Node2D(),parent=child(world,new gd.Node2D())
  parent.position=v(48,24);parent.scale=v(2,2)
  const camera=child(parent,new gd.Camera2D())
  camera.position=v(40,24);camera.offset=v(4,0);camera.zoom=v(2,2)
  const target=square(parent,48,28),hud=child(world,new gd.CanvasLayer())
  hud.layer=2;hud.offset=v(8,0)
  const marker=square(hud,8,16)
  const game=mount(world)
  assert.equal(camera.is_current(),true)
  same(camera.get_screen_center_position(),v(132,72))
  same(target.global_position,v(144,80))
  same(target.make_canvas_position_local(v(152,88)),v(0,0))
  assert.deepEqual(game.frame(0).map(c=>c.transform.slice(4)),[[152,88],[16,16]])
  camera.translate(v(12,4));camera.force_update_scroll()
  same(camera.get_screen_center_position(),v(156,80))
  same(target.make_canvas_position_local(v(72,72)),v(-8,0))
  same(target.to_local(target.to_global(v(2,-4))),v(2,-4))
  same(marker.make_canvas_position_local(v(16,16)),v(0,0))
  const b=child(world,new gd.Camera2D())
  b.position=v(64,32);b.make_current()
  assert(!camera.is_current());b.enabled=false;assert(camera.is_current())
  parent.remove_child(camera)
  assert(!camera.is_current())
  assert.deepEqual(game.frame(0)[0].transform.slice(4),[144,80])
  assert.throws(()=>{b.zoom=v(0,1)})
})

test('canvas traversal keeps stable relative z and behind order and independent layers',()=>{
  const stage=new gd.Node(),a=square(stage,0,0),b=square(a,1,0),c=square(a,2,0)
  const z=square(stage,3,0),under=child(stage,new gd.CanvasLayer())
  under.layer=-1
  square(under,4,0).z_index=1000
  a.z_index=5;b.z_as_relative=false;b.z_index=2;c.show_behind_parent=true;z.z_index=4
  const game=mount(stage)
  assert.deepEqual(game.frame(0).map(t=>t.transform[4]),[4,1,3,2,0])
  a.hide();assert(!b.is_visible_in_tree())
  assert.deepEqual(game.frame(0).map(t=>t.transform[4]),[4,3])
  under.visible=false;assert.equal(game.frame(0).length,1)
})

test('GUI uses reverse tree order, local positions, clipping, bubbling and per-touch release focus',()=>{
  const events=[]
  class Box extends gd.ColorRect{
    _gui_input(e){events.push([this.name,e.position.x,e.position.y,e.index,e.pressed])}
  }
  const group=new gd.Control();group.position=v(40,16);group.size=v(64,48);group.clip_contents=true
  const root=new gd.Node();child(root,group)
  const lo=child(group,new Box()),hi=child(group,new Box())
  lo.name='lo';hi.name='hi';lo.z_index=5
  for(const box of [lo,hi]){box.position=v(16,8);box.size=v(64,16)}
  const game=mount(root)
  const send=(...a)=>game.tree.inputEvent(touch(...a))
  send(56,24);send(104,28,true,2)
  hi.mouse_filter=2;send(80,28,true,3);hi.mouse_filter=0
  send(2,140,false);send(56,24,false,2);send(80,28,false,3)
  assert.deepEqual(events,[['hi',0,0,1,true],['lo',24,4,3,true],['hi',-54,116,1,false],['lo',24,4,3,false]])
  assert.equal(game.frame(0).length,2)
  assert.deepEqual(game.frame(0)[0].clip,[40,16,64,48])
  const edge=lo.get_global_rect()
  assert(edge.has_point(v(56,24)));assert(!edge.has_point(v(120,24)))
})

test('a moving rig uses the last flushed view until a scene boundary or explicit update',()=>{
  const rig=new gd.Node2D(),camera=child(rig,new gd.Camera2D())
  camera.position=v(128,72)
  const world=child(rig,new gd.Node())
  const marker=square(world,128,72)
  const g=mount(rig)
  rig.translate(v(16,0))
  same(marker.make_canvas_position_local(v(128,72)),v(0,0))
  same(camera.get_screen_center_position(),v(128,72))
  g.tree.physicsStep()
  same(camera.get_screen_center_position(),v(144,72))
  camera.translate(v(-4,8))
  camera.force_update_scroll()
  same(marker.make_canvas_position_local(v(128,72)),v(12,8))
  camera.offset=v(-8,4)
  same(camera.get_screen_center_position(),v(132,84))
  camera.enabled=false
  same(marker.make_canvas_position_local(v(128,72)),v(0,0))
  same(camera.get_screen_center_position(),v(132,84))
  camera.enabled=true
  assert(camera.is_current())
})

test('nested rotated, mirrored and nonuniform transforms agree with actual commands',()=>{
  const root=new gd.Node2D(),parent=child(root,new gd.Node2D())
  const camera=child(root,new gd.Camera2D()),leaf=square(parent,27,33)
  const g=mount(root),view=g.viewport
  camera.position=v(64,32);camera.ignore_rotation=false
  for(let i=1;i<=120;i++){
    root.position=v(i-52,8-i)
    root.rotation=i*.17;parent.rotation=i*-.065
    parent.scale=v((i%2?-1:1)*(1+i%6)*.25,.5+i%4)
    leaf.rotation=i*.088
    camera.rotation=i*-.049;camera.zoom=v(1+i%5,.5+i%2)
    const [a,b,c,d,x,y]=g.frame(0)[0].transform
    const local=v(i%13-4,i%17-7)
    const screen=v(x+a*local.x+c*local.y,y+b*local.x+d*local.y)
    same(leaf.make_canvas_position_local(screen),local)
    same(view.viewportToWorld(screen),leaf.to_global(local))
    same(view.worldToViewport(leaf.to_global(local)),screen)
    const dest=v(-i,80)
    leaf.global_position=dest
    same(leaf.global_position,dest)
    leaf.position=v(27,33)
  }
})

test('controls retain independent captures per index, pass through ignored ancestors and cancel on exit',()=>{
  const root=new gd.Node(),out=[]
  class Parent extends gd.Control {
    _gui_input(e){out.push(['parent',e.index,e.position.x,e.canceled])}
  }
  class Pad extends gd.ColorRect {
    _gui_input(e){out.push(['button',e.index,e.position.x,e.canceled])}
  }
  const panel=child(root,new Parent()),mid=child(panel,new gd.Control()),pad=child(mid,new Pad())
  panel.size=mid.size=v(100,60);panel.position=v(20,0)
  mid.mouse_filter=2;pad.mouse_filter=1;pad.size=v(80,40);pad.position=v(4,0)
  pad.gui_input.connect(e=>{if(e.index===1)pad.accept_event()})
  const g=mount(root),send=(...a)=>g.tree.inputEvent(touch(...a))
  send(32,16,true,1);send(36,16,true,2);send(80,16,false,1)
  send(14,16,false,2,true)
  assert.deepEqual(out,[['button',2,12,false],['parent',2,16,false],['button',2,-10,true],['parent',2,-6,true]])
  send(32,16,true,3)
  mid.remove_child(pad);mid.add_child(pad)
  send(32,16,false,3)
  assert.equal(out.length,6)
  send(-1,16,true,4);send(32,16,false,4)
  assert.equal(out.length,6)
})

test('empty nested clip, hidden canvas and singular transforms never capture a press',()=>{
  const root=new gd.Node2D(),hud=child(root,new gd.CanvasLayer())
  const panel=child(hud,new gd.Control()),aperture=child(panel,new gd.Control())
  const pad=child(aperture,new gd.ColorRect()),hits=[]
  panel.size=v(40,40);panel.clip_contents=true
  aperture.position=v(40,0);aperture.size=v(80,40);aperture.clip_contents=true
  pad.size=v(50,50)
  pad.gui_input.connect(e=>hits.push(e.index))
  const g=mount(root)
  const fire=(x,i)=>g.tree.inputEvent(touch(x,24,true,i))
  assert.equal(g.frame(0).length,0)
  fire(40,1)
  aperture.position=v(28,0)
  assert.deepEqual(g.frame(0)[0].clip,[28,0,12,40])
  hud.visible=false;fire(36,2)
  assert.equal(g.frame(0).length,0)
  hud.visible=true;root.scale=v(2,2)
  hud.scale=v(0,1);fire(36,3)
  hud.scale=v(1,1);fire(36,4)
  assert.deepEqual(hits,[4])
})

test('canvas backend unwinds clips on decode failure and applies sampler and mirroring per command',()=>{
  const calls=[]
  let depth=0,missing=true
  const ctx={save(){depth++},restore(){depth--},
    setTransform(...m){calls.push(['set',...m])},transform(...m){calls.push(['add',...m])},
    beginPath(){},rect(...m){calls.push(['rect',...m])},clip(){},fillRect(){},
    drawImage(im,x,y){calls.push([im,x,y,this.imageSmoothingEnabled])}}
  const raster=new gd.Canvas2DRenderer(ctx,key=>{if(missing)throw Error(key);return key},[0,0,0,1])
  const s=new gd.Sprite2D(),g=mount(s)
  s.texture={asset:'test',width:16,height:32};s.offset=v(4,-1);s.flip_h=s.flip_v=true
  s.texture_filter=1
  const map=new gd.ViewportMapping(256,144,640,288)
  const items=g.frame(0)
  assert.throws(()=>raster.present(map,items),/test/)
  assert.equal(depth,0)
  missing=false
  raster.present(map,items)
  assert.deepEqual(calls.at(-2),['add',-1,0,0,-1,8,-2])
  assert.deepEqual(calls.at(-1),['test',-4,-17,false])
  s.texture_filter=2
  raster.present(map,g.frame(0))
  assert.deepEqual(calls.at(-1),['test',-4,-17,true])
  assert.equal(depth,0)
  assert.throws(()=>{s.texture_filter=3})
  assert.throws(()=>{s.z_index=4097})
  assert.throws(()=>new gd.Viewport2D(0,128))
  assert.throws(()=>new gd.Viewport2D(1,1,'mipmap'))
})

test('anchored controls follow parent resizing and recompute offsets when the preset changes',()=>{
  const parent=new gd.Control(),pad=child(parent,new gd.Control())
  parent.size=v(160,96);pad.layout_mode=1
  pad.position=v(4,8);pad.size=v(24,16)
  mount(parent)
  pad.anchors_preset=8
  same(pad.position,v(68,40));same(pad.size,v(24,16))
  assert.equal(pad.grow_horizontal,2)
  parent.size=v(192,112)
  same(pad.position,v(84,48))
  pad.anchor_left=.75
  assert.equal(pad.anchor_right,.75)
  assert.equal(pad.anchors_preset,-1)
  same(pad.position,v(132,48))
  pad.anchors_preset=15
  same(pad.position,v(0,0));same(pad.size,parent.size)
  pad.custom_minimum_size=v(32,20)
  pad.anchors_preset=10
  same(pad.size,v(192,20))
  pad.layout_mode=0;pad.size=v(32,20);pad.layout_mode=1
  pad.anchors_preset=3
  same(pad.position,v(160,92));assert.equal(pad.grow_horizontal,0)
  pad.anchor_bottom=0
  assert.equal(pad.anchor_top,0)
  assert.throws(()=>{pad.anchors_preset=16})
  const before=pad.position
  pad.layout_mode=2
  assert.equal(pad.layout_mode,0)
  assert.equal(pad.anchors_preset,0)
  same(pad.position,before)
  assert.throws(()=>{pad.layout_mode=4})
  assert.throws(()=>{pad.layout_mode=-1})
})

test('all 16 LTR presets respect minimums and preserve finite layouts',()=>{
  const parent=new gd.Control(),pad=child(parent,new gd.Control())
  parent.size=v(100,60);pad.layout_mode=1;pad.custom_minimum_size=v(20,10)
  mount(parent)
  const positions=[[0,0],[80,0],[0,50],[80,50],[0,25],[40,0],[80,25],[40,50],[40,25],
                   [0,0],[0,0],[80,0],[0,50],[40,0],[0,25],[0,0]]
  for(let preset=0;preset<positions.length;preset++){
    pad.anchors_preset=preset
    assert.equal(pad.anchors_preset,preset)
    same(pad.position,v(...positions[preset]))
    same(pad.size,v([10,12,14,15].includes(preset)?100:20,[9,11,13,15].includes(preset)?60:10))
  }
})

test('HUD move and offset do not bleed across drops, reinstantiation, or other viewports',()=>{
  const root=new gd.Node(),hud=child(root,new gd.CanvasLayer())
  const button=child(hud,new gd.ColorRect())
  hud.offset=v(40,8);hud.scale=v(2,2);button.size=v(8,8)
  const other=mount(new gd.Node2D()),game=mount(root)
  const points=[]
  button.gui_input.connect(e=>points.push(e.position))
  game.tree.inputEvent(touch(44,12))
  assert.equal(points.length,1);same(points[0],v(2,2))
  root.remove_child(hud)
  other.tree.root.add_child(hud)
  game.tree.inputEvent(touch(44,12,false))
  other.tree.inputEvent(touch(44,12,false))
  assert.equal(points.length,1)
  other.tree.inputEvent(touch(48,16))
  same(points[1],v(4,4))
})
