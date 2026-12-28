import test from 'node:test'
import assert from 'node:assert/strict'
import {ActionState,Control,Game,InputEventGesture,InputEventMagnifyGesture,InputEventMouseButton,
  InputEventPanGesture,InputEventScreenDrag,InputEventScreenTouch,InputEventWithModifiers,InputMap,
  Transform2D,Vector2,Viewport2D,ViewportMapping,Window} from '../dist/index.js'
import {spatialInput} from '../hosts/spatial-input.mjs'
import {host} from '../hosts/browser.mjs'
import defines from '../build/defines.cjs'

const v=(x=0,y=0)=>new Vector2(x,y)

test('gesture transforms preserve the payload, window, physical modifiers and metadata',()=>{
  const pan=new InputEventPanGesture(),zoom=new InputEventMagnifyGesture()
  assert.equal(zoom.factor,1)
  assert.deepEqual(pan.delta,v())
  pan.set_delta(v(2.5,-3))
  zoom.set_factor(1.125)
  for(const e of [pan,zoom]){
    e.set_position(v(2,3))
    e.device=7;e.window_id=9
    e.shift_pressed=true
    e.command_or_control_autoremap=true
    e.set_meta('id',42)
    const local=e.xformed_by(new Transform2D(v(2,1),v(-1,3),v(8,-10)),v(1,2))
    assert.ok(local instanceof e.constructor&&local instanceof InputEventGesture&&local instanceof InputEventWithModifiers)
    assert.notEqual(local,e)
    assert.deepEqual(local.get_position(),v(9,8))
    assert.deepEqual(e.position,v(2,3))
    assert.deepEqual([local.device,local.get_window_id(),local.get_meta('id')],[7,9,42])
    assert.ok(local.shift_pressed&&local.ctrl_pressed&&!local.command_or_control_autoremap)
    local.shift_pressed=false
    assert.equal(e.shift_pressed,true)
    assert.deepEqual([local.is_pressed(),local.is_released(),local.is_echo(),local.is_match(e),local.accumulate(e)],
      [false,true,false,false,false])
    if(e===pan)assert.deepEqual(local.delta,v(2.5,-3))
    else assert.equal(local.get_factor(),1.125)
  }
  assert.equal(pan.as_text(),'Pan Gesture at ((2.0, 3.0)) with delta ((2.5, -3.0))')
  assert.equal(zoom.as_text(),'Magnify Gesture at ((2.0, 3.0)) with factor 1.125')
  zoom.factor=1.1
  assert.equal(zoom.as_text(),'Magnify Gesture at ((2.0, 3.0)) with factor 1.10000002384186')
})

function setup(){
  const input=new ActionState(new InputMap({}))
  const mapping=new ViewportMapping(160,100,320,200)
  const viewport=new Viewport2D(160,100,'linear',false,mapping),root=new Window(viewport)
  return {input,viewport,root,start:()=>new Game(root,60,{viewport,input,emulateMouseFromTouch:true,emulateTouchFromMouse:true})}
}

test('Input parses each gesture twice in Godot 4.8, push_input enters once with optional localization',()=>{
  const {input,viewport,root,start}=setup(),events=[],raw=[]
  root._input=e=>events.push(e)
  root.window_input.connect(e=>raw.push(e))
  start()
  const pan=new InputEventPanGesture(v(66,50),v(4,-6))
  input.use_accumulated_input=true
  input.parse_input_event(pan)
  assert.equal(events.length,0)
  input.flush_buffered_events()
  assert.deepEqual(raw,[pan,pan])
  assert.equal(events.length,2)
  assert.notEqual(events[0],events[1])
  assert.deepEqual(events[0].position,v(33,25))
  assert.deepEqual(events[0].delta,v(4,-6))
  assert.deepEqual(viewport.mousePosition,v())
  root.push_input(pan,true)
  root.push_input(pan)
  assert.equal(events.length,4)
  assert.equal(events[2],pan)
  assert.notEqual(events[3],pan)
  assert.deepEqual(events[3].position,v(33,25))
  assert.equal(raw.length,2)
  input.use_accumulated_input=false
  input.parse_input_event(new InputEventMagnifyGesture(v(32,16),2))
  assert.deepEqual(events.slice(4).map(e=>e.factor),[2,2])
})

