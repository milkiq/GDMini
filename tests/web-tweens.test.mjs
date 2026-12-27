import assert from 'node:assert/strict'
import test from 'node:test'
import {build} from 'esbuild'
import defines from '../build/defines.cjs'
import {TweenSystem, Tween, Tweener, AwaitTweener, SubtweenTweener, SceneTree, Node, Node2D,
  Vector2, Vector2i, Rect2, Rect2i, Vector3, Vector4, Color, Transform2D, Transform3D, Basis, Signal, markPacked, packedType,
  signalConnectionsList, methodCallable, CONNECT_DEFERRED} from '@gdmini/engine2d'

function scene(){
  const root=new Node2D(),tree=new SceneTree(8,{tweens:new TweenSystem()})
  tree.mount(root)
  return {tree,root}
}

test('await ignores old signals, consumes a received frame and releases subscriptions on removal',()=>{
  const {root,tree}=scene(),gate=new Signal(root),seen=[]
  const t=root.create_tween().set_loops(2)
  t.tween_interval(.125)
  const w=t.tween_await(gate)
  assert.ok(w instanceof AwaitTweener&&w instanceof Tweener)
  assert.equal(w.set_timeout(-1),w)
  assert.equal(signalConnectionsList(gate).length,1)
  w.finished.connect(()=>seen.push('done'))
  t.tween_callback(()=>seen.push('next'))
  gate.emit('early')
  tree.process(.25)
  assert.deepEqual(seen,[])
  gate.emit(123,'ignored',root)
  tree.process(.5)
  assert.deepEqual(seen,['done'])
  tree.process(.25)
  assert.deepEqual(seen,['done','next'])
  tree.process(.25)
  assert.deepEqual(seen,['done','next'])
  gate.emit()
  tree.process(.125)
  tree.process(.125)
  assert.deepEqual(seen,['done','next','done','next'])
  assert.equal(t.is_valid(),true)
  tree.process(.125)
  assert.equal(signalConnectionsList(gate).length,0)
  assert.deepEqual(tree.get_processed_tweens(),[])
})

test('timeout takes precedence over receipt, destroyed signals leave a full frame',()=>{
  const {root,tree}=scene(),src=new Node(),gate=new Signal(src)
  root.add_child(src)
  const t=root.create_tween()
  t.tween_await(gate).set_timeout(.25)
  t.tween_property(root,'position:x',8,.25)
  t.tween_await(gate)
  t.tween_property(root,'position:y',8,.25)
  tree.process(.125)
  gate.emit(1)
  tree.process(.25)
  assert.deepEqual(root.position,new Vector2(4,0))
  tree.process(.125)
  src.free()
  tree.process(.125)
  assert.deepEqual(root.position,new Vector2(8,4))
  tree.process(.125)
  assert.equal(t.get_loops_left(),0)
})

test('a killed child is skipped, a detached child never gets a second scheduler step',()=>{
  const {root,tree}=scene(),events=[]
  const parent=root.create_tween(),child=root.create_tween(),aborted=root.create_tween()
  const old=tree.get_processed_tweens()
  child.tween_interval(.25)
  child.finished.connect(()=>events.push('child'))
  aborted.tween_callback(()=>events.push('wrong'))
  const stopped=parent.tween_subtween(aborted)
  stopped.finished.connect(()=>events.push('skip'))
  aborted.kill()
  const sub=parent.tween_subtween(child)
  assert.ok(sub instanceof SubtweenTweener&&sub instanceof Tweener)
  assert.equal(sub.set_delay(.125),sub)
  sub.finished.connect(()=>events.push('sub'))
  parent.tween_callback(()=>events.push('tail'))
  assert.deepEqual(old,[parent,child,aborted])
  assert.deepEqual(tree.get_processed_tweens(),[parent])
  tree.process(.125)
  assert.deepEqual(events,['skip'])
  assert.equal(child.get_total_elapsed_time(),.125)
  tree.process(.125)
  assert.deepEqual(events,['skip','child'])
  tree.process(.125)
  assert.deepEqual(events,['skip','child','sub'])
  tree.process(.125)
  assert.deepEqual(events,['skip','child','sub','tail'])
  assert.equal(child.is_valid(),true)
  parent.kill()
  assert.equal(child.is_valid(),false)
  tree.process(.125)
  assert.deepEqual(tree.get_processed_tweens(),[])
})

