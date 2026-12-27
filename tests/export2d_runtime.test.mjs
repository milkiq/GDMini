import test from 'node:test'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const api=await import(pathToFileURL(resolve(process.env.GDMINI_DIST??'dist','index.js')))
const {Engine,Time,Node,Node2D,CanvasGroup,Shader,ShaderMaterial,Game,ViewportMapping,Viewport2D,
  DisplayServer,Vector2,Vector2i,Rect2,Color,is_instance_valid}=api
const close=(x,y)=>assert.ok(Math.abs(x-y)<1e-6,x+' != '+y)

test('slow motion samples scale once while unscaled timers, frames and real FPS continue',()=>{
  const timing=new Engine(),n=new Node(),seen=[]
  n._physics_process=dt=>{seen.push(['physics',dt,n.get_physics_process_delta_time()]);timing.time_scale=.05}
  n._process=dt=>seen.push(['idle',dt,n.get_process_delta_time()])
  const game=new Game(n,60,{timing})
  const {tree}=game
  let real=0,scaled=0
  tree.create_timer(.025,true,false,true).timeout.connect(()=>real++)
  tree.create_timer(.025,true,false,false).timeout.connect(()=>scaled++)
  game.frame(0)
  assert.equal(timing.get_process_frames(),0)
  game.frame(1/60)
  game.frame(1/60)
  assert.deepEqual(seen.map(x=>x[0]),['physics','idle','physics','idle'])
  for(const [i,[,dt,reported]] of seen.entries()){
    close(dt,(i<2?1:.05)/60)
    close(reported,dt)
  }
  assert.equal(real,1)
  assert.equal(scaled,0)
  assert.equal(timing.get_process_frames(),2)
  timing.set_time_scale(1)
  game.frame(1/60)
  assert.equal(scaled,1)
  close(timing.get_frames_per_second(),60)
  assert.throws(()=>{timing.time_scale=NaN},/time scale/)
  assert.throws(()=>{timing.time_scale=-1},/time scale/)
})

test('monotonic play time is independent of the calendar used for seasonal music',()=>{
  let elapsed=0
  const time=new Time(()=>elapsed,()=>Date.UTC(2024,1,29,23,59,59))
  elapsed=45
  assert.equal(time.get_ticks_msec(),45)
  elapsed=30
  assert.equal(time.get_ticks_msec(),45)
  assert.deepEqual(Object.fromEntries(time.get_date_dict_from_system(true)),{year:2024,month:2,day:29,weekday:4})
})

test('display reports physical safe bounds, DPI and the current host after resize',()=>{
  const a=new ViewportMapping(390,844,1170,2532,'expand')
  const vp=new Viewport2D(390,844,'linear',false,a)
  const server=new DisplayServer(vp),calls=[]
  a.dpi=459.8
  a.safeArea={left:0,top:132.1,width:1170,height:2299.9}
  a.vibrate=ms=>calls.push(ms)
  const game=new Game(new Node(),60,{viewport:vp})
  const safe=server.get_display_safe_area()
  assert.deepEqual(safe.position,new Vector2i(0,133))
  assert.deepEqual(safe.size,new Vector2i(1170,2299))
  assert.equal(server.screen_get_dpi(),460)
  game.tree.input.vibrate_handheld(35)
  const b=new ViewportMapping(390,844,780,1688,'expand')
  b.safeArea={left:-20,top:0,width:999,height:2000}
  vp.setDisplay(b)
  game.tree.input.vibrate_handheld(10)
  assert.deepEqual(calls,[35])
  assert.equal(server.screen_get_dpi(),96)
  assert.deepEqual(server.get_display_safe_area().size,new Vector2i(780,1688))
})

test('detached stand-ins release their descendants immediately and the active scene is protected',()=>{
  const n=new Node(),child=new Node()
  n.add_child(child)
  n.free()
  assert.equal(is_instance_valid(n),false)
  assert.equal(is_instance_valid(child),false)
  const root=new Node()
  new Game(root)
  assert.throws(()=>root.free(),/detached/)
  assert.equal(is_instance_valid(root),true)
})

test('mutable ShaderMaterial has independent defaults, including after a shader switch',()=>{
  const m=new ShaderMaterial()
  const program={uniforms:[{name:'gap',type:'float'}],common:'',vertex:'',fragment:'',additive:false}
  const a=new Shader('a',program,[['gap',9]]),b=new Shader('b',program,[['gap',7]])
  assert.equal(m.get_shader(),null)
  m.shader=a
  m.set_shader_parameter('gap',13)
  m.shader=a
  assert.equal(m.get_shader_parameter('gap'),13)
  const copy=m.duplicate()
  m.shader=b
  assert.equal(m.get_shader_parameter('gap'),7)
  assert.equal(copy.get_shader_parameter('gap'),13)
  assert.equal(a.defaults.get('gap'),9)
  assert.throws(()=>m.set_shader_parameter('gap','bad'))
})

test('two card groups isolate their contents and reuse distinct physical surfaces',()=>{
  const display=new ViewportMapping(390,844,780,1688,'expand')
  const root=new Node2D(),vp=new Viewport2D(390,844,'linear',false,display)
  const groups=[new CanvasGroup(),new CanvasGroup()]
  for(const group of groups){
    group.use_mipmaps=true
    group.material=new ShaderMaterial('',new Shader())
    const card=new Node2D()
    card._draw=()=>card.draw_rect(new Rect2(new Vector2(),new Vector2(10,12)),new Color(1,1,1))
    group.add_child(card)
    root.add_child(group)
  }
  const game=new Game(root,60,{viewport:vp}),frame=game.frame(1/60)
  assert.equal(frame.passes.length,2)
  assert.equal(frame.length,2)
  assert.notEqual(frame[0].texture.asset,frame[1].texture.asset)
  for(const [index,pass] of frame.passes.entries()){
    assert.equal(pass.asset,frame[index].texture.asset)
    assert.equal(pass.transparent,true)
    assert.equal(pass.mipmaps,true)
    assert.equal(pass.items.length,1)
    assert.equal(pass.items[0].effect,undefined)
    assert.equal(frame[index].effect.groupScreen,true)
    assert.deepEqual([pass.width,pass.height],[780,1688])
    assert.deepEqual(pass.logicalSize,new Vector2(390,844))
  }
  groups[0].visible=false
  const next=game.frame(1/60)
  assert.deepEqual(next.passes.map(p=>p.asset),[frame[1].texture.asset])
})
