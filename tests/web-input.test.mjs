import test from 'node:test'
import assert from 'node:assert/strict'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'
import defines from '../build/defines.cjs'
import {ActionState,InputMap,InputEventKey,InputEventAction,InputEventMouseMotion,InputEventMouseButton,
  InputEventScreenTouch,InputEventScreenDrag,InputEventJoypadMotion,Game,Viewport2D,ViewportMapping,Window,Node2D,
  TouchScreenButton,BitMap,Vector2,Vector2i,Rect2i,Transform2D,DisplayServer,OS} from '@gdmini/engine2d'
import {attachHost} from '../dist/boot.js'
import {host} from '../hosts/browser.mjs'
import {miniHost} from '../hosts/mini.mjs'
import {pollGamepads} from '../hosts/gamepads.mjs'
import {webFeatures} from '../hosts/window-events.mjs'
import {listenActions} from '../hosts/keyboard.mjs'

const xy=p=>[p.x,p.y]
const button=(pos,index,down=true)=>new InputEventScreenTouch(new Vector2(...pos),index,down)
const config={width:160,height:120,aspect:'keep',background:{v:[0,0,0,1]}}
const actions=()=>new ActionState(new InputMap({go:{events:[{kind:'key',physical:65},{kind:'mouse',button:1}]},
  side:{events:[{kind:'mouse',button:8}]},wheel:{events:[{kind:'mouse',button:4}]},
  axis:{events:[{kind:'axis',axis:0,device:-1,direction:1}],deadzone:.25}}))

test('action event identity, independent device slots, exact key matches and dead zone',()=>{
  const input=actions(),root=new Node2D(),{tree}=new Game(root,60,{input})
  const one=new InputEventAction('go',true,.25,1),two=new InputEventAction('go',true,.75,2)
  tree.inputEvent(one);tree.inputEvent(two)
  assert.equal(input.get_action_strength('go'),.75)
  assert.ok(input.is_action_just_pressed_by_event('go',one))
  assert.ok(!input.is_action_just_pressed_by_event('go',two))
  const end=new InputEventAction('go',false,1,2)
  tree.inputEvent(end)
  assert.ok(end.is_action_released('go')&&!input.is_action_just_released_by_event('go',end))
  assert.equal(input.get_action_strength('go'),.25)
  const last=new InputEventAction('go',false,1,1)
  tree.inputEvent(last)
  assert.ok(input.is_action_just_released_by_event('go',last))
  input.endStep(false)
  assert.ok(!input.is_action_just_pressed_by_event('go',one))
  const key=new InputEventKey(65,81,true,{shift:true},false,81,false,87)
  tree.inputEvent(key)
  assert.ok(input.is_key_label_pressed(87)&&input.is_physical_key_pressed(65)&&input.is_key_pressed(81))
  assert.ok(!input.is_action_just_pressed_by_event('go',key,true))
  assert.ok(input.is_action_just_pressed_by_event('go',key))
  assert.ok(!key.is_action('go',true)&&key.get_action_strength('go')===1)
  for(const [amount,pressed,strength] of [[.625,true,.5],[.125,false,0],[-.625,false,0]]){
    const motion=input.map.attach(new InputEventJoypadMotion(0,amount))
    assert.equal(motion.is_action_pressed('axis'),pressed)
    assert.equal(motion.get_action_strength('axis'),strength)
    assert.equal(motion.is_action_released('axis'),!pressed)
  }
})

