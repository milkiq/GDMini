import assert from 'node:assert/strict'
import {readFileSync,writeFileSync} from 'node:fs'
import {pathToFileURL} from 'node:url'

const [gameFile,inputFile,out]=process.argv.slice(2)
const api=await import(pathToFileURL(gameFile).href)
// Only the input schedule crosses from the native observer to the driver.
const cadence=JSON.parse(readFileSync(inputFile,'utf8'))
const stage=api.instantiateScene(),main=api.entryNode(stage)
const branch=main.get_node('Group/Nested'),leaf=branch.get_node('Leaf')
const {tree}=api.createGame(stage)
const values=[]
for(let kind=0;kind<12;kind++)for(let ease=0;ease<4;ease++)
  for(const t of [0,.25,.5,.75,1])values.push(main.between(t,1,kind,ease))
for(const t of [-1.25,-.5,0,.5,1.5]){
  const v=main.offset(t),c=main.tint_at(t),r=main.boundary(t,-.125,1.75,-5)
  values.push(main.between(t,0,5,0),main.between(t,1,0,2),main.nearest(0,-3,t),main.nearest(0,3,t),
    v.x,v.y,c.r,c.g,c.b,c.a,r.position.x,r.position.y,r.size.x,r.size.y)
}
writeFileSync(out+'.static',JSON.stringify(values)+'\n')
assert.throws(()=>main.between(.5,1,12,1),RangeError)
assert.throws(()=>main.between(.5,1,1,4),RangeError)
assert.throws(()=>main.between(NaN,1,1,0),RangeError)
assert.throws(()=>main.between(2,1,8,0),RangeError)
const states=[]
for(const state of [true,false]){
  const t=main.lit(state)
  for(let i=0;i<8;i++){t.custom_step(.125);states.push(main.get_node('Lamp').visible)}
  t.kill()
}
writeFileSync(out+'.lamps',JSON.stringify(states)+'\n')
const curves=[]
for(let kind=0;kind<12;kind++)for(let ease=0;ease<4;ease++){
  const sample=[]
  const tween=main.create_tween().set_trans(kind).set_ease(ease)
  tween.pause()
  tween.tween_method(value=>sample.push(value),0,1,1)
  for(let i=1;i<=16;i++)tween.custom_step(1/16)
  tween.kill()
  assert.equal(sample.length,16)
  curves.push(sample)
}
writeFileSync(out+'.curves',JSON.stringify(curves)+'\n')
const watcher=tree.singleton('Watch')
const alive=n=>watcher.valid(n)
let events=[],slice=0,fixed=0
const rows=[]
main.marker.connect(label=>{
  if(label==='sampled')events.push([label,main.value,main.point.x,main.point.y,main.tint.r,main.tint.g,main.tint.b,main.tint.a])
  else events.push([label])
})
for(const node of [branch,leaf]){
  node.touched.connect(event=>events.push([node.name,event]))
  node.tree_exiting.connect(()=>events.push([node.name,'tree_exiting']))
  node.tree_exited.connect(()=>events.push([node.name,'tree_exited']))
}
main.tree_exiting.connect(()=>events.push(['runner','tree_exiting']))
main.tree_exited.connect(()=>events.push(['runner','tree_exited']))
tree.scene_changed.connect(()=>events.push(['current',tree.current_scene.name,alive(main)]))
tree.physics_frame.connect(()=>fixed++)
tree.process_frame.connect(()=>{
  slice++
  const row={slice,steps:fixed,delta:tree.processDelta,events,main:alive(main),branch:alive(branch),leaf:alive(leaf),
    current:tree.current_scene?.name??'',paused:tree.is_paused()}
  fixed=0;events=[]
  if(row.main){
    row.calls=main.calls
    row.resumed=main.resumed
    row.tween=[main.value,main.iterations,main.point.x,main.point.y,main.tint.r,main.tint.a]
    row.process=['.','Group','PauseOnly','Active','Never'].map(path=>main.get_node(path).can_process())
    if(row.leaf){
      row.process.push(leaf.can_process())
      row.child_calls=[branch.calls,leaf.calls]
    }
    if(main.idle)row.clocks=[main.idle.time_left,main.physics.time_left,main.exempt.time_left,main.scaled.get_time_left()]
  }
  rows.push(row)
  switch(slice){
    case 1:main.schedule();break
    case 2:main.pause_world(true);break
    case 3:branch.process_mode=3;break
    case 4:main.pause_world(false);break
    case 6:main.measure();break
    case 7:branch.pending();leaf.pending();branch.queue_free();branch.queue_free();break
    case 11:main.transition();break
    case 13:tree.unload_current_scene();break
  }
})
for(const [steps,delta] of cadence){
  for(let i=0;i<steps;i++)tree.physicsStep(delta)
  tree.process(delta)
}
writeFileSync(out,JSON.stringify(rows,null,2)+'\n')
assert.equal(tree.current_scene,null)
assert.equal(tree.singleton('Watch'),watcher)
assert.ok(alive(watcher))
const changes=tree.change_scene_to_node(watcher)
assert.equal(changes,3)
assert.throws(()=>tree.create_timer(Number.NaN),RangeError)
assert.throws(()=>{watcher.process_mode=7},RangeError)
let fires=0
const timer=tree.create_timer(1)
timer.timeout.connect(()=>{fires++;timer.time_left=0})
tree.process(.5)
assert.equal(timer.time_left,.5)
tree.process(.5)
tree.process(.5)
assert.equal(fires,1)
let awake=0
tree.paused=true
const exempt=tree.create_timer(.125,true,true,true)
exempt.timeout.connect(()=>awake++)
tree.physicsStep(.125)
assert.equal(awake,1)
tree.paused=false
