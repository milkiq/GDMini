import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Button,Control,Game,InputEventKey,InputEventShortcut,Node,Shortcut} from '@gdmini/engine2d'

const key=(pressed=true)=>new InputEventKey(0,75,pressed,{ctrl:true})

test('Shortcut keeps its event references, matches modifiers, and rejects recursive entries',()=>{
  const resource=new Shortcut(), events=[null,key(false)], message=new InputEventShortcut()
  let changes=0
  resource.changed.connect(()=>changes++)
  resource.events=events
  assert.equal(resource.has_valid_event(),true)
  assert.equal(resource.matches_event(key()),true)
  assert.equal(resource.matches_event(new InputEventKey(0,75,true)),false)
  assert.equal(resource.get_as_text(),'Ctrl+K')
  message.shortcut=resource
  resource.events=[message]
  assert.equal(changes,1)
  assert.equal(resource.get_events(),events)
  events.pop()
  assert.equal(resource.has_valid_event(),false)
  assert.equal(resource.matches_event(message),true)
  assert.equal(resource.get_as_text(),'None')
})

test('Shortcut context uses focus ancestry, consumes matching keys and resets feedback',()=>{
  const root=new Node(),scope=new Control(),save=new Button(),other=new Button(),hits=[]
  root.add_child(scope)
  scope.add_child(save)
  root.add_child(other)
  scope.focus_mode=2
  save.shortcut=new Shortcut('',[key(false)])
  save.shortcut_context=scope
  save.pressed.connect(()=>hits.push('save'))
  root._shortcut_input=()=>hits.push('global')
  root._unhandled_key_input=()=>hits.push('key')
  const {tree}=new Game(root)
  other.grab_focus()
  tree.inputEvent(key())
  assert.deepEqual(hits.splice(0),['global','key'])
  save.grab_focus()
  tree.inputEvent(key())
  assert.deepEqual(hits.splice(0),['save'])
  assert.equal(save.get_draw_mode(),4)
  tree.process(0.1)
  tree.inputEvent(key())
  tree.process(0.11)
  assert.equal(save.get_draw_mode(),4)
  tree.process(0.1)
  assert.equal(save.get_draw_mode(),0)
  save.shortcut=null
  assert.equal(save.is_processing_shortcut_input(),false)
  save.set_shortcut_context(null)
  assert.equal(save.get_shortcut_context(),null)
})

test('Changing the active key phase or removing a listener affects subsequent delivery',()=>{
  const root=new Node(),child=new Node(),hits=[]
  root.add_child(child)
  child._shortcut_input=()=>{
    hits.push('child')
    root.set_process_unhandled_key_input(true)
    root.remove_child(child)
  }
  child._unhandled_input=()=>hits.push('removed')
  root._unhandled_key_input=()=>hits.push('key')
  const {tree}=new Game(root)
  root.set_process_unhandled_key_input(false)
  tree.inputEvent(key())
  assert.deepEqual(hits,['child','key'])
})