test('two independent buttons, owner-only release, transformed hit and visibility changes',()=>{
  const input=actions(),root=new Node2D(),a=new TouchScreenButton(),b=new TouchScreenButton()
  const mask=new BitMap()
  assert.equal(new BitMap('',3,1,'ff').get_true_bit_count(),3)
  mask.create(new Vector2i(5,3))
  mask.set_bit_rect(new Rect2i(new Vector2i(3,1),new Vector2i(2,2)),true)
  assert.equal(mask.get_true_bit_count(),4)
  mask.set_bitv(new Vector2i(4,2),false)
  assert.ok(!mask.get_bit(4,2)&&mask.get_bit(3,1)&&!mask.get_bit(-1,0))
  a.bitmask=mask;a.action='go';a.position=new Vector2(10,0);a.scale=new Vector2(2,2)
  b.texture_normal={asset:'button',width:20,height:20};b.position=new Vector2(50,0)
  b.action='side';b.passby_press=true
  root.add_child(a);root.add_child(b)
  const {tree}=new Game(root,60,{input}),seen=[]
  a.pressed.connect(()=>seen.push('pressed'));a.released.connect(()=>seen.push('released'))
  let consume=true
  a._input=e=>{if(consume&&e instanceof InputEventScreenTouch)tree.viewport.set_input_as_handled()}
  tree.inputEvent(button([16,2],8))
  assert.ok(!a.is_pressed())
  consume=false
  tree.inputEvent(button([18,4],9))
  assert.ok(!a.is_pressed())
  tree.inputEvent(button([16,2],10));tree.inputEvent(button([16,2],11))
  tree.inputEvent(button([16,2],11,false))
  assert.ok(a.is_pressed()&&input.is_action_pressed('go'))
  tree.inputEvent(button([30,3],20))
  tree.inputEvent(new InputEventScreenDrag(new Vector2(51,3),20))
  tree.inputEvent(new InputEventScreenDrag(new Vector2(90,3),10))
  assert.ok(a.is_pressed()&&b.is_pressed())
  a.hide()
  assert.ok(!a.is_pressed()&&!input.is_action_pressed('go')&&input.is_action_pressed('side'))
  root.remove_child(b)
  assert.ok(!b.is_pressed()&&!input.is_action_pressed('side'))
  assert.deepEqual(seen,['pressed','released'])
})

test('touch-only visibility follows host capability and explicit mouse emulation',()=>{
  for(const [touchscreen,emulate,visible] of [[false,false,false],[false,true,true],[true,false,true]]){
    const mapping=new ViewportMapping(160,120,320,240)
    mapping.touchscreen=touchscreen
    const view=new Viewport2D(160,120,'linear',false,mapping)
    const root=new Window(view),a=new TouchScreenButton(),input=actions()
    a.visibility_mode=1;a.action='go';a.texture_normal={asset:'button',width:20,height:20}
    root.add_child(a)
    const {tree}=new Game(root,60,{viewport:view,input,emulateTouchFromMouse:emulate})
    const commands=[]
    a.drawCommands([1,0,0,1,0,0],commands)
    assert.equal(commands.length,Number(visible))
    assert.equal(new DisplayServer(view).is_touchscreen_available(),visible)
    const p=new Vector2(10,10)
    if(emulate)tree.inputEvent(new InputEventMouseButton(p,1,true))
    else tree.inputEvent(button([10,10],3))
    assert.equal(a.is_pressed(),visible)
    if(emulate)tree.inputEvent(new InputEventMouseButton(p,1,false))
    else tree.inputEvent(button([10,10],3,false))
    assert.ok(!a.is_pressed())
    if(!visible){
      a.visibility_mode=0
      a.hide();a.show()
      tree.inputEvent(button([10,10],4))
      assert.ok(a.is_pressed()&&input.is_action_pressed('go'))
      a.visibility_mode=1
      tree.inputEvent(button([10,10],4,false))
      assert.ok(!a.is_pressed()&&!input.is_action_pressed('go'))
    }
  }
})

