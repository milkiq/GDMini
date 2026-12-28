// Exercise the production wrappers, including their client-to-viewport mapping,
// against a small listener/RAF surface. Only the second pass exposes JS state.
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import vm from 'node:vm'
import {buildSync} from 'esbuild'
import defines from '../build/defines.cjs'

const work=resolve(process.argv[2])
const read=path=>JSON.parse(readFileSync(path,'utf8'))
const native=read(resolve(work,'native.json')),steps=read('tests/p6_touch_steps.json')
const globals={douyin:'tt',wechat:'wx',taptap:'tap',browser:null}
const hosts=Object.keys(globals)

function events(){
  const listeners={}
  return {
    addEventListener(k,f){(listeners[k]??=[]).push(f)},
    emit(type,props={}){for(const f of listeners[type]??[])f({...props,type})}
  }
}

function surface(target,touch=true){
  const web=target==='browser',callbacks={}
  let next,index=0,count=0,matrix=[],circles=[],beacon
  const ctx={
    save(){},restore(){},setTransform(){},transform(...m){matrix=m},
    beginPath(){count=0},rect(){},clip(){},closePath(){},moveTo(){count++},lineTo(){count++},
    fillRect(x,y,w,h){if(w===10&&h===10)beacon=matrix.slice(4)},
    fill(){if(count===32)circles.push(matrix)}
  }
  const rect={width:800,height:600,left:web?7:0,top:web?11:0}
  const canvas={...events(),getBoundingClientRect:()=>rect,setPointerCapture(){},
    getContext(type){assert.equal(type,'2d');return ctx}}
  const window={...events(),devicePixelRatio:1.5,navigator:{maxTouchPoints:touch?5:0}}
  const document={...events(),querySelector:q=>q==='canvas'?canvas:null}
  const env={requestAnimationFrame:f=>{next=f}}
  if(web)Object.assign(env,{window,document})
  else{
    const sdk=env[globals[target]]={createCanvas:()=>canvas,
      getWindowInfo:()=>({windowWidth:rect.width,windowHeight:rect.height,pixelRatio:1.5})}
    for(const k of ['TouchStart','TouchMove','TouchCancel','TouchEnd','Hide','Show','WindowResize'])
      sdk['on'+k]=f=>{callbacks[k]=f}
  }
  function touchPoint(kind,id,x,y,pointerType='touch',button=0){
    const scale=Math.min(rect.width/400,rect.height/240)
    const clientX=x*scale+rect.left+(rect.width-400*scale)/2
    const clientY=y*scale+rect.top+(rect.height-240*scale)/2
    if(web){
      // A bubbling DOM event keeps its original target at the window.
      const data={target:canvas,pointerId:id,pointerType,button,clientX,clientY}
      const type=kind==='lost'?'lostpointercapture':'pointer'+kind
      canvas.emit(type,data)
      window.emit(type,data)
    }else{
      const k={down:'TouchStart',move:'TouchMove',up:'TouchEnd',cancel:'TouchCancel'}[kind]
      callbacks[k]({changedTouches:[{identifier:id,clientX,clientY}]})
    }
  }
  function frame(){
    assert.equal(typeof next,'function')
    circles=[];beacon=undefined
    next(index++*1000/60)
    return {beacon,circles}
  }
  function resize(){
    rect.width=1000;rect.height=480
    if(web)window.emit('resize')
    else callbacks.WindowResize({})
  }
  function background(hidden){
    if(web){document.hidden=hidden;document.emit('visibilitychange')}
    else callbacks[hidden?'Hide':'Show']()
  }
  return {env,window,frame,touchPoint,resize,background,callbacks,canvas}
}

async function shipped(target){
  const io=surface(target,target!=='browser')
  const code=readFileSync(resolve(work,'floating',target,'payload/game.js'),'utf8')
  vm.runInNewContext(code,io.env,{filename:target+'.js'})
  await new Promise(resolve=>setImmediate(resolve))
  const first=io.frame()
  assert.equal(first.circles.length,target==='browser'?0:6)
  assert.equal(io.canvas.width,1200)
  assert.equal(io.canvas.height,900)
  if(target==='browser'){
    io.touchPoint('down',1,100,160,'mouse')
    io.touchPoint('move',1,150,160,'mouse')
    io.touchPoint('up',1,150,160,'mouse')
    assert.equal(io.frame().circles.length,0,'a mouse must never enable the touch overlay')
  }
  for(const [i,step] of steps.entries()){
    for(const event of step.screen)io.touchPoint(...event)
    const image=io.frame()
    assert.deepEqual(image.beacon,native[i].position,target+' rendered '+step.id)
    assert.equal(image.circles.length,6)
    const [base,,knob]=image.circles
    assert.equal(base[0],48)
    const [x,y]=step.id==='stop'?[90,168]:[75,170]
    assert.ok(Math.hypot(base[4]-x,base[5]-y)<1e-10)
    if(step.id==='east')assert.ok(knob[4]>base[4])
  }
}

