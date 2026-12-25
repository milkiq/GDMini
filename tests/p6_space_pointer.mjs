import {test} from 'node:test'
import assert from 'node:assert/strict'
import {host} from '../hosts/browser.mjs'
import {miniHost} from '../hosts/mini.mjs'
import {keyCodes} from '../hosts/keyboard.mjs'
import {ActionState,InputMap,InputEventKey,Vector2,Transform2D,Node2D,Window,SubViewport,Game,Viewport2D,ShapePicking2D,
  InputEventMouseButton,InputEventScreenTouch,InputEventScreenDrag,InputEventMouseMotion,
  Area2D,StaticBody2D,CharacterBody2D,PhysicsSpace2D,CollisionPolygon2D,CollisionShape2D,
  CircleShape2D,RectangleShape2D,SegmentShape2D} from '@gdmini/engine2d'

Object.assign(globalThis,{GDMINI_ACTIONS:false,GDMINI_ZONES:false,GDMINI_TOUCH:true,GDMINI_IMAGES:null,
  GDMINI_MOUSE_INPUT:true,GDMINI_GAMEPAD:false,requestAnimationFrame:()=>0})
const config={width:160,height:120,background:{v:[0,0,0,1]},aspect:'keep'}
const surface=()=>({width:0,height:0,getContext:()=>({}),setPointerCapture(){},
  getBoundingClientRect:()=>({left:15,top:12,width:320,height:240})})