test('motion accumulation and local transforms preserve screen deltas and pen data',()=>{
  for(const event of [new InputEventScreenTouch(),new InputEventMouseButton()]){
    event.pressed=true
    event.canceled=true
    assert.ok(!event.pressed&&!event.is_pressed()&&!event.is_released())
    const copy=event.withPosition(new Vector2(4,8))
    copy.canceled=false
    assert.ok(copy.pressed&&copy.is_pressed())
  }
  const drag=new InputEventScreenDrag(new Vector2(3,4),7,new Vector2(1,2))
  Object.assign(drag,{device:5,window_id:9,screen_relative:new Vector2(5,10),pressure:.6,
    velocity:new Vector2(7,8),screen_velocity:new Vector2(35,40),tilt:new Vector2(.5,-.5),pen_inverted:true})
  const t=new Transform2D(new Vector2(2,0),new Vector2(0,3),new Vector2(10,20))
  const copy=drag.xformed_by(t,new Vector2(1,1))
  assert.deepEqual([xy(copy.position),xy(copy.relative),xy(copy.velocity)],[[18,35],[2,6],[14,24]])
  assert.deepEqual([copy.device,copy.window_id,xy(copy.screen_relative),xy(copy.screen_velocity),
    xy(copy.tilt),copy.pressure,copy.pen_inverted],[5,9,[5,10],[35,40],[.5,-.5],.6,true])
  assert.ok(!copy.accumulate(new InputEventScreenDrag(new Vector2(),6)))
  assert.ok(copy.accumulate(drag))
  assert.deepEqual([xy(copy.relative),xy(copy.screen_relative)],[[3,8],[10,20]])
  const a=new InputEventMouseMotion(new Vector2(4,7),new Vector2(1,3),1)
  assert.ok(!a.accumulate(new InputEventMouseMotion(new Vector2(),new Vector2(),0)))
  assert.ok(!a.accumulate(new InputEventMouseMotion(new Vector2(),new Vector2(),1,false,undefined,{ctrl:true})))
})

test('platform tags, remapping, action descriptions and standard gamepad connection edges',()=>{
  const features=webFeatures({userAgent:'iPhone; CPU iPhone OS like Mac OS X'})
  assert.ok(features.includes('web_ios')&&features.includes('web_macos'))
  assert.ok(webFeatures({platform:'Win32'}).includes('web_windows'))
  const tags=webFeatures({userAgent:'Linux; Android'})
  assert.ok(tags.includes('web_android')&&tags.includes('web_linuxbsd'))
  const os=new OS(features,'zh-Hant-HK')
  assert.deepEqual([os.get_locale(),os.get_locale_language(),...os.get_preferred_locales()],['zh_Hant_HK','zh','zh_Hant_HK'])
  const map=new InputMap({go:{events:[{kind:'key',auto:true,logical:65}]}},features)
  const [key]=map.action_get_events('go')
  assert.ok(key.command_or_control_autoremap&&key.meta_pressed&&!key.ctrl_pressed)
  assert.ok(map.event_is_action(new InputEventKey(65,65,true,{meta:true}),'go',true))
  assert.ok(!map.event_is_action(new InputEventKey(65,65,true,{ctrl:true}),'go'))
  key.command_or_control_autoremap=false
  assert.equal(map.action_get_events('go')[0].command_or_control_autoremap,false)
  let reloads=0
  map.project_settings_loaded.connect(()=>reloads++)
  map.add_action('saved');map.load_from_project_settings()
  assert.equal(reloads,1);assert.ok(!map.has_action('saved'))
  const input=actions(),changes=[]
  input.joy_connection_changed.connect((id,live)=>changes.push([id,live]))
  const pad={index:2,id:'standard test pad',mapping:'standard',connected:true,axes:[.625],buttons:[]}
  const poll=pollGamepads(input)
  poll([pad]);poll([pad])
  assert.ok(input.is_joy_known(2)&&input.is_action_pressed('axis'))
  input.releaseWindowInput()
  assert.ok(input.is_joy_known(2)&&input.is_action_pressed('axis'))
  input.set_ignore_joypad_on_unfocused_application(true)
  input.releaseWindowInput()
  assert.ok(input.is_joy_known(2)&&!input.is_action_pressed('axis'))
  assert.equal(input.get_joy_axis(2,0),0)
  poll([pad])
  assert.ok(input.is_action_pressed('axis'))
  poll([{...pad,mapping:''}]);poll([])
  assert.ok(!input.is_joy_known(2)&&!input.is_action_pressed('axis'))
  assert.deepEqual(changes,[[2,true],[2,false]])
})

