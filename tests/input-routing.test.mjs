import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import defines from '../build/defines.cjs'
import {
  ActionState,Button,Control,Game,InputEventMouseButton,InputEventMouseMotion,
  InputEventScreenDrag,InputEventScreenTouch,InputMap,Node,SubViewport,
  SubViewportContainer,Vector2,Vector2i,Viewport2D,Window
} from '@gdmini/engine2d'

const v=(x,y)=>new Vector2(x,y)
const touch=(id,x,down,cancel=false)=>new InputEventScreenTouch(v(x,20),id,down,cancel)
const drag=(id,x,dx)=>new InputEventScreenDrag(v(x,20),id,v(dx,0))
const click=(down,x=80,y=80)=>new InputEventMouseButton(v(x,y),1,down)

function buttons(){
  const root=new Node(),left=new Button(),right=new Button(),events=[],actions=[]
  right.position=v(60,0)
  for(const [name,button] of [['A',left],['B',right]]){
    button.size=v(50,40)
    root.add_child(button)
    button.gui_input.connect(e=>events.push([name,e]))
    for(const signal of ['button_down','pressed','button_up'])
      button[signal].connect(()=>actions.push(name+' '+signal))
  }
  const {tree}=new Game(root,60,{emulateMouseFromTouch:true,input:new ActionState()})
  return {left,right,events,actions,send:e=>tree.inputEvent(e),input:tree.input}
}

test('mouse emulation keeps the six Godot GUI events and activates each button once',()=>{
  const {left,right,events,actions,send}=buttons()
  // A press-mode toggle can finish on the down event, so duplicate native
  // activation would toggle it straight back even before the finger lifts.
  left.toggle_mode=true
  left.action_mode=0
  const script=[]
  right._gui_input=e=>script.push(e)
  send(touch(1,20,true))
  send(touch(2,80,true))
  send(touch(2,80,false))
  send(touch(1,20,false))
  assert.deepEqual(events.map(([name,e])=>[name,e.constructor,e.index,e.pressed]),[
    ['A',InputEventMouseButton,-1,true],['A',InputEventScreenTouch,1,true],
    ['B',InputEventScreenTouch,2,true],['B',InputEventScreenTouch,2,false],
    ['A',InputEventMouseButton,-1,false],['A',InputEventScreenTouch,1,false]
  ])
  assert.deepEqual(script,events.slice(2,4).map(([,e])=>e))
  assert.deepEqual(actions,['A button_down','A pressed','B button_down','B pressed','B button_up','A button_up'])
  assert.equal(left.button_pressed,true)
})

test('accepting the original touch prevents activation even after the emulated mouse event',()=>{
  const {left,events,actions,send}=buttons()
  left.gui_input.connect(e=>{if(e instanceof InputEventScreenTouch)left.accept_event()})
  send(touch(1,20,true))
  send(touch(1,20,false))
  assert.equal(events.length,4)
  assert.deepEqual(actions,[])
})

test('mouse-to-touch emulation also activates on the original event only',()=>{
  const button=new Button(),log=[]
  button.size=v(100,100)
  button.toggle_mode=true
  button.action_mode=0
  button.gui_input.connect(e=>log.push(e.constructor))
  button.pressed.connect(()=>log.push('pressed'))
  const {tree}=new Game(button,60,{emulateTouchFromMouse:true,emulateMouseFromTouch:true})
  tree.inputEvent(click(true))
  tree.inputEvent(click(false))
  assert.deepEqual(log,[InputEventScreenTouch,InputEventMouseButton,'pressed',InputEventScreenTouch,InputEventMouseButton])
})