test('subtweens added during scheduling are removed from the active iteration, cycles rejected',()=>{
  const {root,tree}=scene(),before=root.create_tween(),child=root.create_tween(),grand=root.create_tween()
  grand.tween_interval(.5)
  child.tween_subtween(grand)
  assert.throws(()=>grand.tween_subtween(child),/cyclic/)
  assert.throws(()=>child.tween_subtween(child),/cyclic/)
  let parent
  before.tween_callback(()=>{
    parent=root.create_tween()
    parent.tween_subtween(child)
  })
  tree.process(.125)
  assert.deepEqual(tree.get_processed_tweens(),[before,parent])
  assert.equal(grand.get_total_elapsed_time(),0)
  tree.process(.125)
  assert.equal(grand.get_total_elapsed_time(),.125)
  parent.kill()
  assert.equal(grand.is_valid(),false)
  assert.equal(child.is_valid(),false)
})

test('custom interpolation transforms eased progress including the final and zero-duration samples',()=>{
  const {root,tree}=scene(),samples=[],calls=[]
  const t=root.create_tween().set_trans(4).set_ease(0)
  const piece=t.tween_property(root,'position:x',8,1).set_custom_interpolator(x=>{samples.push(x);return x*.5})
  piece.finished.connect(()=>calls.push('deferred'),CONNECT_DEFERRED)
  t.tween_property(root,'position:y',6,0).set_custom_interpolator(x=>{samples.push(x);return 1.5})
  tree.process(.5)
  assert.equal(root.position.x,1)
  tree.process(.75)
  assert.deepEqual(root.position,new Vector2(4,9))
  assert.deepEqual(samples,[.25,1,1])
  assert.deepEqual(calls,['deferred'])
  const invalid=root.create_tween()
  invalid.tween_property(root,'position:y',0,.5).set_custom_interpolator(()=>null)
  assert.throws(()=>invalid.custom_step(.5),/float/)
  invalid.kill()
  const owner=new Node()
  owner.curve=()=>{throw Error('dead receiver')}
  root.add_child(owner)
  const fallback=root.create_tween()
  fallback.tween_property(root,'position:x',10,.5).set_custom_interpolator(methodCallable(owner,'curve'))
  owner.free()
  tree.process(.25)
  assert.equal(root.position.x,7)
})

test('nested properties are written through setters and rebound after an intermediate object changes',()=>{
  const {root,tree}=scene()
  const first=new Node(),last=new Node()
  root.settings=first
  first.rect=new Rect2(new Vector2(2,3),new Vector2(10,20))
  last.rect=new Rect2(new Vector2(5,6),new Vector2(3,4))
  const original=first.rect
  const t=root.create_tween().set_parallel()
  t.tween_property(root,'settings:rect:size:x',20,1)
  t.tween_property(root,'settings:rect:end:y',27,1)
  tree.process(.5)
  assert.deepEqual(first.rect.size,new Vector2(15,22))
  root.settings=last
  tree.process(.5)
  assert.deepEqual(original.size,new Vector2(10,20))
  assert.deepEqual(first.rect.size,new Vector2(15,22))
  assert.deepEqual(last.rect.size,new Vector2(20,21))
  const bad=root.create_tween()
  for(const key of ['settings:rect:size:y:z','settings:rect:constructor','__proto__','prototype','get_tree',
      'settings:rect:position:toString','position:__proto__','position:0','position:$hidden','settings:constructor:x'])
    assert.throws(()=>bad.tween_property(root,key,5,.5))
  assert.throws(()=>bad.tween_property(root,'position',new Color(),1))
  assert.throws(()=>bad.tween_await('not a signal'))
  assert.throws(()=>bad.tween_callback('method name'))
  bad.kill()
})

test('interpolate_value uses additive, compositional and scalar-replacement deltas',()=>{
  const lerp=(a,b,k=.5)=>Tween.interpolate_value(a,b,k,1,0,0)
  assert.equal(lerp(true,false),true)
  assert.equal(lerp('😀','🚀'),'🙀')
  assert.equal(lerp('abc','xyz123'),'mno12')
  assert.deepEqual(lerp(new Vector2i(),new Vector2i(3,-3)),new Vector2i(2,-2))
  assert.deepEqual(lerp(new Rect2i(),new Rect2i(new Vector2i(3,-3),new Vector2i(1,5))),
    new Rect2i(new Vector2i(2,-2),new Vector2i(1,3)))
  const turn=new Transform2D(Math.PI/2,new Vector2(4,0))
  const delta=new Transform2D(0,new Vector2(8,0))
  assert.ok(Math.abs(lerp(turn,delta).origin.y-4)<1e-6)
  const start=new Transform3D(Basis.from_scale(new Vector3(2,2,2)),new Vector3(4,4,0))
  assert.deepEqual(lerp(start,new Transform3D(new Basis(),new Vector3(8,0,0))).origin,new Vector3(12,4,0))
  assert.throws(()=>lerp({},{}),TypeError)
})