test('keyboard-only bindings distinguish left/right, key labels and mutable InputMap event references',()=>{
  const map=new InputMap({left:{events:[{kind:'key',physical:4194325,location:1}]},
    right:{events:[{kind:'key',physical:4194325,location:2}]},label:{events:[{kind:'key',label:81}]}})
  const input=new ActionState(map),target=listeners()
  listenActions(target,listeners(),input)
  target.fire('keydown',{code:'ShiftLeft',key:'Shift',location:1,shiftKey:true})
  target.fire('keydown',{code:'ShiftRight',key:'Shift',location:2,shiftKey:true})
  assert.ok(input.is_action_pressed('left')&&input.is_action_pressed('right'))
  target.fire('keyup',{code:'ShiftLeft',key:'Shift',location:1,shiftKey:true})
  assert.ok(!input.is_action_pressed('left')&&input.is_action_pressed('right')&&input.is_physical_key_pressed(4194325))
  target.fire('keyup',{code:'ShiftRight',key:'Shift',location:2})
  target.fire('keydown',{code:'KeyA',key:'q'})
  assert.ok(input.is_key_label_pressed(81)&&input.is_action_pressed('label'))
  target.fire('keyup',{code:'KeyA',key:'q'})
  const [e]=map.action_get_events('label')
  e.key_label=87
  assert.ok(map.action_has_event('label',e))
  target.fire('keydown',{code:'KeyA',key:'w'})
  assert.ok(input.is_action_pressed('label'))
  map.load_from_project_settings()
  assert.equal(map.action_get_events('label')[0].key_label,81)
})

test('explicit buffers preserve event order across recursive flushes and independent contacts',()=>{
  const input=actions(),root=new Node2D(),log=[]
  root._input=e=>{
    log.push([e.index,e.relative.y])
    if(e.index===2)input.flush_buffered_events()
  }
  new Game(root,60,{input})
  const drag=(id,y)=>input.parse_input_event(new InputEventScreenDrag(new Vector2(1,y),id,new Vector2(0,y)))
  input.set_use_accumulated_input(true)
  drag(2,1);drag(2,3);drag(4,2)
  assert.deepEqual(log,[])
  input.flush_buffered_events()
  assert.deepEqual(log,[[2,4],[4,2]])
  input.use_accumulated_input=false
  drag(2,6)
  assert.deepEqual(log.at(-1),[2,6])
  input.use_accumulated_input=true
  drag(5,8)
  input.beginStep(true);input.endStep(true)
  assert.deepEqual(log.at(-1),[5,8])
})

