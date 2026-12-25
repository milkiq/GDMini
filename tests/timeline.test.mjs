import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationPlayer,Animation,AnimationLibrary,Node2D,Node,SceneTree,Color,Vector2,Game,TweenSystem,methodCallable} from '@gdmini/engine2d'

function actor(animated=false){
  const root=new Node2D();root.name='Stage'
  const child=new Node2D();child.name='Moving';root.add_child(child)
  let player
  if(animated){
    const track={path:'Moving:position:x',interpolation:1,update:0,times:[0,.5],values:[0,100],transitions:[1,1]}
    const library=new AnimationLibrary('book',[
      ['line',new Animation('line',.5,0,[track])],
      ['repeat',new Animation('repeat',.5,1,[track])],
      ['turn',new Animation('turn',.5,2,[track])]
    ])
    player=new AnimationPlayer([['',library]])
    player.name='Clock';root.add_child(player)
  }
  const tree=new SceneTree(8,{tweens:new TweenSystem()})
  tree.mount(root)
  return {root,child,tree,player}
}

test('a node can enqueue a tween in its process phase, but a nested tween waits until the next visit',()=>{
  const {root,tree}=actor(),events=[]
  root.set_process(true)
  root._process=()=>{
    events.push('process');root.set_process(false)
    tree.defer(()=>events.push('defer'))
    root.create_tween().tween_callback(()=>{
      events.push('callback')
      tree.create_tween().tween_callback(()=>events.push('nested'))
    })
  }
  tree.process(.2)
  assert.deepEqual(events,['process','defer','callback'])
  tree.process(.3)
  assert.deepEqual(events,['process','defer','callback','nested'])
})

test('idle, manual and physics processing have separate lifetimes and exact loop boundaries',()=>{
  const {tree,child,player}=actor(true)
  const animation=player.get_animation('line')
  assert.equal(animation,player.get_animation_library('').get_animation('line'))
  assert.equal(animation.get_length(),.5)
  child.position=new Vector2(-5,44)
  player.play('line')
  assert.equal(child.position.x,-5)
  tree.physicsStep();assert.equal(child.position.x,-5)
  tree.process(.125);assert.deepEqual(child.position,new Vector2(25,44))
  player.callback_mode_process=0
  tree.process(1);assert.equal(child.position.x,25)
  tree.physicsStep();assert.equal(child.position.x,50)
  player.callback_mode_process=2
  tree.process(1);tree.physicsStep();assert.equal(child.position.x,50)
  player.advance(.25);assert.equal(child.position.x,100);assert.equal(player.is_playing(),false)
  player.play('repeat');player.advance(.5)
  assert.equal(child.position.x,0)
  player.play('turn');player.advance(.625)
  assert.equal(child.position.x,75)
  assert.equal(player.get_playing_speed(),-1)
  player.advance(.25)
  assert.equal(child.position.x,25)
})

test('tween completion, removal and delayed destruction follow the bound node',()=>{
  const {tree,root,child}=actor()
  const motion=child.create_tween().set_process_mode(0)
  const log=[]
  motion.finished.connect(()=>log.push([motion.is_valid(),motion.is_running()]))
  motion.tween_property(child,'position:y',8,.25)
  tree.process(1)
  assert.equal(child.position.y,0)
  tree.physicsStep();assert.equal(child.position.y,4)
  root.remove_child(child)
  tree.physicsStep();assert.equal(child.position.y,4)
  root.add_child(child);tree.physicsStep()
  assert.equal(child.position.y,8)
  assert.deepEqual(log,[[true,false]])
  tree.process(1);assert.equal(motion.is_valid(),true)
  tree.physicsStep();assert.equal(motion.is_valid(),false)
  const other=child.create_tween()
  other.tween_interval(10)
  child.queue_free()
  tree.process(.25);tree.process(.25)
  assert.equal(other.is_valid(),false)
  assert.equal(other.is_running(),false)
})

test('parallel delays and lazy starts use the property value at activation',()=>{
  const {child,tree}=actor()
  const tween=tree.create_tween().set_parallel()
  const marks=[]
  tween.tween_property(child,'position:x',100,1).set_delay(.25)
  tween.tween_property(child,'position:y',20,.25)
  tween.chain().tween_callback(()=>marks.push(child.position))
  tree.process(.125);child.position=new Vector2(10,child.position.y)
  tree.process(.125)
  assert.deepEqual(child.position,new Vector2(10,20))
  tree.process(.5);assert.deepEqual(child.position,new Vector2(55,20))
  tween.pause();tree.process(.5);assert.equal(child.position.x,55)
  tween.play();tree.process(.6)
  assert.deepEqual(marks,[new Vector2(100,20)])
  assert.equal(tween.get_loops_left(),0)
})

test('a callback may kill its own sequence and a finished listener may replace the active animation',()=>{
  const {child,player,tree}=actor(true)
  const t=child.create_tween(),calls=[]
  t.tween_callback(()=>{calls.push('first');t.kill()})
  t.tween_callback(()=>calls.push('wrong'))
  player.animation_finished.connect(()=>player.play('repeat'))
  player.play('line')
  tree.process(.5)
  assert.deepEqual(calls,['first'])
  assert.equal(t.is_valid(),false)
  assert.equal(player.current_animation,'repeat')
  tree.process(.125)
  assert.equal(child.position.x,25)
})

test('relative tweens, value component writes and stop/play do not mutate existing value objects',()=>{
  const {child,tree}=actor()
  const original=child.modulate
  const change=child.create_tween()
  change.tween_property(child,'modulate:a',-.5,.25).as_relative()
  tree.process(.25)
  assert.equal(original.a,1);assert.equal(child.modulate.a,.5)
  const t=child.create_tween()
  t.tween_property(child,'position',new Vector2(8,16),.25).from_current()
  tree.process(.125);t.stop();assert.equal(t.get_total_elapsed_time(),0)
  t.play();tree.process(.125)
  assert.deepEqual(child.position,new Vector2(4,8))
  t.kill()
  assert.throws(()=>t.play(),/invalid/)
})

test('invalid property paths, types, interpolation modes, unbound schedulers and endless zero time fail visibly',()=>{
  const {tree,child}=actor()
  const t=child.create_tween()
  for(const name of ['constructor','__proto__','position:x:x','position:r','_ready','absent'])
    assert.throws(()=>t.tween_property(child,name,25,.5))
  assert.throws(()=>t.tween_property(child,'position',new Color(),.125))
  assert.equal(t.set_trans(8),t)
  assert.throws(()=>t.set_trans(12))
  assert.throws(()=>t.set_ease(4))
  assert.throws(()=>t.set_speed_scale(NaN))
  const game=new Game(new Node())
  assert.throws(()=>game.tree.create_tween(),/not installed/)
  t.set_loops().tween_interval(0)
  assert.throws(()=>tree.process(.125),/Infinite/)
})

test('a callback receiver destroyed before its scheduled step is never invoked',()=>{
  const {root,tree,child}=actor()
  let count=0
  child.fire=()=>count++
  const t=root.create_tween()
  t.tween_callback(methodCallable(child,'fire')).set_delay(.25)
  child.queue_free()
  tree.process(.125);tree.process(.125)
  assert.equal(count,0)
})