test('crossing drags, primary cancellation and index reuse preserve independent captures',()=>{
  const {left,right,events,actions,send,input}=buttons()
  send(touch(7,20,true))
  send(touch(9,80,true))
  send(drag(7,70,50))
  send(drag(9,15,-65))
  send(touch(7,70,false,true))
  assert.equal(input.is_mouse_button_pressed(1),false)
  assert.equal(left.is_pressed(),false)
  assert.equal(right.is_pressed(),true)
  send(drag(9,80,65))
  send(touch(9,80,false))
  assert.deepEqual(events.slice(3).map(([name,e])=>[name,e.index,e.position.x,e.canceled]),[
    ['A',-1,70,false],['A',7,70,false],['B',9,-45,false],
    ['A',-1,70,true],['A',7,70,true],['B',9,20,false],['B',9,20,false]
  ])
  assert.deepEqual(actions,['A button_down','B button_down','A button_up','B pressed','B button_up'])
  events.length=actions.length=0
  send(drag(7,10,-60))
  send(drag(9,10,-70))
  assert.equal(events.length,0)
  send(touch(9,80,true))
  send(touch(7,20,true))
  send(touch(7,20,false,true))
  assert.equal(input.is_mouse_button_pressed(1),true)
  send(touch(9,80,false))
  assert.deepEqual(actions,['B button_down','A button_down','A button_up','B pressed','B button_up'])
})

function nested(options={}){
  const viewport=new Viewport2D(400,300),root=new Window(viewport)
  const parent=new Control(),container=new SubViewportContainer(),sub=new SubViewport(),button=new Button()
  parent.size=v(400,300)
  parent.mouse_filter=1
  container.size=v(128,128)
  container.stretch=true
  container.stretch_shrink=2
  button.size=v(60,60)
  root.add_child(parent)
  parent.add_child(container)
  container.add_child(sub)
  sub.add_child(button)
  const outer=[],inner=[],gui=[],unhandled=[]
  root._input=e=>outer.push(e)
  sub._input=e=>inner.push(e)
  root._unhandled_input=()=>unhandled.push('outer')
  sub._unhandled_input=()=>unhandled.push('inner')
  parent.gui_input.connect(()=>unhandled.push('parent'))
  button.gui_input.connect(e=>gui.push(e))
  const game=new Game(root,60,{viewport,...options})
  game.frame(0)
  return {root,container,sub,button,outer,inner,gui,unhandled,send:e=>game.tree.inputEvent(e)}
}

test('a 128 × 128 container forwards (80,80) to (40,40) and propagates child handling',()=>{
  const {root,sub,button,inner,outer,gui,unhandled,send}=nested()
  assert.deepEqual(sub.size,new Vector2i(64,64))
  let clicks=0
  button.pressed.connect(()=>clicks++)
  for(const down of [true,false]){
    send(click(down))
    assert.equal(root.is_input_handled(),true)
    assert.equal(sub.is_input_handled(),true)
    assert.deepEqual(root.get_mouse_position(),v(80,80))
    assert.deepEqual(sub.get_mouse_position(),v(40,40))
  }
  assert.equal(clicks,1)
  assert.deepEqual(outer.map(e=>e.position),[v(80,80),v(80,80)])
  assert.deepEqual(inner.map(e=>e.position),[v(40,40),v(40,40)])
  assert.deepEqual(gui.map(e=>[e.position,e.pressed]),[[v(40,40),true],[v(40,40),false]])
  assert.deepEqual(unhandled,[])
  // An empty part of the same viewport must not inherit the last handled bit.
  send(click(true,124,124))
  assert.deepEqual(unhandled,['inner','parent','outer'])
  assert.equal(root.is_input_handled(),false)
  send(click(false,124,124))
  unhandled.length=0
  sub._input=()=>sub.set_input_as_handled()
  send(click(true))
  send(click(false))
  assert.equal(gui.length,2)
  assert.deepEqual(unhandled,[])
  assert.equal(root.is_input_handled(),true)
})

