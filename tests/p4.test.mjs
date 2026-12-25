import test from 'node:test'
import assert from 'node:assert/strict'
import {Area2D,CollisionShape2D,RectangleShape2D,Node2D,Vector2,SceneTree,Game,
  ActionState,InputMap,RandomStream,Color,Sprite2D,ColorRect} from '@gdmini/engine2d'

function shape(parent,w=20,h=20,x=0) {
  const node=new CollisionShape2D()
  node.position=new Vector2(x,0)
  const box=new RectangleShape2D()
  box.size=new Vector2(w,h)
  node.shape=box
  parent.add_child(node)
  return node
}
function pair(x=20){
  const tree=new SceneTree(), root=new Node2D(), a=new Area2D(), b=new Area2D(), log=[]
  root.add_child(a); root.add_child(b);a.name='Gate';b.name='Visitor'
  const left=shape(a),right=shape(b)
  b.position=new Vector2(x,0)
  for(const node of [a,b]){
    for(const [s,verb] of [[node.area_entered,'+'],[node.area_exited,'-']]){
      s.connect(other=>{
        assert.equal(other,node===a?b:a)
        assert.equal(node.overlaps_area(other),verb==='+')
        log.push(node.name[0]+verb+tree.ticks)
      })
    }
  }
  tree.mount(root)
  return {tree,root,a,b,left,right,log,advance:(n=1)=>{while(n-->0)tree.physicsStep()}}
}

test('stock 4.8 rectangle edge is inclusive and flushes before next physics_frame, independent of process',()=>{
  const {tree,a,b,advance,log}=pair()
  tree.physics_frame.connect(()=>log.push('step'+tree.ticks))
  advance()
  assert.equal(a.has_overlapping_areas(),false)
  b.position=new Vector2(20.01,0)
  tree.process(.032)
  advance()
  assert.deepEqual(a.get_overlapping_areas(),[b])
  a.get_overlapping_areas().pop()
  assert.equal(a.has_overlapping_areas(),true)
  advance()
  assert.deepEqual(log,['step1','G+1','V+1','step2','G-2','V-2','step3'])
})
test('masks are directional, 32-bit and independent of rendering visibility',()=>{
  const {a,b,advance,log}=pair(0)
  a.hide();a.collision_mask=0;b.collision_layer=0x80000000
  advance(2)
  assert.deepEqual(log,['V+1'])
  a.set_collision_mask_value(32,true)
  assert.equal(a.get_collision_mask_value(32),true)
  assert.equal(b.get_collision_layer_value(32),true)
  advance(2)
  b.set_collision_layer_value(32,false); advance(2)
  assert.deepEqual(log,['V+1','G+3','G-5'])
  assert.throws(()=>a.set_collision_layer_value(0,true),RangeError)
  assert.throws(()=>b.get_collision_mask_value(33),RangeError)
  const f=pair(0)
  f.b.monitorable=false
  f.advance(2)
  assert.deepEqual(f.log,['V+1'])
})
test('coalesce shape pairs and clear only affected contacts on disable, stop monitoring, detach or free',()=>{
  const {root,a,b,left,advance,log}=pair(0)
  const second=shape(a,12,5,2)
  advance(2)
  second.disabled=true;advance(2)
  assert.deepEqual(log,['G+1','V+1'])
  left.disabled=true;advance(2)
  assert.deepEqual(log.slice(-2),['G-5','V-5'])
  second.disabled=false;advance(2)
  a.monitoring=false
  assert.deepEqual(log.slice(-3),['G+7','V+7','G-8'])
  assert.equal(b.overlaps_area(a),true)
  a.monitoring=true;advance(2)
  root.remove_child(b)
  assert.equal(a.has_overlapping_areas(),false)
  assert.equal(b.has_overlapping_areas(),false)
  root.add_child(b);advance(2)
  b.queue_free(); advance(2)
  assert.equal(a.has_overlapping_areas(),false)
  assert.equal(log.filter(x=>x.startsWith('G+')).length,4)
  assert.equal(log.filter(x=>x.startsWith('G-')).length,4)
})
test('signal is a physics snapshot, not a second hit test after a script changes the transform',()=>{
  const {a,b,log,advance}=pair(0)
  a.area_entered.connect(other=>{other.position=new Vector2(-60,0)})
  advance(3)
  assert.deepEqual(log,['G+1','V+1','G-2','V-2'])
  const c=pair(0)
  c.advance()
  c.root.remove_child(c.b)
  c.advance()
  assert.deepEqual(c.log,[])
})
test('rectangle SAT uses physics world transforms and shape offsets, not sprite or camera bounds',()=>{
  const {a,b,left,right,log,advance}=pair(0)
  left.shape.size=new Vector2(80,2)
  right.shape.size=new Vector2(2,2)
  a.rotation=Math.PI/4
  b.position=new Vector2(15,-15)
  advance(2)
  assert.deepEqual(log,[])
  right.position=new Vector2(0,30)
  advance(2)
  assert.deepEqual(log,['G+3','V+3'])
  a.scale=new Vector2(-.3,1)
  advance(2)
  assert.deepEqual(log.slice(-2),['G-5','V-5'])
  assert.throws(()=>{left.shape.size=new Vector2(-3,3)},RangeError)
})
test('parallel SceneTrees do not share contacts or pending events',()=>{
  const f=pair(),g=pair()
  f.advance(2)
  assert.deepEqual(g.log,[])
  g.advance(3)
  assert.deepEqual(g.a.get_overlapping_areas(),[g.b])
  assert.deepEqual(f.a.get_overlapping_areas(),[f.b])
})
test('joypad motion and D-pad retain device, sign, deadzone and independent sources',()=>{
  const input=new ActionState(new InputMap({
    north:{deadzone:.2,events:[{kind:'axis',axis:1,device:0,direction:-1},{kind:'key',physical:87}]},
    south:{deadzone:.2,events:[{kind:'axis',axis:1,device:0,direction:1}]},
    other:{deadzone:1,events:[{kind:'axis',axis:1,device:1,direction:-1},{kind:'pad',button:12,device:1}]}
  }))
  input.joyMotion(0,1,-.1)
  assert.equal(input.get_action_strength('north'),0)
  input.joyMotion(0,1,-.6)
  assert.equal(input.get_action_strength('north'),Math.fround(Math.fround(Math.fround(.6)-Math.fround(.2))/Math.fround(.8)))
  assert.equal(input.get_action_strength('south'),0)
  assert.equal(input.get_action_strength('other'),0)
  input.key(87,0,true)
  assert.equal(input.get_action_strength('north'),1)
  input.joyMotion(0,1,1)
  input.key(87,0,false)
  assert.equal(input.get_axis('north','south'),1)
  input.joyMotion(1,1,-1)
  input.joyButton(1,12,true)
  input.joyMotion(1,1,0)
  assert.equal(input.get_action_strength('other'),1)
  input.joyDisconnect(1)
  assert.equal(input.get_action_strength('other'),0)
  assert.equal(input.get_action_strength('south'),1)
  assert.throws(()=>input.joyMotion(0,1,NaN),RangeError)
})
test('seeded randf matches Godot 4.8 and streams do not perturb one another',()=>{
  const values=[.0138160288333893,.2838666439056397,.9374118447303772,.0832431614398956,.3351287245750427].map(Math.fround)
  const a=new RandomStream(101),b=new RandomStream(101)
  for(const v of values){assert.equal(a.randf(),v);assert.equal(b.randf(),v)}
  b.seed(101)
  assert.equal(b.randf(),values[0])
  assert.throws(()=>b.seed(2**54),RangeError)
})

