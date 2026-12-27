import test from 'node:test'
import assert from 'node:assert/strict'
import {Node,SceneTree,Signal,methodCallable,callableValid,callableObject,callableObjectId,callableName,
  callableIsStandard,callableIsCustom,signalObject,signalName,signalConnectionsList,signalObjectId,
  gdBind,gdBindv,gdUnbind,gdCall,gdBound,gdBoundCount,gdUnboundCount,gdCount,gdLambda,
  CONNECT_ONE_SHOT,CONNECT_REFERENCE_COUNTED,InstanceScope,weakref} from '@gdmini/engine2d'

class Listener extends Node {
  hits=[]
  ping=new Signal(this)
  triple(a,b,c){this.hits.push([a,b,c]);return a*100+b*10+c}
  receive(value){this.hits.push(value)}
}

test('bound arguments are snapshots, compose right to left and absorb earlier unbinds',()=>{
  const node=new Listener(),fn=methodCallable(node,'triple'),input=[7,8]
  const a=gdBindv(fn,input),b=gdBind(gdUnbind(a,2),3,4,5)
  input[0]=0
  assert.equal(gdCall(a,6),678)
  assert.equal(gdCall(b),378)
  assert.deepEqual(gdBound(a),[7,8])
  assert.deepEqual(gdBound(b),[3,7,8])
  gdBound(b).pop()
  assert.equal(gdBoundCount(b),3)
  assert.equal(gdUnboundCount(b),0)
  const inner=gdBind(gdUnbind(fn,3),4)
  assert.equal(gdUnboundCount(inner),2)
  assert.equal(gdCount(inner),5)
  assert.equal(gdCall(inner,1,2,3,4,5),123)
  assert.equal(gdUnbind(fn,0),fn)
  assert.equal(callableIsStandard(fn),true)
  assert.equal(callableIsCustom(a),true)
  assert.equal(callableName(a),'triple')
  assert.equal(callableName(gdLambda(null,()=>0)),'<anonymous lambda>')
  assert.throws(()=>gdBindv(fn,'not an Array'),/Array/)
  assert.throws(()=>gdBindv(fn,[1,2,3,4]),/Too many/)
  assert.equal(gdCount(null),0)
})

test('reference counted subscriptions, blocking and connection metadata track the live slot',()=>{
  const source=new Listener(),target=new Listener(),fn=methodCallable(target,'receive')
  const s=source.ping
  assert.equal(s.connect(fn,CONNECT_REFERENCE_COUNTED),0)
  source.connect('ping',fn,CONNECT_REFERENCE_COUNTED)
  assert.equal(target.get_incoming_connections().length,1)
  const row=source.get_signal_connection_list('ping')[0]
  assert.equal(row.get('signal'),s)
  assert.equal(row.get('callable'),fn)
  assert.equal(row.get('flags'),8)
  row.set('flags',0)
  assert.equal(signalConnectionsList(s)[0].get('flags'),8)
  source.set_block_signals(true)
  source.emit_signal('ping',1)
  source.set_block_signals(false)
  s.emit(2)
  source.disconnect('ping',fn)
  s.emit(3)
  assert.equal(source.is_connected('ping',fn),true)
  s.disconnect(fn)
  assert.equal(target.get_incoming_connections().length,0)
  assert.deepEqual(target.hits,[2,3])
  s.connect(fn,CONNECT_ONE_SHOT)
  source.set_block_signals(true)
  s.emit(4)
  assert.equal(source.has_connections('ping'),true)
  source.set_block_signals(false)
  s.emit(5)
  assert.equal(source.has_connections('ping'),false)
  assert.equal(target.get_incoming_connections().length,0)
  s.connect(fn)
  assert.throws(()=>s.connect(fn),/duplicate/)
  assert.throws(()=>s.connect(fn,16),/flags/)
  target.free()
  assert.equal(s.is_connected(fn),false)
})

test('two games cannot resolve each other’s IDs and freeing an object invalidates all handles',()=>{
  const a=new InstanceScope(),b=new InstanceScope(),source=new Listener(),target=new Listener()
  const root=new Node(),tree=new SceneTree(60,{instances:a})
  root.add_child(source)
  tree.mount(root)
  const id=source.get_instance_id()
  assert.equal(a.instance_from_id(id),source)
  assert.equal(b.instance_from_id(id),null)
  const fn=methodCallable(target,'receive'),s=target.ping,weak=weakref(target)
  const k=callableObjectId(fn,b)
  assert.equal(b.instance_from_id(k),weak.get_ref())
  assert.equal(a.is_instance_id_valid(k),false)
  assert.equal(signalObjectId(s),k)
  target.free()
  assert.equal(weak.get_ref(),null)
  assert.equal(b.is_instance_id_valid(k),false)
  assert.equal(callableObject(fn),null)
  assert.equal(callableObjectId(fn,b),k)
  assert.equal(callableName(fn),'receive')
  assert.equal(callableValid(fn),false)
  assert.equal(signalName(s),'ping')
  assert.equal(signalObject(s),null)
  assert.equal(signalObjectId(s,b),k)
  assert.equal(b.instance_from_id(k),null)
  root.remove_child(source)
  assert.equal(a.instance_from_id(id),source)
  source.free()
  assert.equal(a.instance_from_id(id),null)
})