test('nested capture transforms motion and global positions and updates physical actions once',()=>{
  const input=new ActionState(new InputMap({tap:{events:[{kind:'mouse',button:1,modifiers:{ctrl:true}}]}}))
  let updates=0
  const bind=input.button.bind(input)
  input.button=(...args)=>{updates++;bind(...args)}
  const {container,button,inner,gui,unhandled,send}=nested({input})
  container.position=v(10,10)
  container.scale=v(2,1)
  button.position=v(2,3)
  let clicks=0
  button.pressed.connect(()=>clicks++)
  send(new InputEventMouseButton(v(170,90),1,true,false,false,v(170,90),1,{ctrl:true}))
  assert.equal(button.is_pressed(),true)
  assert.ok(gui[0].is_action_pressed('tap'))
  send(new InputEventMouseMotion(v(310,170),v(140,80),1))
  send(click(false,310,170))
  assert.equal(updates,2)
  assert.equal(button.is_pressed(),false)
  assert.equal(clicks,0)
  assert.deepEqual(inner.map(e=>e.position),[v(40,40),v(75,80),v(75,80)])
  assert.deepEqual(gui.map(e=>e.position),[v(38,37),v(73,77),v(73,77)])
  assert.deepEqual(gui.map(e=>e.global_position),[v(40,40),v(75,80),v(75,80)])
  assert.deepEqual(gui[1].relative,v(35,40))
  assert.deepEqual(unhandled,[])
  send(click(false,310,170))
  assert.equal(gui.length,3)
})

test('forwarding a captured touch does not emulate a second mouse and respects local handling',()=>{
  const {sub,button,outer,inner,gui,unhandled,send}=nested({emulateMouseFromTouch:true})
  send(touch(5,80,true))
  send(drag(5,150,70))
  send(touch(5,150,false,true))
  assert.deepEqual(inner.map(e=>e.constructor),[
    InputEventMouseButton,InputEventScreenTouch,InputEventMouseMotion,InputEventScreenDrag,
    InputEventMouseButton,InputEventScreenTouch
  ])
  assert.equal(outer.length,6)
  assert.equal(gui.length,6)
  assert.deepEqual(gui[3].relative,v(35,0))
  assert.deepEqual(gui[5].position,v(75,10))
  assert.equal(gui[5].canceled,true)
  assert.equal(button.is_pressed(),false)
  assert.deepEqual(unhandled,[])
  sub.handle_input_locally=true
  send(click(true))
  assert.deepEqual(unhandled,['parent','outer'])
})

test('an unstretched container forwards unscaled input to each direct viewport',()=>{
  const container=new SubViewportContainer(),received=[]
  container.stretch_shrink=3
  for(const id of [1,2]){
    const view=new SubViewport(),button=new Button()
    view.size=new Vector2i(96,96)
    button.size=v(96,96)
    view.add_child(button)
    container.add_child(view)
    button.gui_input.connect(e=>received.push([id,e.position,e.pressed]))
  }
  const game=new Game(container)
  game.tree.inputEvent(click(true))
  game.tree.inputEvent(click(false))
  assert.deepEqual(received,[
    [1,v(80,80),true],[2,v(80,80),true],[1,v(80,80),false],[2,v(80,80),false]
  ])
})

test('touch-only exports propagate subviewport acceptance without the mouse module',async()=>{
  const features=['touch','viewports','subviewports'].map(id=>({id}))
  const bundle=await build({
    stdin:{contents:"export {Game,Control,SubViewport,SubViewportContainer,Vector2,InputEventScreenTouch} from '@gdmini/engine2d'"},
    alias:{'@gdmini/engine2d':fileURLToPath(new URL('../dist/index.js',import.meta.url))},
    define:defines('.',{features,actions:{}},'browser','webgl2'),
    bundle:true,minify:true,format:'esm',platform:'neutral',write:false
  })
  const api=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
  const parent=new api.Control(),container=new api.SubViewportContainer(),sub=new api.SubViewport()
  const child=new api.Control(),events=[]
  parent.size=container.size=new api.Vector2(128,128)
  container.stretch=true
  container.stretch_shrink=2
  child.size=new api.Vector2(60,60)
  child.mouse_filter=1
  child.gui_input.connect(e=>{events.push(e.position.x);child.accept_event()})
  parent.gui_input.connect(()=>events.push('unexpected parent event'))
  parent.add_child(container)
  container.add_child(sub)
  sub.add_child(child)
  const game=new api.Game(parent)
  for(const down of [true,false]){
    game.tree.inputEvent(new api.InputEventScreenTouch(new api.Vector2(80,80),1,down))
    assert.equal(game.viewport.is_input_handled(),true)
  }
  assert.deepEqual(events,[40,40])
})