import {Viewport2D,ViewportMapping,scriptReceiver,arraySize,stringLower,clamp} from '@gdmini/engine2d'
import {zoneInput} from '../hosts/zones.mjs'
import {pollGamepads} from '../hosts/gamepads.mjs'
import {tintCache} from '../hosts/tint.mjs'

test('external action zones respect half-open boundaries, sliding, multiple fingers and keyboard',()=>{
  const input=new ActionState(new InputMap({a:{events:[{kind:'key',physical:65}]},b:{events:[]}}))
  const zones=zoneInput([{rect:[0,0,.5,1],action:'a'},{rect:[.5,0,.5,1],action:'b'}],input)
  const value=()=>[input.get_action_strength('a'),input.get_action_strength('b')]
  zones.update(3,.1,.3);assert.deepEqual(value(),[0,0])
  zones.update(3,0,0,true);zones.update(5,.4,.5,true)
  zones.update(3,.5,.5)
  assert.deepEqual(value(),[1,1])
  zones.end(5)
  assert.deepEqual(value(),[0,1])
  zones.update(3,1,.8)
  assert.deepEqual(value(),[0,0])
  input.key(65,65,true)
  zones.update(7,.4,.3,true);zones.update(8,.6,.4,true);zones.cancel()
  assert.deepEqual(value(),[1,0])
  input.key(65,65,false)
  assert.deepEqual(value(),[0,0])
})
test('standard gamepad host translates shoulders, D-pad and trigger then clears disconnected devices',()=>{
  const input=new ActionState(new InputMap({up:{events:[{kind:'pad',device:1,button:11}]},
    shoulder:{events:[{kind:'pad',device:-1,button:9}]},throttle:{deadzone:0,events:[{kind:'axis',device:1,axis:4,direction:1}]}}))
  const poll=pollGamepads(input),pad={index:1,connected:true,mapping:'standard',axes:[0,0,0,0],
    buttons:Array.from({length:17},(_,i)=>({pressed:i===12||i===4,value:i===6?.75:0}))}
  poll([null,pad])
  for(const action of ['up','shoulder'])assert(input.is_action_pressed(action))
  assert.equal(input.get_action_strength('throttle'),.75)
  poll([null,{...pad,mapping:''}])
  for(const action of ['up','shoulder','throttle'])assert(!input.is_action_pressed(action))
})
test('PCG32 limb arithmetic agrees with a 64 bit reference through signed seeds, carry and wrap',()=>{
  const mask=(1n<<64n)-1n,inc=1442695040888963407n*2n+1n
  const step=state=>(state*6364136223846793005n+inc)&mask
  for(const seed of [0,101,-50,0xffffffff,0x100000000,Number.MIN_SAFE_INTEGER,Number.MAX_SAFE_INTEGER]){
    let state=step((inc+BigInt(seed))&mask)
    const stream=new RandomStream(seed)
    for(let i=0;i<4096;i++){
      const shift=Number(state>>59n),x=Number((((state>>18n)^state)>>27n)&0xffffffffn)
      assert.equal(stream.randf(),Math.fround(((x>>>shift)|(x<<(-shift&31)))>>>0)/2**32)
      state=step(state)
    }
  }
})
test('bound receiver accepts reachable derived scripts, refuses unrelated and disposed instances',()=>{
  class Message extends Area2D {value=4}
  class Child extends Message {}
  const n=new Child()
  assert.equal(scriptReceiver(n,[Message],'value').value,4)
  assert.throws(()=>scriptReceiver(new Area2D(),[Message],'value'),TypeError)
  const g=new Game(n)
  n.queue_free();g.frame(.02)
  assert.throws(()=>scriptReceiver(n,[Message],'value'),TypeError)
  assert.equal(stringLower('GaTeΕΣ'),'gateεσ')
  assert.equal(arraySize([1,2,3]),3)
  assert.equal(clamp(4,8,16),8)
})