test('unused browser features and backing tables disappear from the minified host',async()=>{
  const cwd=fileURLToPath(new URL('../',import.meta.url))
  async function bundle(ids,bindings={}){
    const plan={features:ids.map(id=>({id})),actions:{},project:{},bindings}
    const result=await build({absWorkingDir:cwd,entryPoints:['hosts/browser.mjs'],bundle:true,minify:true,
      format:'esm',platform:'neutral',write:false,target:'es2015',
      alias:{'@gdmini/engine2d':fileURLToPath(new URL('../dist/index.js',import.meta.url))},
      define:defines(cwd,plan,'browser','webgl2')})
    return result.outputFiles[0].text
  }
  const small=await bundle([])
  const full=await bundle(['touch','mouse_input','event_actions','actions','host_locale','host_features','cursor_shape',
    'display_server','pointer_details','input_text','wheel_events','gamepad_events'],
  {'DisplayServer.is_dark_mode@0':1,'DisplayServer.get_display_safe_area@0':1})
  for(const literal of ['prefers-reduced-motion','safe-area-inset-top','pointerdown','tiltX','getGamepads',
    'row-resize','web_linuxbsd','NumpadMultiply']){
    assert.ok(!small.includes(literal),'retained '+literal)
    assert.ok(full.includes(literal),'missing '+literal)
  }
  assert.ok(!full.includes('requestPointerLock'))
  const touchOnly={features:['touch','touch_button','actions','event_actions','mouse_input'].map(id=>({id})),
    actions:{go:{events:[]}},project:{}}
  assert.equal(defines(cwd,touchOnly,'wechat','webgl2').GDMINI_HOST_FEATURES,'false')
  const spatial={features:[{id:'viewports'}],project:{},actions:{}}
  assert.equal(defines(cwd,spatial,'browser','webgl3d').GDMINI_WINDOW_EVENTS,'false')
  spatial.singletons=['DisplayServer']
  assert.equal(defines(cwd,spatial,'browser','webgl3d').GDMINI_WINDOW_EVENTS,'true')
})

function setGlobals(t,values){
  for(const [key,value] of Object.entries(values)){
    const original=Object.getOwnPropertyDescriptor(globalThis,key)
    Object.defineProperty(globalThis,key,{value,configurable:true,writable:true})
    t.after(()=>{if(original)Object.defineProperty(globalThis,key,original);else delete globalThis[key]})
  }
}
function listeners(obj={}){
  const handlers=new Map()
  return Object.assign(obj,{
    addEventListener(key,fn){
      if(!handlers.has(key))handlers.set(key,new Set())
      handlers.get(key).add(fn)
    },
    removeEventListener(key,fn){handlers.get(key)?.delete(fn)},
    fire(type,data={}){
      for(const fn of handlers.get(type)??[])fn({target:this,type,...data})
    }
  })
}
function setup(t){
  let tick
  setGlobals(t,{GDMINI_IMAGES:null,GDMINI_ACTIONS:true,GDMINI_EVENT_ACTIONS:true,GDMINI_TOUCH:true,
    GDMINI_MOUSE_INPUT:true,GDMINI_GAMEPAD:false,GDMINI_ZONES:false,GDMINI_TEXT_INPUT:false,
    GDMINI_USER_STORAGE:false,GDMINI_NETWORK:false,requestAnimationFrame:fn=>{tick=fn}})
  const surface=listeners({width:0,height:0,getContext:()=>({}),setPointerCapture(){},
    getBoundingClientRect:()=>({left:8,top:6,width:320,height:240})})
  return {surface,frame:time=>tick(time)}
}
function connect(target){
  const input=actions(),mapping=target.mapping()
  const viewport=new Viewport2D(config.width,config.height,'linear',false,mapping),root=new Window(viewport)
  const log=[],changes=[],raw=[]
  const server=new DisplayServer(viewport)
  root._input=e=>log.push(e)
  root.window_input.connect(e=>raw.push(e))
  const game=new Game(root,60,{input,viewport,emulateMouseFromTouch:false})
  for(const key of ['size_changed','focus_entered','focus_exited','dpi_changed','mouse_entered','mouse_exited'])
    root[key].connect(()=>changes.push(key))
  server.orientation_changed.connect(which=>changes.push('orientation'+which))
  attachHost({...target,present(){}},game)
  return {root,server,log,changes,raw,input}
}

