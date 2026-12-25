import test from 'node:test'
import assert from 'node:assert/strict'
import * as gd from '@gdmini/engine2d'
import {clock,intervalSeconds} from '../hosts/canvas.mjs'

test('RAF timestamps keep exact refresh periods without flattening real jitter',()=>{
  for(const fps of [24,30,60,90,120,144]){
    const host=new gd.Simulation(new gd.Node()),exact=new gd.Simulation(new gd.Node())
    let prev=30127.85
    for(let i=1;i<=900;i++){
      const now=30127.85+i*1000/fps
      const dt=intervalSeconds(prev,now)
      assert.equal(dt,1/fps)
      host.frame(dt);exact.frame(1/fps)
      assert.equal(host.tree.ticks,exact.tree.ticks)
      prev=now
    }
  }
  for(const ms of [16.65,16.673,1000/59.94,200,600])assert.equal(intervalSeconds(0,ms),ms/1000)
  const steps=[]
  let step
  const pause=clock(cb=>{step=cb},dt=>steps.push(dt))
  step(80);step(120);pause(true);step(150);pause(false);step(5000);step(5010)
  assert.deepEqual(steps,[0,0.04,0,0.01])
})
test('single precision vectors round per operation, with independent scalar precision',()=>{
  let point=new gd.Vector2(0,2**24)
  const step=new gd.Vector2(0.1,1)
  const copy=point
  for(let i=0;i<60;i++)point=point.plus(step)
  assert.equal(point.x,5.999996662139893)
  assert.equal(point.y,2**24)
  assert.equal(copy.x,0)
  assert.equal(step.x,0.10000000149011612)
  assert.equal(new gd.Vector2(0,0).normalized().length(),0)
  assert.throws(()=>gd.safeInteger(2**53),RangeError)
})

test('a long frame has a bounded catch-up and does not retain a backlog',()=>{
  const game=new gd.Simulation(new gd.Node())
  game.frame(1)
  assert.equal(game.tree.ticks,8)
  game.frame(1/60)
  assert(game.tree.ticks<11)
})

test('exit order, re-entry and request_ready only affect the requested node',()=>{
  const log=[]
  class Unit extends gd.Node {
    _enter_tree(){log.push('+'+this.name)}
    _ready(){log.push('!'+this.name)}
    _exit_tree(){assert(this.is_inside_tree());log.push('-'+this.name)}
  }
  const root=new Unit(),a=new Unit(),b=new Unit()
  root.name='Root';a.name='A';b.name='B'
  root.add_child(a);a.add_child(b)
  a.tree_exited.connect(()=>{assert(!a.is_inside_tree());log.push('exited')})
  const t=new gd.SceneTree()
  t.mount(root);root.remove_child(a)
  assert.equal(a.get_parent(),null);assert.equal(b.get_parent(),a)
  root.add_child(a);root.remove_child(a)
  a.request_ready();root.add_child(a)
  assert.deepEqual(log,['+Root','+A','+B','!B','!A','!Root','-B','-A','exited','+A','+B','-B','-A','exited','+A','+B','!A'])
})

test('queued deletion follows recursive deferred callbacks and disconnects receivers',()=>{
  const seen=[]
  class Child extends gd.Node {
    _physics_process(){this.queue_free();this.queue_free();this.call_deferred('first',4);seen.push('queued')}
    first(n){seen.push(n);this.call_deferred('last')}
    last(){seen.push('last')}
    _exit_tree(){seen.push('exit')}
  }
  const t=new gd.SceneTree(), root=new gd.Node(), c=new Child()
  root.add_child(c);t.mount(root)
  const bound=gd.methodCallable(c,'first')
  root.ready.connect(bound)
  t.physicsStep()
  root.ready.emit()
  assert(!root.ready.is_connected(bound))
  assert.deepEqual(seen,['queued',4,'last','exit'])
  assert.equal(root.get_child_count(),0)
  assert.throws(()=>root.add_child(c))
})

test('all one-shot connections are removed before a nested emit',()=>{
  const out=[],s=new gd.Signal()
  s.connect(n=>{out.push(n);if(n===1)s.emit(2)})
  s.connect(n=>out.push(n+10),4)
  s.emit(1);s.emit(3)
  assert.deepEqual(out,[1,2,11,3])
})

test('a reattached node waits for the next phase, a queued node finishes its current one',()=>{
  const seen=[]
  class Parent extends gd.Node {
    _physics_process(){
      if(!seen.length){this.remove_child(b);this.add_child(b);a.queue_free()}
    }
  }
  class Unit extends gd.Node {_physics_process(){seen.push(this.name)}}
  const p=new Parent(),a=new Unit(),b=new Unit()
  a.name='A';b.name='B';p.add_child(a);p.add_child(b)
  const s=new gd.Simulation(p)
  s.tree.physicsStep();assert.deepEqual(seen,['A'])
  s.tree.physicsStep();assert.deepEqual(seen,['A','B'])
})

test('the first 30 and 120 fps frames follow 4.8 timer synchronization',()=>{
  class Counter extends gd.Node { d=[];_process(dt){this.d.push(dt)} }
  for(const [fps,steps] of [[30,[1,3,5,7,9,11]],[120,[1,1,2,2,3,3]]]){
    const n=new Counter(),s=new gd.Simulation(n)
    s.frame(0)
    assert.deepEqual(n.d,[])
    assert.deepEqual(steps.map(()=>{s.frame(1/fps);return s.tree.ticks}),steps)
    assert.equal(n.d.length,6)
  }
})

test('a timer enabled mid-phase starts on the next eligible iteration',()=>{
  const clock=new gd.Timer()
  clock.wait_time=0.032;clock.process_callback=0;clock.one_shot=true
  class Host extends gd.Node {_physics_process(){if(this.get_tree().ticks===1)clock.start()}}
  const p=new Host();p.add_child(clock)
  const t=new gd.SceneTree(),out=[];clock.timeout.connect(()=>out.push(t.ticks));t.mount(p)
  for(let i=0;i<4;i++)t.physicsStep()
  assert.deepEqual(out,[3])
})