// Rebuild the exact same generated project, definitions and adapters with
// exports for inspection. Do not patch the minified release or script objects.
async function inspect(target,variant='floating'){
  const dir=resolve(work,variant,target),io=surface(target)
  const plan=read(resolve(dir,'report/linked.json')),outfile=resolve(dir,'observed.mjs')
  buildSync({
    stdin:{contents:'export * from "generated-game"\nexport {boot} from "@gdmini/engine2d"\n'+
      'export {host} from "./hosts/'+target+'.mjs"',resolveDir:process.cwd()},
    alias:{'@gdmini/engine2d':resolve('dist/index.js'),'generated-game':resolve(dir,'report/generated.mjs')},
    define:defines(dir,plan,target,'canvas2d'),bundle:true,minify:true,platform:'neutral',target:'es2020',format:'esm',outfile
  })
  Object.assign(globalThis,io.env)
  const api=await import(pathToFileURL(outfile))
  const game=await api.boot(api.host(api.config),api.assets,api.createGame,api.audioAssets)
  io.frame()
  return {...io,input:game.tree.input,root:game.tree.current_scene}
}

async function compare(target){
  const {frame,touchPoint:send,input,root,resize,callbacks,window,background}=await inspect(target)
  const beacon=root.get_node('Beacon')
  const result=[]
  for(const [i,step] of steps.entries()){
    for(const event of step.screen)send(...event)
    frame()
    const {x,y}=beacon.position
    const row={id:step.id,position:[x,y]}
    for(const field of Object.keys(native[i]))if(!(field in row))row[field]=root[field]
    assert.deepEqual(row,native[i],target+' '+step.id)
    result.push(row)
  }
  const d=()=>input.is_physical_key_pressed(68),r=()=>input.is_mouse_button_pressed(2)
  const right=()=>{send('down',7,90,160);send('move',7,140,160);assert.ok(d())}
  const release=()=>send('up',7,140,160)
  // A second finger outside the controls reaches ordinary touch, drag and
  // mouse emulation. Crossing into the pad must not change its owner.
  right()
  send('down',7,300,140)
  send('down',32,220,175)
  assert.ok(input.is_mouse_button_pressed(1))
  send('move',32,100,170)
  send('up',32,100,170)
  assert.deepEqual([d(),root.raw_touches,root.raw_moves,input.is_mouse_button_pressed(1)],[true,2,1,false])
  send('down',8,340,170)
  assert.ok(r())
  if(target==='browser'){
    send('lost',7)
    send('cancel',8)
  }else callbacks.TouchCancel({})
  assert.deepEqual([d(),r(),root.right_canceled],[false,false,1])
  // While a menu is open controls are invisible, any held keys are
  // released and this contact stays ordinary when the menu closes.
  right()
  const menu=root.get_node('Menu'),indicator=root.get_node('Indicator')
  const position=beacon.position
  menu.visible=true
  assert.equal(frame().circles.length,0)
  assert.equal(d(),false)
  assert.equal(beacon.position.x,position.x,'menu opened before the next physics step')
  send('down',7,300,170)
  release()
  assert.equal(root.raw_touches,2,'revoked finger must not click through the menu')
  send('down',7,90,160)
  menu.visible=false
  assert.equal(frame().circles.length,6)
  send('move',7,140,160)
  release()
  assert.deepEqual([root.raw_touches,root.raw_moves,d()],[4,2,false])
  const at=indicator.position
  indicator.position=at.plus(new at.constructor(0,-100))
  assert.equal(frame().circles.length,0)
  indicator.position=at
  send('down',8,340,170)
  assert.ok(r())
  beacon.visible=false
  assert.equal(frame().circles.length,4)
  assert.deepEqual([r(),root.right_canceled],[false,2])
  send('up',8,340,170)
  beacon.visible=true
  // The mapping is now pillarboxed. A resize/restart revokes all leases.
  right();send('down',8,340,170)
  resize()
  assert.deepEqual([d(),r()],[false,false])
  release();send('up',8,340,170)
  send('down',7,-10,160);send('move',7,90,160);release()
  assert.deepEqual([d(),root.raw_touches],[false,6])
  right();send('down',8,340,170)
  background(true)
  assert.deepEqual([d(),r()],[false,false])
  background(false);frame()
  if(target==='browser'){
    // A move outside the canvas still reaches the window fallback once.
    const before=root.raw_moves
    send('down',32,225,175)
    window.emit('pointermove',{target:window,pointerType:'touch',pointerId:32,clientX:-5,clientY:22})
    window.emit('pointerup',{target:window,pointerType:'touch',pointerId:32,clientX:-5,clientY:22})
    assert.equal(root.raw_moves,before+1)
    assert.equal(input.is_mouse_button_pressed(1),false)
    const key=pressed=>window.emit(pressed?'keydown':'keyup',{code:'KeyD',key:'d'})
    key(true);right();send('cancel',7)
    assert.ok(d()&&input.is_action_pressed('move_right'))
    key(false)
    assert.equal(d(),false)
    right();key(true);key(false)
    assert.ok(d()&&input.is_action_pressed('move_right'))
    release()
    assert.equal(d(),false)
    send('down',1,130,170,'mouse',2)
    assert.ok(r()&&!d())
    send('down',8,340,170);send('up',8,340,170)
    assert.ok(r())
    send('up',1,130,170,'mouse',2)
    assert.equal(r(),false)
    right();key(true);window.emit('blur')
    assert.equal(d(),false)
  }
  return result
}

