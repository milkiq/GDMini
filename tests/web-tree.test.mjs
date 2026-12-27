import test from 'node:test'
import assert from 'node:assert/strict'
import {Node,SceneTree,Signal,Game,attachHost,methodCallable,is_instance_valid,CONNECT_PERSIST,
  registerGroupMembers,registerNativeTypes,TweenSystem} from '@gdmini/engine2d'
import {clock} from '../hosts/canvas.mjs'

class Logged extends Node {
  events=[]
  _notification(what){this.events.push(what)}
  _ready(){this.events.push('ready')}
  _enter_tree(){this.events.push('enter')}
  _exit_tree(){this.events.push('exit')}
  ping(value){this.events.push(value)}
}
registerNativeTypes([[Node,['Node','Object']]])

test('Node lifecycle follows the order captured by the Godot 4.8 SceneTree probe',()=>{
  const tree=new SceneTree(),parent=new Node(),child=new Logged()
  tree.mount(parent)
  child.name='Kid'
  child.tree_entered.connect(()=>child.events.push('tree_entered'))
  child.tree_exiting.connect(()=>child.events.push('tree_exiting'))
  parent.add_child(child)
  assert.deepEqual(child.events.splice(0),[23,18,10,'enter','tree_entered',2010,27,'ready',13])
  child.name='Player'
  child.process_mode=4
  child.process_mode=0
  tree.paused=true
  tree.paused=false
  assert.deepEqual(child.events.splice(0),[23,14,28,15,29,14,15])
  parent.remove_child(child)
  assert.deepEqual(child.events.splice(0),['exit','tree_exiting',11,19])
  parent.add_child(child)
  assert.deepEqual(child.events.splice(0),[18,10,'enter','tree_entered',2010,27])
  child.free()
  assert.deepEqual(child.events,[1,'exit','tree_exiting',11,19,3])
  assert.equal(tree.get_node_count(),1)
  assert.equal(is_instance_valid(child),false)
})

test('replace_by preserves order, user children, owners, scene path and persistent targets',()=>{
  const tree=new SceneTree(),root=new Node(),old=new Logged(),next=new Logged()
  const child=new Node(),grandchild=new Node(),internal=new Node(),last=new Node()
  tree.mount(root)
  root.add_child(old)
  root.add_child(last)
  old.add_child(child)
  old.add_child(internal,false,2)
  child.add_child(grandchild)
  old.owner=root
  child.owner=old
  grandchild.owner=root
  old.add_to_group('actors')
  old.scene_file_path='scene'
  const linked=new Signal(root),local=new Signal(root)
  linked.connect(methodCallable(old,'ping'),CONNECT_PERSIST)
  local.connect(methodCallable(old,'ping'))
  let during
  old.replacing_by.connect(node=>{during=[node===next,node.get_parent()===root,old.get_parent(),child.get_parent()===old]})
  old.replace_by(next,true)
  assert.deepEqual(during,[true,true,null,true])
  assert.deepEqual(root.get_children(),[next,last])
  assert.deepEqual(next.get_children(),[child])
  assert.deepEqual(old.get_children(true),[internal])
  assert.equal(next.owner,root)
  assert.equal(child.owner,next)
  assert.equal(grandchild.owner,root)
  assert.equal(next.scene_file_path,'scene')
  assert.equal(tree.get_first_node_in_group('actors'),next)
  assert.equal(old.is_in_group('actors'),true)
  linked.emit('persist')
  local.emit('still here')
  assert.equal(next.events.at(-1),'persist')
  assert.equal(old.events.at(-1),'still here')
  assert.equal(is_instance_valid(old),true)
  old.free()
  assert.equal(is_instance_valid(internal),false)
})

test('group callbacks are confined to script declarations and unique calls resolve current members',()=>{
  const tree=new SceneTree(),root=new Node(),hits=[]
  class Member extends Node {
    value=0
    test(code){hits.push([this.name,code,this.value])}
    internal(){throw Error('unlinked method')}
  }
  registerGroupMembers(Member.prototype,['test'],['value'])
  tree.mount(root)
  const first=new Member(),second=new Member()
  for(const [n,k] of [[first,'one'],[second,'two']]){
    n.name=k
    root.add_child(n)
    n.add_to_group('actors')
  }
  for(const op of ['constructor','__proto__','free','internal']){
    tree.call_group('actors',op)
    tree.set_group('actors',op,null)
  }
  assert.equal(Object.getPrototypeOf(first),Member.prototype)
  assert.equal(typeof first.free,'function')
  let once=true
  tree.physics_frame.connect(()=>{
    if(!once)return
    once=false
    tree.call_group_flags(6,'actors','test','first')
    tree.call_group_flags(6,'actors','test','ignored')
    tree.set_group_flags(2,'actors','value',42)
    tree.call_group_flags(3,'actors','test','late')
    first.remove_from_group('actors')
  })
  tree.physicsStep()
  assert.deepEqual(hits,[['two','first',0],['two','late',42],['one','late',42]])
  tree.physicsStep()
  assert.equal(hits.length,3)
})

test('zero time scale, tween snapshot, frame counter and quit stop the host loop',()=>{
  const tweens=new TweenSystem(),root=new Node(),game=new Game(root,60,{tweens})
  const tree=game.tree
  tree.process(0)
  assert.equal(root.get_process_delta_time(),0)
  const tween=tree.create_tween()
  tween.tween_interval(0.1)
  const copy=tree.get_processed_tweens()
  copy.length=0
  assert.equal(tree.get_processed_tweens()[0],tween)
  tree.process(0.2)
  // A completed tween is cleared on the next visit to its scheduler.
  assert.deepEqual(tree.get_processed_tweens(),[tween])
  tree.process(1/60)
  assert.deepEqual(tree.get_processed_tweens(),[])
  const queue=[]
  let presentations=0,dispose=0
  attachHost({
    start(frame){clock(next=>queue.push(next),frame)},
    present(){presentations++},
    dispose(){dispose++}
  },game)
  queue.shift()(0)
  const tick=tree.get_frame()
  tree.quit(17)
  queue.shift()(16)
  assert.equal(tree.exitCode,17)
  assert.equal(tree.get_frame(),tick)
  assert.equal(queue.length,0)
  assert.equal(presentations,1)
  assert.equal(dispose,1)
})