const xy=p=>[p.x,p.y]
test('mini-game SDK contacts use logical deltas, cancel recovery and one primary mouse',()=>{
  const events={},canvas=surface()
  const sdk={createCanvas:()=>canvas,getWindowInfo:()=>({windowWidth:320,windowHeight:240,pixelRatio:2.5})}
  for(const name of ['TouchStart','TouchMove','TouchEnd','TouchCancel','Hide','Show','WindowResize'])
    sdk['on'+name]=cb=>{events[name]=cb}
  const target=miniHost(config,sdk)
  const root=new Node2D(),log=[]
  root._input=e=>log.push(e)
  const {tree}=new Game(root,60,{emulateMouseFromTouch:true,input:new ActionState()})
  target.start(()=>{},tree.input,e=>tree.inputEvent(e))
  const touch=(id,x,y)=>({identifier:id,clientX:x,clientY:y})
  events.TouchStart({changedTouches:[touch(7,80,40),touch(7,80,40),touch(9,100,50)]})
  assert.deepEqual(log.map(e=>e.constructor),[InputEventMouseButton,InputEventScreenTouch,InputEventScreenTouch])
  assert.deepEqual(xy(log[0].position),[40,20])
  assert.equal(tree.input.is_mouse_button_pressed(1),true)
  events.TouchMove({changedTouches:[touch(7,100,64),touch(9,100,62)]})
  assert.deepEqual(log.slice(3).map(e=>e.constructor),[InputEventMouseMotion,InputEventScreenDrag,InputEventScreenDrag])
  assert.deepEqual(xy(log[3].relative),[10,12])
  assert.deepEqual(xy(log[5].relative),[0,6])
  events.TouchCancel({})
  assert.equal(log.length,9)
  assert.ok(log.slice(6).every(e=>e.canceled&&!e.is_pressed()))
  assert.deepEqual(xy(log[6].position),[50,32])
  assert.equal(tree.input.is_mouse_button_pressed(1),false)
  events.TouchStart({changedTouches:[touch(9,100,50)]})
  events.Hide()
  assert.equal(log[9].button_index,1)
  assert.equal(log[11].canceled,true)
  assert.equal(tree.input.is_mouse_button_pressed(1),false)
})
test('browser dispatch separates real mouse pointers, touch drags and cancellation',()=>{
  const events={},canvas=surface(),log=[]
  const register=(name,fn)=>{events[name]=fn}
  canvas.addEventListener=register
  globalThis.document={querySelector:()=>canvas,addEventListener:register}
  globalThis.window={devicePixelRatio:1.5,addEventListener:register}
  host(config).start(()=>{},new ActionState(),e=>log.push(e))
  function send(type,pointerType,x,y,id=1){
    events[type]({type,pointerId:id,pointerType,clientX:x+15,clientY:y+12,button:0,buttons:type==='pointerdown'?1:0})
  }
  send('pointermove','mouse',120,80)
  send('pointerdown','mouse',120,80)
  send('pointermove','mouse',136,88)
  send('pointerup','mouse',136,88)
  send('lostpointercapture','mouse',136,88)
  send('pointerdown','touch',40,20,2)
  send('pointermove','touch',60,46,2)
  events.blur()
  assert.deepEqual(log.map(e=>e.constructor),[InputEventMouseMotion,InputEventMouseButton,InputEventMouseMotion,
    InputEventMouseButton,InputEventScreenTouch,InputEventScreenDrag,InputEventScreenTouch])
  assert.deepEqual(xy(log[0].position),[60,40])
  assert.deepEqual(xy(log[2].relative),[8,4])
  assert.deepEqual(xy(log[5].relative),[10,13])
  assert.equal(log[6].canceled,true)
  assert.deepEqual(keyCodes('NumpadEnter','Enter'),[4194310,4194310])
})
test('browser keyboard events preserve layout, modifiers and event-local echo',()=>{
  const events={},canvas=surface(),log=[]
  const register=(name,fn)=>{events[name]=fn}
  canvas.addEventListener=register
  globalThis.document={querySelector:()=>canvas,addEventListener:register}
  globalThis.window={devicePixelRatio:1,addEventListener:register}
  globalThis.GDMINI_ACTIONS=globalThis.GDMINI_EVENT_ACTIONS=true
  try{
    const root=new Node2D()
    const input=new ActionState(new InputMap({
      local:{events:[{kind:'key',logical:81,modifiers:{ctrl:true}}]},
      hardware:{events:[{kind:'key',physical:65}]},
      pointer:{events:[{kind:'mouse',button:1,modifiers:{ctrl:true}}]}
    }))
    root._input=e=>log.push(e)
    const {tree}=new Game(root,60,{input})
    host(config).start(()=>{},input,e=>tree.inputEvent(e))
    const key={type:'keydown',key:'q',code:'KeyA',ctrlKey:true}
    events.keydown(key)
    assert.ok(log[0] instanceof InputEventKey&&input.is_action_pressed('local'))
    assert.equal(log[0].get_physical_keycode(),65)
    assert.equal(log[0].get_keycode(),81)
    assert.ok(log[0].is_action_pressed('hardware'))
    assert.ok(!log[0].is_action_pressed('hardware',false,true))
    events.keydown({...key,repeat:true})
    assert.ok(log[1].is_echo()&&!log[1].is_action_pressed('local')&&log[1].is_action_pressed('local',true,true))
    events.keyup({...key,type:'keyup',ctrlKey:false})
    assert.ok(log[2].is_action_released('local')&&!log[2].is_action_released('local',true))
    assert.ok(!input.is_action_pressed('hardware'))
    events.pointerdown({type:'pointerdown',pointerId:1,pointerType:'mouse',clientX:42,clientY:37,button:0,buttons:1,ctrlKey:true})
    assert.ok(log[3].is_action_pressed('pointer',false,true))
    assert.ok(log[3].withPosition(new Vector2()).is_action_pressed('pointer'))
  }finally{
    globalThis.GDMINI_ACTIONS=false
    delete globalThis.GDMINI_EVENT_ACTIONS
  }
})
test('independent viewports, sorted hits, first-only and consumed events',()=>{
  const view=new Viewport2D(160,120)
  const root=new Window(view),sub=new SubViewport()
  root.add_child(sub)
  sub.physics_object_picking=true
  const order=[]
  function hit(parent,label,z){
    const target=new Area2D(),shape=new CollisionShape2D()
    shape.shape=new RectangleShape2D(new Vector2(16,16))
    target.position=new Vector2(20,30)
    target.z_index=z
    target.add_child(shape)
    parent.add_child(target)
    target.input_event.connect(viewport=>{assert.equal(viewport,parent);order.push(label)})
    return target
  }
  hit(root,'low',0)
  const top=hit(root,'high',2)
  hit(sub,'sub',8)
  const game=new Game(root,60,{viewport:view,picking:new ShapePicking2D()})
  const send=()=>game.tree.inputEvent(new InputEventMouseButton(new Vector2(20,30),1,true))
  view.physics_object_picking_sort=true
  view.physics_object_picking_first_only=true
  send();game.tree.physicsStep()
  assert.deepEqual(order,['high'])
  order.length=0
  view.physics_object_picking_first_only=false
  send();game.tree.physicsStep()
  assert.deepEqual(order,['high','low'])
  order.length=0
  top.input_event.connect(v=>v.set_input_as_handled())
  send();game.tree.physicsStep()
  assert.deepEqual(order,['high'])
  assert.equal(new StaticBody2D().input_pickable,false)
})
test('the same physics tick sees new bodies, removals and live collision resource changes',()=>{
  const v=(x,y=0)=>new Vector2(x,y)
  const add=(parent,node,x=0)=>{node.position=v(x);parent.add_child(node);return node}
  const root=new Node2D(),actor=add(root,new CharacterBody2D())
  add(actor,new CollisionShape2D()).shape=new CircleShape2D(2)
  const barrier=add(root,new StaticBody2D(),50),child=add(barrier,new CollisionShape2D())
  const circle=child.shape=new CircleShape2D(5)
  const game=new Game(root,60,{motion:new PhysicsSpace2D()})
  game.tree.physics_frame.connect(()=>{
    const hit=()=>actor.move_and_collide(v(34),true)
    assert.equal(hit(),null)
    const segment=child.shape=new SegmentShape2D(v(0,-10),v(0,10))
    assert.equal(hit(),null)
    segment.a=v(-24,-10);segment.b=v(-24,10)
    assert.equal(hit().get_collider_shape(),child)
    child.shape=circle
    assert.equal(hit(),null)
    circle.radius=24
    assert.equal(hit().get_collider(),barrier)
    child.disabled=true
    assert.equal(hit(),null)
    child.disabled=false
    barrier.collision_layer=2
    assert.equal(hit(),null)
    barrier.collision_layer=1
    assert.equal(hit().get_collider(),barrier)
    barrier.position=v(80)
    assert.equal(hit(),null)
    const obstacle=add(root,new StaticBody2D(),16)
    const polygon=add(obstacle,new CollisionPolygon2D())
    polygon.polygon=[v(-4,-4),v(4,-4),v(4,4),v(-4,4)]
    assert.equal(hit().get_collider(),obstacle)
    polygon.polygon=[v(40,-4),v(50,-4),v(50,4),v(40,4)]
    assert.equal(hit(),null)
    polygon.position=v(-40)
    assert.equal(hit().get_collider(),obstacle)
    root.remove_child(obstacle)
    assert.equal(hit(),null)
    root.add_child(obstacle)
    assert.equal(hit().get_collider(),obstacle)
    obstacle.remove_child(polygon)
    assert.equal(hit(),null)
    assert.deepEqual(xy(actor.position),[0,0])
  })
  game.tree.physicsStep()
})
test('Transform2D values round trip a sheared, reflected hierarchy and copied origins',()=>{
  const a=new Transform2D(.5,new Vector2(2,-1.5),.35,new Vector2(12,30))
  const b=new Transform2D(-.7,new Vector2(4,-8))
  const root=new Node2D(),child=new Node2D()
  root.transform=a
  root.add_child(child)
  child.global_transform=b
  const near=(x,y)=>x.forEach((n,i)=>assert.ok(Math.abs(n-y[i])<1e-5,[n,y[i]]))
  near(child.global_transform.affine,b.affine)
  near(a.times(a.affine_inverse()).affine,Transform2D.IDENTITY.affine)
  near(xy(a.times(new Vector2(1,2))),[a.origin.x+a.x.x+2*a.y.x,a.origin.y+a.x.y+2*a.y.y])
  const other=a.withOrigin(new Vector2(0,0))
  assert.notEqual(a.origin,other.origin)
  assert.deepEqual(xy(a.origin),[12,30])
  child.top_level=true
  child.global_rotation=.3
  assert.ok(Math.abs(child.global_rotation-.3)<1e-6)
})