async function profiles(){
  const fixed=await inspect('douyin','fixed')
  fixed.root.get_node('Menu').visible=true
  fixed.touchPoint('down',8,130,168)
  assert.ok(fixed.input.is_physical_key_pressed(68))
  fixed.touchPoint('move',8,90,168)
  assert.equal(fixed.input.is_physical_key_pressed(68),false)
  fixed.touchPoint('up',8,90,168)
  assert.equal(fixed.root.raw_touches,0)
  for(const [op,id,x,mask] of [['down',3,200,1],['down',7,340,3],['down',1,250,7],
    ['move',1,240,7],['up',7,340,5],['cancel',3,200,4],['up',1,240,0]]){
    fixed.touchPoint(op,id,x,174)
    assert.equal(fixed.root.mouse_mask,mask)
  }
  assert.equal(fixed.root.raw_touches,0,'virtual left mouse must not emulate the consumed touch again')
  for(const profile of ['none','legacy']){
    const old=await inspect('douyin',profile)
    old.touchPoint('down',1,250,100)
    assert.equal(old.input.is_action_pressed('move_right'),profile==='legacy')
    assert.equal(old.input.is_physical_key_pressed(68),false)
    assert.equal(old.frame().circles.length,0)
    old.touchPoint('up',1,250,100)
    assert.equal(old.input.is_action_pressed('move_right'),false)
    assert.equal(old.root.raw_touches,2)
  }
}

async function moduleHost(){
  const api=await import(pathToFileURL(resolve(work,'floating/module/payload/game.mjs')))
  const game=api.createGame(),{tree}=game
  let scene=tree.current_scene,submitted
  const sink={mapping:()=>api.config,present:items=>{submitted=items}}
  const controller=api.touchControls(sink,api.config.touch_controls,true)
  const update=controller.attach((e,v)=>tree.inputEvent(e,undefined,v),()=>scene,()=>{})
  const base=Object.assign([],{passes:[{items:[]}]})
  sink.present(base)
  assert.equal(base.length,0)
  assert.equal(submitted.passes,base.passes)
  assert.ok(submitted.length>0)
  assert.ok(controller.begin(9,new api.Vector2(90,168)))
  controller.move(9,new api.Vector2(140,168))
  assert.ok(tree.input.is_physical_key_pressed(68))
  scene=null
  update(1/60)
  assert.equal(tree.input.is_physical_key_pressed(68),false)
  assert.equal(controller.begin(11,new api.Vector2(90,168)),false)
  sink.present(base)
  assert.equal(submitted,base)
  scene=tree.current_scene
  assert.ok(controller.end(9))
  assert.ok(controller.begin(9,new api.Vector2(90,168)))
  controller.cancel()
}

const rows={}
for(const target of hosts){
  await shipped(target)
  rows[target]=await compare(target)
}
await profiles()
await moduleHost()
writeFileSync(resolve(work,'hosts.json'),JSON.stringify({hosts,rows},null,2)+'\n')
console.log('PASS packaged and observed touch controls',hosts)
