// A focus loss during a held input
// must never be interpreted as an intentional lift, even with late events.
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {runInNewContext} from 'node:vm'
import {build} from 'esbuild'
import defines from '../build/defines.cjs'

const plan={features:[{id:'touch'},{id:'mouse_input'}],actions:{}}
const {outputFiles}=await build({
  stdin:{resolveDir:process.cwd(),contents:[
    'export {Node,Game,InputEventScreenTouch} from "@gdmini/engine2d"',
    ...['browser','douyin','wechat','taptap'].map(key=>'export {host as '+key+'} from "./hosts/'+key+'.mjs"')
  ].join('\n')},
  alias:{'@gdmini/engine2d':resolve(process.env.GDMINI_DIST??'dist','index.js')},
  define:defines(process.cwd(),plan,'wechat','canvas2d'),bundle:true,platform:'neutral',
  target:'es2015',format:'iife',globalName:'runtime',minify:true,write:false
})
const config={width:160,height:120,aspect:'keep',background:{v:[0,0,0,1]}}
function events(){
  const callbacks={}
  return {
    addEventListener(key,fn){(callbacks[key]??=[]).push(fn)},
    emit(type,props){for(const fn of callbacks[type]??[])fn({type,...props})}
  }
}
for(const target of ['douyin','wechat','taptap','browser']){
  const hooks={},surface={...events(),getContext:()=>({}),setPointerCapture(){},
    getBoundingClientRect:()=>({left:0,top:0,width:320,height:240})}
  const sdk={createCanvas:()=>surface,getWindowInfo:()=>({windowWidth:320,windowHeight:240,pixelRatio:2})}
  for(const event of ['TouchStart','TouchEnd','TouchMove','TouchCancel','Show','Hide','WindowResize'])
    sdk['on'+event]=fn=>hooks[event]=fn
  const window={...events(),devicePixelRatio:2},document={...events(),hidden:false,querySelector:()=>surface}
  let next
  const sandbox={tt:sdk,wx:sdk,tap:sdk,window,document,requestAnimationFrame:fn=>next=fn}
  runInNewContext(outputFiles[0].text,sandbox)
  const api=sandbox.runtime,host=api[target](config),root=new api.Node(),log=[],frames=[]
  root._unhandled_input=e=>{
    if(e instanceof api.InputEventScreenTouch)log.push([e.index,e.pressed,e.canceled,e.position.x])
  }
  const game=new api.Game(root,60,{emulateMouseFromTouch:true,emulateTouchFromMouse:true})
  host.start(dt=>frames.push(dt),game.tree.input,e=>game.tree.inputEvent(e))
  const browser=target==='browser'
  function send(type,id,x=20){
    const p={clientX:x,clientY:40}
    if(browser)surface.emit('pointer'+type,{...p,pointerType:'touch',pointerId:id})
    else hooks[{down:'TouchStart',move:'TouchMove',up:'TouchEnd',cancel:'TouchCancel'}[type]](
      {changedTouches:[{...p,identifier:id}]})
  }
  function visibility(hidden){
    if(browser){document.hidden=hidden;document.emit('visibilitychange')}
    else hooks[hidden?'Hide':'Show']()
  }
  next(100)
  send('down',1);send('down',2);send('move',1,40);send('move',1,60)
  visibility(true);visibility(true)
  next(200)
  send('up',1);send('down',3);send('cancel',2)
  visibility(false)
  next(10000)
  send('up',2);send('up',3)
  assert.deepEqual(frames,[0,0],target+' should exclude hidden time')
  assert.deepEqual(log,[[1,true,false,10],[2,true,false,10],[1,false,true,30],[2,false,true,10]],target)
  log.length=0
  send('down',1);send('up',1,50)
  send('down',1);send('cancel',1,50);send('up',1)
  assert.deepEqual(log,[[1,true,false,10],[1,false,false,25],[1,true,false,10],[1,false,true,25]],target)
  log.length=0
  send('down',9)
  if(browser){
    document.hidden=true
    send('up',9)
    visibility(true);visibility(false)
    send('down',10);window.emit('pagehide');send('up',10);window.emit('pageshow')
    send('down',11);document.emit('touchcancel');window.emit('blur');send('up',11)
  }else{
    hooks.TouchCancel({});send('up',9)
    send('down',10);hooks.TouchCancel({changedTouches:[{}]});send('up',10)
    send('down',11);hooks.TouchEnd({});send('up',11)
  }
  assert.deepEqual(log,[9,10,11].flatMap(id=>[[id,true,false,10],[id,false,true,10]]),target)
}
console.log('PASS canceled touches at _unhandled_input, stale IDs, app hide/show and browser interruptions on all four hosts')