test('GUI gestures bubble through STOP without taking capture and respect accept_event',()=>{
  const {root,start}=setup(),parent=new Control(),child=new Control(),log=[]
  parent.position=v(10,5);parent.size=v(100,60)
  child.position=v(5,5);child.size=v(30,20);child.scale=v(2,2)
  parent.add_child(child);root.add_child(parent)
  child.gui_input.connect(e=>log.push(['signal',e.position]))
  child._gui_input=e=>{log.push(['child',e.position]);if(e instanceof InputEventMagnifyGesture)child.accept_event()}
  parent._gui_input=e=>log.push(['parent',e.position])
  root._unhandled_input=e=>log.push(['unhandled',e.position])
  start()
  root.push_input(new InputEventPanGesture(v(25,18),v(1,1)),true)
  assert.deepEqual(log,[['signal',v(5,4)],['child',v(5,4)],['parent',v(15,13)],['unhandled',v(25,18)]])
  log.length=0
  root.push_input(new InputEventMagnifyGesture(v(25,18),1.2),true)
  assert.deepEqual(log,[['signal',v(5,4)],['child',v(5,4)]])
  assert.ok(root.is_input_handled())
  log.length=0
  root.push_input(new InputEventPanGesture(v(145,85)),true)
  assert.deepEqual(log,[['unhandled',v(145,85)]])
})

function surface(){
  const map=new Map()
  return {
    addEventListener(type,fn){const group=map.get(type)??new Set();group.add(fn);map.set(type,group)},
    removeEventListener(type,fn){map.get(type)?.delete(fn)},
    send(type,options){
      let canceled=false
      for(const fn of map.get(type)??[])fn({type,target:this,preventDefault:()=>{canceled=true},...options})
      return canceled
    }
  }
}

for(const profile of ['2D','3D'])test(profile+' browser keeps wheel, browser zoom and separate touch streams distinct',t=>{
  const canvas=Object.assign(surface(),{getContext:()=>({}),getBoundingClientRect:()=>({left:0,top:0,width:160,height:100})})
  const document=Object.assign(surface(),{querySelector:()=>canvas,hasFocus:()=>true})
  const window=Object.assign(surface(),{document,navigator:{language:'en',platform:'Win32',maxTouchPoints:2},devicePixelRatio:1})
  const config={width:160,height:100,aspect:'keep',background:{v:[0,0,0,1]}}
  let dispose
  t.after(()=>dispose?.())
  for(const [name,value] of Object.entries({document,window,requestAnimationFrame:()=>{},
    GDMINI_ACTIONS:false,GDMINI_IMAGES:null,GDMINI_TOUCH:true,GDMINI_MOUSE_INPUT:true,GDMINI_GAMEPAD:false,
    GDMINI_WINDOW_EVENTS:false,GDMINI_ZONES:false,GDMINI_TEXT_INPUT:false,GDMINI_USER_STORAGE:false,GDMINI_NETWORK:false})){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true,writable:true})
    t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name]})
  }
  const events=[],send=e=>events.push(e)
  if(profile==='3D'){
    dispose=spatialInput(canvas,null,(target,k,fn)=>target.addEventListener(k,fn),v,send)
  }else{
    const target=host(config)
    target.start(()=>{},new ActionState(new InputMap({})),send)
    dispose=()=>target.dispose()
  }
  const p={clientX:10,clientY:12,deltaY:-2,deltaMode:1}
  assert.equal(canvas.send('wheel',p),true)
  assert.ok(events.every(e=>e instanceof InputEventMouseButton))
  assert.deepEqual(events.map(e=>[e.button_index,e.pressed]),[[4,true],[4,false]])
  assert.ok(Math.abs(events[0].factor-.6)<1e-6)
  assert.equal(canvas.send('wheel',{...p,ctrlKey:true}),false)
  assert.equal(canvas.send('wheel',{...p,metaKey:true}),false)
  assert.equal(events.length,2)
  events.length=0
  for(const type of ['pointerdown','pointermove','pointerup'])for(const id of [1,2])
    canvas.send(type,{pointerId:id,pointerType:'touch',clientX:id*(type==='pointerdown'?10:15),clientY:20})
  assert.equal(events.length,6)
  assert.ok(events.every(e=>e instanceof InputEventScreenTouch||e instanceof InputEventScreenDrag))
  assert.deepEqual(events.map(e=>e.index),[1,2,1,2,1,2])
})

test('gesture code is selected independently from existing mouse and touch profiles',()=>{
  const options=ids=>defines('.',{features:ids.map(id=>({id})),actions:{}},'browser','webgl2')
  assert.equal(options(['mouse_input','touch']).GDMINI_GESTURE_INPUT,'false')
  assert.equal(options(['gesture_input']).GDMINI_GESTURE_INPUT,'true')
})