test('packed tracks preserve tags, copy inputs and pad polygons with their last point',()=>{
  const {root}=scene(),t=root.create_tween().set_parallel()
  const target=markPacked([new Vector2(10,8),new Vector2(14,10),new Vector2(16,14)],35)
  root.points=[new Vector2(2,4),new Vector2(6,8)]
  t.tween_property(root,'points',target,1).from_current()
  target[2]=new Vector2(99,99)
  root.points[1]=new Vector2(0,0)
  root.samples=markPacked([2,6,10],32)
  t.tween_property(root,'samples',markPacked([10,20],32),1)
  t.custom_step(.5)
  assert.deepEqual(root.points,[new Vector2(6,6),new Vector2(10,9),new Vector2(11,11)])
  assert.equal(packedType(root.points),35)
  assert.deepEqual(root.samples,[6,13,15])
  t.custom_step(.5)
  assert.deepEqual(root.samples,[10,20])
  assert.equal(packedType(root.samples),32)
  assert.deepEqual(root.points[2],new Vector2(16,14))
  const mix=(tag,a,b)=>Tween.interpolate_value(markPacked(a,tag),markPacked(b,tag),.5,1,0,0)
  for(const tag of [30,31]){
    const ints=mix(tag,[1,2],[-3,5])
    assert.equal(packedType(ints),tag)
    assert.deepEqual(ints,[-1,5])
  }
  assert.equal(packedType(mix(33,[0],[2])),28)
  assert.deepEqual(mix(30,[20000000],[2]),[20000000])
  assert.deepEqual(mix(36,[new Vector3()],[new Vector3(1,2,3)]),[new Vector3(.5,1,1.5)])
  assert.deepEqual(mix(38,[],[new Vector4(1,2,3,4)]),[new Vector4(.5,1,1.5,2)])
  assert.deepEqual(mix(37,[new Color(1,0,0,1)],[new Color(0,1,1,-1)]),[new Color(1,.5,.5,.5)])
  assert.deepEqual(mix(37,[],[new Color(1,1,1,1)]),[new Color(.5,.5,.5,1.5)])
  assert.throws(()=>mix(29,[1],[2]),/Unsupported tween array/)
  assert.throws(()=>mix(35,[{}],[new Vector2()]),/Invalid tween array element/)
  assert.throws(()=>Tween.interpolate_value([1],[2],.5,1,0,0),/Unsupported tween array/)
  const callback=root.create_tween().set_loops(2),seen=[]
  callback.tween_method(value=>{
    seen.push([packedType(value),value[0]])
    value[0]=50
  },markPacked([1],32),markPacked([4],32),1)
  for(let i=0;i<4;i++)callback.custom_step(.5)
  assert.deepEqual(seen,[[28,2.5],[32,4],[28,2.5],[32,4]])
})

test('appending after stop replaces the tail beyond the next step',()=>{
  const {root}=scene(),t=root.create_tween(),seen=[]
  for(const label of ['abc','def','ghi','jkl'])t.tween_callback(()=>seen.push(label)).set_delay(.125)
  t.custom_step(.0625)
  t.stop()
  t.tween_callback(()=>seen.push('new'))
  t.play()
  t.custom_step(1)
  assert.deepEqual(seen,['abc','def','new'])
})

test('spatial exports without Tween omit the scheduler and interpolation modules',async()=>{
  const result=await build({entryPoints:['dist/spatial/runtime.js'],write:false,bundle:true,platform:'neutral',
    format:'esm',minify:true,metafile:true,define:defines('.',{features:[],project:{},actions:{}},'module','webgl3d')})
  const included=Object.keys(Object.values(result.metafile.outputs)[0].inputs)
  assert.deepEqual(included.filter(name=>name.includes('/tween')),[])
})
