import test from 'node:test'
import assert from 'node:assert/strict'
import {Node,Node2D,CharacterBody2D,SceneTree,Vector2,Signal,Timer,EmptySpace2D,Polygon2D,Color,InputState,Game,instantiate} from '@gdmini/engine2d'

test('game code can extend public types without a compiler or platform',()=>{
  class Cursor extends CharacterBody2D {
    _physics_process(){ this.velocity=new Vector2(75, -15); this.move_and_slide() }
  }
  // Stock 4.8 normalizes and reprojects grounded travel on the first
  // step, even without contacts. Floating travel uses the direct delta.
  for(const [mode,x,y] of [[0,74.99999237060547,-15.000005722045898],[1,75,-15.000006675720215]]){
    const tree=new SceneTree(50,{motion:new EmptySpace2D()})
    const cursor=new Cursor()
    if(mode===1)cursor.motion_mode=mode
    tree.mount(cursor)
    for(let i=0;i<50;i++)tree.physicsStep()
    assert.equal(cursor.motion_mode,mode)
    assert.equal(cursor.position.x,x)
    assert.equal(cursor.position.y,y)
    assert.throws(()=>cursor.move_and_slide(),/physics/)
  }
})
test('missing physics service cannot silently substitute movement',()=>{
  class Body extends CharacterBody2D {_physics_process(){this.move_and_slide()}}
  const tree=new SceneTree()
  tree.mount(new Body())
  assert.throws(()=>tree.physicsStep(), /motion/)
})
test('engine lifecycle, exported values, child-before-parent readiness, deferred removal',()=>{
  const trace=[]
  class Stage extends Node {
    _enter_tree(){trace.push('+'+this.name)}
    _ready(){trace.push(this.name + this.n)}
    _exit_tree(){trace.push('-'+this.name)}
    _physics_process(){if(this.name==='Kid'){this.queue_free(); trace.push(this.is_queued_for_deletion())}}
  }
  const scene={nodes:[{name:'Root',path:'.',type:'Node',props:[['n',0]],script:'a'},{name:'Kid',path:'./Kid',type:'Node',props:[['n',7]],script:'a'}],connections:[]}
  const tree=new SceneTree()
  const root=instantiate(scene,{Node},{a:Stage})
  tree.mount(root)
  assert.equal(root.get_node('Kid').get_parent(),root)
  tree.physicsStep()
  assert.deepEqual(trace,['+Root','+Kid','Kid7','Root0',true,'-Kid'])
  assert.equal(root.get_child_count(),0)
  assert.throws(()=>root.add_child(root),/cycle/)
})
test('no global state among two engines, synchronous signals and timer',()=>{
  const a=new InputState(),b=new InputState()
  a.set('fire',true)
  assert.ok(a.is_action_pressed('fire')&&!b.is_action_pressed('fire'))
  const s=new Signal(),events=[]
  s.connect(x=>events.push(x));s.connect(x=>events.push(x+1));s.emit(3)
  assert.deepEqual(events,[3,4])
  const t=new Timer()
  t.one_shot=true;t.autostart=true;t.wait_time=0.015
  t.timeout.connect(()=>events.push(7))
  const tree=new SceneTree()
  tree.mount(t);tree.process(0.01);tree.process(0.01);tree.process(1)
  assert.deepEqual(events,[3,4,7]);assert.ok(t.is_stopped())
})
test('renderer sees inherited transforms and stable command order; simulation independent of drawings',()=>{
  const p=new Node2D(),child=new Polygon2D()
  p.position=new Vector2(12,15)
  child.position=new Vector2(3,-5)
  child.polygon=[new Vector2(),new Vector2(0,1),new Vector2(1,1)]
  child.color=new Color(1,0,0)
  p.add_child(child)
  const game=new Game(p,60)
  const cmd=game.frame(1/30)
  assert.equal(game.tree.ticks,1) // 4.8 MainTimerSync starts 30 Hz with a single tick
  assert.equal(cmd.length,1);assert.deepEqual(cmd[0].transform.slice(4),[15,10])
  p.visible=false
  assert.deepEqual(game.frame(0),[])
})


test('world motion under a rotated scaled parent uses its inverse',()=>{
  class Walker extends CharacterBody2D {_physics_process(){this.velocity=new Vector2(60,0);this.move_and_slide()}}
  const parent=new Node2D(),kid=new Walker();parent.rotation=Math.PI/2;parent.scale=new Vector2(2,3)
  parent.add_child(kid);const g=new Game(parent,60,{motion:new EmptySpace2D()})
  g.tree.physicsStep()
  assert.ok(Math.abs(kid.position.y+1/3)<0.00001)
  assert.ok(Math.abs(kid.global_position.x-1)<0.00001)
})
test('standalone JS consumer responds to input and a signal',async()=>{
  const {createGame}=await import('../examples/handwritten.mjs')
  const {InputEventScreenTouch}=await import('@gdmini/engine2d')
  const game=createGame(),body=game.tree.root
  let count=0;body.reached.connect(()=>count++)
  game.tree.inputEvent(new InputEventScreenTouch(new Vector2(120,110),0,true))
  for(let i=0;i<30;i++)game.tree.physicsStep()
  assert.equal(count,1);assert.equal(body.position.x,120)
  assert.equal(game.frame(0)[0].color.r,1)
})
test('shape contacts are rejected, never assimilated to a free step',()=>{
  class Body extends CharacterBody2D {_physics_process(){this.move_and_slide()}}
  const tree=new SceneTree(60,{motion:{testMotion(){return {travel:new Vector2(2,3),collided:true}}}})
  tree.mount(new Body());assert.throws(()=>tree.physicsStep(),/contacts/)
})
test('identical seed state is independent across instances',()=>{
  const t={nodes:[{name:'A',type:'Node',path:'.',props:[]}],connections:[]}
  const a=instantiate(t,{Node},{}),b=instantiate(t,{Node},{})
  assert.notEqual(a,b);a.name='other';assert.equal(b.name,'A')
})

