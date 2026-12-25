import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [gameFile,stepsFile,out]=process.argv.slice(2)
const api=await import(pathToFileURL(gameFile).href)
const {InputEventScreenTouch:Touch,InputEventScreenDrag:Drag,InputEventMouseButton:Click,
  InputEventMouseMotion:Move,InputEventKey:Key,Vector2}=api
const stage=api.instantiateScene(),main=api.entryNode(stage)
const {tree,viewport}=api.createGame(stage),strip=main.get_node('Strip'),orb=main.get_node('Orb')
const steps=JSON.parse(readFileSync(stepsFile,'utf8'))
const rows=[]
let events=[],index=-1
function watch(node){
  const label=node.name
  node.mouse_entered.connect(()=>events.push([label,'enter']))
  node.mouse_exited.connect(()=>events.push([label,'exit']))
  node.mouse_shape_entered.connect(i=>events.push([label,'enter-shape',i]))
  node.mouse_shape_exited.connect(i=>events.push([label,'exit-shape',i]))
  node.input_event.connect((view,e,i)=>{
    const type=e instanceof Touch?'InputEventScreenTouch':e instanceof Drag?'InputEventScreenDrag':
      e instanceof Click?'InputEventMouseButton':'InputEventMouseMotion'
    events.push([label,'hit',i,view===tree.root,type,e.position.x,e.position.y])
  })
}
watch(strip);watch(orb)
const send=e=>tree.inputEvent(e)
function inject(s){
  const p=values=>new Vector2(values[0],values[1])
  if(s.touch)send(new Touch(p(s.touch),s.touch[2],s.touch[3]))
  if(s.drag)send(new Drag(p(s.drag),s.drag[2],p(s.drag.slice(3))))
  if(s.mouse)send(new Click(p(s.mouse),1,s.mouse[2]))
  if(s.move||s.cursor)send(new Move(p(s.move??s.cursor),new Vector2()))
  if(s.key)send(new Key(...s.key,{shift:s.shift},s.echo??false))
}
tree.physics_frame.connect(()=>{
  const s=steps[++index]
  if(!s)return
  if('layer' in s)strip.set_collision_layer(s.layer)
  if('pickable' in s)strip.set_pickable(s.pickable)
  if('panel' in s)main.get_node('UI/Block').visible=s.panel
  if('claimed' in s)main.claimed=s.claimed
  if('consume' in s)main.consume=s.consume
  if('listen' in s)main.set_process_unhandled_input(s.listen)
  if('pause' in s)tree.paused=s.pause
  inject(s)
})
for(const s of steps){
  tree.physicsStep()
  rows.push({id:s.id,events,clicks:main.clicks,touches:main.touches,shape:main.last_shape,
    unhandled:main.unhandled,listen:main.is_processing_unhandled_input(),
    keys:[main.presses,main.repeated,main.exact,main.releases,main.echo_events,main.key_calls],
    pointer_actions:[main.pointer_actions,main.all_clicks],
    held:main.held(),logical:main.logical(),accept:main.accept(),down:main.mouse_down()})
  events=[]
}
writeFileSync(out,JSON.stringify(rows,null,2)+'\n')

// No mouse was moved while this shape crossed a stationary pointer.
inject({move:[48,40]})
assert.deepEqual(events,[]) // picking runs after physics_frame
tree.physicsStep()
assert.ok(events.some(e=>e[1]==='enter'))
events=[]
tree.physicsStep()
assert.deepEqual(events,[])
strip.position=new Vector2(98,90)
tree.physicsStep()
assert.ok(events.some(e=>e[1]==='exit'))
events=[]
strip.position=new Vector2(64,60)
tree.physicsStep()
assert.ok(events.some(e=>e[1]==='enter'))
viewport.physics_object_picking=false
tree.physicsStep()
events=[]
inject({mouse:[48,40,true]})
tree.physicsStep()
assert.deepEqual(events,[])
tree.input.reset()
assert.equal(main.mouse_down(),false)