test('browser masks, chords, key location, double clicks, loss of capture, focus and resize',t=>{
  const {surface}=setup(t)
  const document=listeners({querySelector:()=>surface,hasFocus:()=>true})
  const window=listeners({document,navigator:{language:'ja-JP',platform:'Win32'},devicePixelRatio:2,
    screen:{width:1000,height:760},matchMedia:query=>({matches:query.includes('dark')})})
  setGlobals(t,{window,document})
  const target=host(config),{root,server,log,changes,raw,input}=connect(target)
  const point=(type,x,y,data={})=>surface.fire(type,{pointerId:1,pointerType:'mouse',clientX:x+8,clientY:y+6,
    button:0,buttons:0,timeStamp:1,...data})
  assert.equal(target.mapping().locale,'ja-JP')
  assert.equal(server.screen_get_dpi(),192)
  assert.deepEqual(xy(server.window_get_size()),[640,480])
  assert.deepEqual(xy(server.screen_get_size()),[2000,1520])
  assert.ok(server.is_dark_mode()&&!server.accessibility_should_reduce_animation())
  window.fire('keydown',{code:'ShiftRight',key:'Shift',location:2,shiftKey:true})
  assert.deepEqual([log[0].location,log[0].key_label],[2,4194325])
  window.fire('keyup',{code:'ShiftRight',key:'Shift',location:2})
  point('pointerenter',20,20)
  point('pointerdown',20,20,{buttons:1})
  assert.ok(input.is_action_just_pressed_by_event('go',raw.at(-1)))
  assert.ok(!input.is_action_just_pressed_by_event('go',log.at(-1)))
  assert.deepEqual([xy(raw.at(-1).position),xy(log.at(-1).position)],[[40,40],[10,10]])
  point('pointermove',24,20,{buttons:9,button:3,shiftKey:true,timeStamp:110})
  assert.ok(input.is_action_pressed('side')&&log.at(-1).shift_pressed)
  assert.deepEqual([input.get_mouse_button_mask(),server.mouse_get_button_state(),log.at(-1).button_mask],[129,129,129])
  assert.deepEqual([xy(log.at(-1).relative),xy(log.at(-1).screen_relative)],[[2,0],[8,0]])
  point('lostpointercapture',0,0)
  assert.ok(!input.is_action_pressed('side')&&!input.is_action_pressed('go'))
  assert.ok(log.at(-1).canceled&&log.at(-2).canceled)
  point('pointerdown',40,20,{buttons:1,timeStamp:1200})
  point('pointerup',40,20,{timeStamp:1250})
  point('pointerdown',41,20,{buttons:1,timeStamp:1300})
  assert.ok(log.at(-1).double_click)
  window.fire('pointerup',{pointerId:1,pointerType:'mouse',clientX:30,clientY:10,buttons:0})
  assert.ok(!input.is_action_pressed('go'))
  point('wheel',20,20,{deltaY:-2,deltaMode:1})
  assert.ok(log.at(-2).is_action_pressed('wheel')&&log.at(-1).is_action_released('wheel'))
  assert.ok(Math.abs(log.at(-2).factor-.6)<1e-6)
  point('wheel',20,20,{deltaX:4,deltaMode:2})
  assert.equal(log.at(-2).button_index,6)
  assert.equal(log.at(-2).factor,4)
  const n=log.length
  point('wheel',20,20,{deltaY:1,ctrlKey:true})
  assert.equal(log.length,n)
  point('pointerleave',30,20)
  window.fire('keydown',{key:'a',code:'KeyA'})
  assert.ok(input.is_action_pressed('go'))
  window.fire('blur');window.fire('blur')
  assert.ok(!input.is_action_pressed('go')&&!root.has_focus()&&!server.window_is_focused())
  assert.ok(root.can_draw())
  document.hidden=true;document.fire('visibilitychange')
  assert.ok(!server.window_can_draw())
  document.hidden=false;document.fire('visibilitychange')
  assert.ok(root.has_focus()&&root.can_draw())
  window.fire('focus')
  surface.getBoundingClientRect=()=>({left:8,top:6,width:400,height:240})
  window.fire('resize');window.fire('resize')
  assert.deepEqual(xy(root.get_size()),[800,480])
  assert.deepEqual(changes,['mouse_entered','mouse_exited','focus_exited','focus_entered','size_changed'])
  assert.deepEqual(raw.map(e=>e.constructor),log.map(e=>e.constructor))
  // Scripts supply physical positions. A letterbox margin of 80 pixels
  // and scale of 4 produce the logical point (10, 12).
  const injected=new InputEventMouseButton(new Vector2(120,48),1,true,false,false,new Vector2(121,47))
  input.parse_input_event(injected);input.flush_buffered_events()
  assert.equal(raw.at(-1),injected)
  assert.notEqual(log.at(-1),injected)
  assert.deepEqual([xy(injected.global_position),xy(log.at(-1).position),xy(log.at(-1).global_position)],
    [[121,47],[10,12],[10,12]])
  assert.ok(input.is_action_just_pressed_by_event('go',injected))
  target.dispose()
})