test('integer expand computes logical size before whole-number scaling and maps input back',()=>{
  const wide=new ViewportMapping(640,400,1920,1080,'expand',true)
  assert.deepEqual([wide.width,wide.height],[711,400])
  assert.deepEqual(wide.matrix,[2,0,0,2,249,140])
  const tall=new ViewportMapping(640,400,1280,1001,'expand',true)
  assert.deepEqual([tall.width,tall.height],[640,500])
  assert.deepEqual(tall.matrix,[2,0,0,2,0,1])
  const small=new ViewportMapping(640,400,320,200,'expand',true)
  assert.equal(small.matrix[0],1)
  const p=new Vector2(244.25,155)
  for(const m of [wide,tall,small,new ViewportMapping(640,400,1400,720,'expand')])
    assert.deepEqual(m.toViewport(m.toPixels(p)),p)
})
test('local pixel snapping and inherited modulation affect only draw commands',()=>{
  const root=new Node2D(),gate=new Area2D(),token=new Area2D(),s=new Sprite2D(),paint=new ColorRect()
  gate.modulate=new Color(.5,.75,1,.75);gate.self_modulate=new Color(0,0,0,0)
  s.texture={width:5,height:7,asset:'sample'}
  s.self_modulate=new Color(.5,.5,.5,.5)
  paint.size=new Vector2(8,10);paint.color=new Color(1,1,1,1)
  root.position=new Vector2(.49,.49)
  gate.position=new Vector2(20.49,.6)
  token.position=new Vector2(40.5,.6)
  gate.add_child(s);gate.add_child(paint);root.add_child(gate);root.add_child(token)
  shape(gate);shape(token)
  const g=new Game(root,60,{viewport:new Viewport2D(640,400,'nearest',true)})
  const [image,fill]=g.frame(2/60)
  assert.deepEqual(image.transform.slice(4),[20,1])
  assert.deepEqual(image.offset,new Vector2(-2,-3))
  assert.deepEqual(image.tint,new Color(.25,.375,.5,.375))
  assert.deepEqual(fill.color,new Color(.5,.75,1,.75))
  assert.equal(gate.overlaps_area(token),false)
  assert.equal(gate.position.x,Math.fround(20.49))
  g.viewport.resize(711,400)
  assert.deepEqual(gate.get_viewport_rect().size,new Vector2(711,400))
})
test('tinted pixel cache keeps source alpha, separates colors and evicts stale variants',()=>{
  const source={width:1,height:1}
  let reads=0
  const cache=tintCache(()=>{
    const out={getContext(){return {drawImage(){},getImageData(){reads++;return {data:new Uint8ClampedArray([200,180,20,70])}},
      putImageData(image){out.bytes=Array.from(image.data)}}}}
    return out
  })
  assert.equal(cache('x',source,new Color(1,1,1,.75)),source)
  const c=cache('x',source,new Color(.75,.5,1,1))
  assert.deepEqual(c.bytes,[150,90,20,70])
  assert.equal(cache('x',source,new Color(.75,.5,1,.75)),c)
  assert.equal(reads,1)
  for(let i=0;i<33;i++)cache('x',source,new Color(i/33,1,1))
  assert.notEqual(cache('x',source,new Color(.75,.5,1)),c)
})
