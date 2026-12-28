import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Node,Signal,registerMemberInfo,methodCallable,signalName,userSignalCall,
  CONNECT_REFERENCE_COUNTED,CONNECT_ONE_SHOT} from '@gdmini/engine2d'

test('MethodInfo and argument dictionaries are fresh, data-only snapshots',()=>{
  class Player extends Node {}
  registerMemberInfo(Player.prototype,{methods:{attack:2},signals:[
    ['ready'],['scored',[['points',2],['player',0,'',131078]]],['child_entered_tree',[['node',24,'Node']]]
  ]})
  const node=new Player()
  assert.equal(node.get_method_argument_count('attack'),2)
  assert.equal(node.get_method_argument_count('toString'),0)
  assert.equal(node.has_signal('scored'),true)
  assert.equal(node.has_method('attack'),false)
  const rows=node.get_signal_list()
  assert.deepEqual(rows.map(m=>m.get('hash')),[3218959716,2152698145,1078189570])
  rows[1].get('args')[0].set('name','changed')
  rows.pop()
  assert.equal(node.get_signal_list()[1].get('args')[0].get('name'),'points')
  assert.equal(node.get_signal_list().length,3)
  assert.equal(new Node().has_signal('scored'),false)
})

test('User signal removal releases incoming connections and all counted references',()=>{
  class Receiver extends Node {
    calls=[]
    record(v){this.calls.push(v)}
  }
  const sender=new Node(),target=new Receiver(),fn=methodCallable(target,'record')
  sender.add_user_signal('bonus',[new Map([['name','value'],['type',2]])])
  sender.add_user_signal('bonus')
  assert.equal(sender.get_signal_list()[0].get('hash'),1286410249)
  assert.equal(target.has_signal('bonus'),false)
  sender.connect('bonus',fn,CONNECT_REFERENCE_COUNTED)
  sender.connect('bonus',fn,CONNECT_REFERENCE_COUNTED)
  assert.equal(sender.connect('bonus',fn),31)
  assert.equal(userSignalCall(sender,'connect','bonus',fn),31)
  sender.disconnect('bonus',fn)
  assert.equal(target.get_incoming_connections().length,1)
  const signal=sender.get_signal_connection_list('bonus')[0].get('signal')
  assert.equal(signalName(signal),'bonus')
  sender.emit_signal('bonus',7)
  sender.remove_user_signal('bonus')
  assert.deepEqual(target.get_incoming_connections(),[])
  assert.equal(sender.has_signal('bonus'),false)
  signal.emit(8)
  assert.deepEqual(target.calls,[7])
  assert.equal(userSignalCall(sender,'emit_signal','bonus'),2)
  assert.equal(userSignalCall(sender,'connect','bonus',fn),31)
})

test('Computed signals never invoke accessors or install game-supplied keys on the object',()=>{
  class Sender extends Node {
    get hidden_entry(){throw Error('accessed an unlinked getter')}
    local=new Signal(this)
  }
  const sender=new Sender(),calls=[]
  assert.equal(sender.emit_signal('hidden_entry'),2)
  assert.equal(sender.connect('hidden_entry',()=>{}),31)
  assert.equal(sender.has_connections('hidden_entry'),false)
  assert.equal(sender.is_connected('hidden_entry',()=>{}),false)
  assert.deepEqual(sender.get_signal_connection_list('hidden_entry'),[])
  for(const key of ['constructor','__proto__','hidden_entry']){
    sender.add_user_signal(key)
    userSignalCall(sender,'connect',key,v=>calls.push(v),CONNECT_ONE_SHOT)
    sender.set_block_signals(true)
    assert.equal(userSignalCall(sender,'emit_signal',key,'blocked'),28)
    sender.set_block_signals(false)
    assert.equal(userSignalCall(sender,'emit_signal',key,key),0)
    assert.equal(userSignalCall(sender,'has_connections',key),false)
    assert.equal(Object.hasOwn(sender,key),false)
    sender.remove_user_signal(key)
  }
  assert.deepEqual(calls,['constructor','__proto__','hidden_entry'])
  assert.equal(sender.constructor,Sender)
  sender.add_user_signal('local')
  assert.equal(sender.has_user_signal('local'),false)
  assert.equal(userSignalCall(sender,'emit_signal','local'),2)
})