test('mini-game SDK shim scales safe area once, coalesces drags by identifier and recovers from hide',t=>{
  const {surface,frame}=setup(t)
  const events={},info={windowWidth:320,windowHeight:240,screenWidth:320,screenHeight:260,pixelRatio:2,
    safeArea:{left:1,top:8,right:315,bottom:237},language:'fr-CA',platform:'android'}
  const sdk={createCanvas:()=>surface,getWindowInfo:()=>info,showKeyboard(){}}
  for(const key of ['WindowResize','TouchStart','TouchMove','TouchEnd','TouchCancel','Hide','Show'])
    sdk['on'+key]=fn=>{events[key]=fn}
  const target=miniHost(config,sdk),{server,log,changes,root}=connect(target)
  const area=server.get_display_safe_area()
  assert.deepEqual([xy(area.position),xy(area.size)],[[2,16],[628,458]])
  assert.deepEqual(xy(server.screen_get_size()),[640,520])
  assert.equal(server.get_name(),'mini')
  assert.equal(server.screen_get_dpi(),320)
  assert.equal(target.mapping().locale,'fr-CA')
  const send=(name,timeStamp,...items)=>events[name]({timeStamp,changedTouches:items.map(([identifier,x,y,force])=>({identifier,x,y,force}))})
  send('TouchStart',0,[1,20,20],[2,120,100])
  send('TouchMove',100,[1,40,40,.75],[2,140,100,.3])
  send('TouchMove',140,[1,50,60,.8])
  send('TouchMove',200,[1,60,80,.5])
  assert.equal(log.length,4)
  const first=log[2]
  assert.deepEqual([first.pressure,xy(first.relative),xy(first.screen_relative),xy(first.velocity),xy(first.screen_velocity)],
    [.75,[10,10],[40,40],[100,100],[400,400]])
  frame(200)
  assert.deepEqual([log.at(-1).index,xy(log.at(-1).relative),xy(log.at(-1).screen_relative),log.at(-1).pressure],
    [1,[10,20],[40,80],.5])
  send('TouchCancel',230,[2])
  assert.ok(log.at(-1).canceled&&log.at(-1).index===2)
  events.Hide();events.Hide()
  assert.ok(log.at(-1).canceled&&log.at(-1).index===1)
  assert.ok(!root.can_draw()&&!root.has_focus())
  const count=log.length
  send('TouchMove',260,[1,100,100])
  assert.equal(log.length,count)
  Object.assign(info,{windowWidth:240,windowHeight:320,screenWidth:240,screenHeight:320,pixelRatio:1.5,dpi:350,
    safeArea:{left:0,top:10,width:240,height:310}})
  events.Show();events.WindowResize({})
  assert.ok(root.can_draw()&&root.has_focus())
  assert.deepEqual(xy(server.window_get_size()),[360,480])
  assert.equal(server.screen_get_dpi(),350)
  assert.equal(server.get_display_safe_area().position.y,15)
  assert.deepEqual(changes,['focus_exited','size_changed','dpi_changed','orientation1','focus_entered'])
  assert.throws(()=>server.window_get_size(1),RangeError)
  assert.throws(()=>server.screen_get_position(-5),RangeError)
  target.dispose()
})
