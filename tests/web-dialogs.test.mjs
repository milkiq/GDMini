import test from 'node:test'
import assert from 'node:assert/strict'
import {AcceptDialog, ActionState, Button, ConfirmationDialog, Control, Game, InputEventKey,
        InputEventMouseButton, InputEventScreenDrag, InputEventScreenTouch, InputMap, LineEdit,
        Vector2, Vector2i, Viewport2D} from '@gdmini/engine2d'

function mount(dialog=new ConfirmationDialog()){
  class Parent extends Control {
    count=0
    _input(){this.count++}
  }
  const root=new Parent(),behind=new Button()
  root.size=new Vector2(640,360)
  behind.size=root.size
  root.add_child(behind)
  dialog.min_size=new Vector2i(280,160)
  root.add_child(dialog)
  const input=new ActionState(new InputMap({
    ui_close_dialog:{events:[{kind:'key',logical:88}]},
    ui_accept:{events:[{kind:'key',logical:4194309}]}
  }))
  const game=new Game(root,60,{viewport:new Viewport2D(640,360),input})
  const event=e=>game.tree.inputEvent(e)
  const click=(x,y)=>{for(const down of [true,false])event(new InputEventMouseButton(new Vector2(x,y),1,down))}
  const key=code=>{for(const down of [true,false])event(new InputEventKey(0,code,down))}
  const frame=()=>game.frame(1/60)
  frame()
  root.set_process_input(true)
  behind.grab_focus()
  return {game,root,dialog,behind,event,click,key,frame}
}

test('exclusive dialogs block parent script and GUI input and retain parent focus',()=>{
  const {root,dialog,behind,click,key,frame}=mount()
  const log=[]
  behind.pressed.connect(()=>log.push('parent'))
  const ok=dialog.get_ok_button()
  dialog.about_to_popup.connect(()=>log.push('before'))
  dialog.focus_entered.connect(()=>log.push('focused'))
  dialog.focus_exited.connect(()=>log.push('blurred'))
  ok.focus_entered.connect(()=>log.push('ok-in'))
  ok.focus_exited.connect(()=>log.push('ok-out'))
  dialog.visibility_changed.connect(()=>log.push(dialog.visible?'show':'hide'))
  dialog.confirmed.connect(()=>log.push(dialog.visible?'keep':'closed'))
  assert.equal(ok.is_visible_in_tree(),false)
  dialog.popup_centered()
  const list=frame()
  assert.equal(dialog.get_child_count(),0)
  assert.equal(dialog.get_child_count(true),3)
  assert.equal(dialog.gui_get_focus_owner(),ok)
  assert.equal(ok.get_window(),dialog)
  assert.deepEqual(dialog.position,new Vector2i(180,100))
  assert.deepEqual(log,['before','focused','ok-in','show'])
  assert.ok(list.some(c=>c.clip?.join(',')==='180,100,280,160'))
  click(40,80)
  assert.equal(root.count,0)
  assert.equal(behind.has_focus(),true)
  key(4194309)
  assert.equal(root.count,0)
  assert.deepEqual(log.slice(4),['blurred','ok-out','hide','closed'])
  assert.equal(dialog.gui_get_focus_owner(),null)
  click(40,80)
  assert.equal(root.count,2)
  assert.equal(log.at(-1),'parent')
})

test('a project close action, deferred cancellation, and multiple child windows',()=>{
  const {root,dialog,key,frame}=mount()
  const other=new AcceptDialog()
  root.add_child(other)
  const log=[]
  for(const d of [dialog,other])d.canceled.connect(()=>log.push([d===other?'second':'first',d.visible]))
  dialog.popup_centered()
  other.popup_centered(new Vector2i(230,120))
  frame()
  key(4194305)
  assert.deepEqual(log,[])
  key(88)
  assert.deepEqual(log,[['second',true]])
  assert.equal(other.visible,true)
  frame()
  assert.equal(other.visible,false)
  assert.equal(dialog.has_focus(),true)
  dialog.dialog_close_on_escape=false
  key(88)
  frame()
  assert.equal(dialog.visible,true)
  dialog.dialog_close_on_escape=true
  key(88)
  frame()
  assert.equal(dialog.visible,false)
  assert.deepEqual(log.at(-1),['first',true])
})

test('touch capture drags the title, routes local button presses and closes only on release',()=>{
  const {dialog,event,frame}=mount()
  const events=[]
  dialog.custom_action.connect(name=>events.push(name))
  dialog.close_requested.connect(()=>events.push('close'))
  dialog.canceled.connect(()=>events.push('cancel'))
  const extra=dialog.add_button('Save',true,'save')
  dialog.popup_centered()
  frame()
  const touch=(x,y,id,down)=>event(new InputEventScreenTouch(new Vector2(x,y),id,down))
  touch(204,90,4,true)
  event(new InputEventScreenDrag(new Vector2(219,107),4,new Vector2(15,17)))
  touch(219,107,4,false)
  frame()
  assert.deepEqual(dialog.position,new Vector2i(195,117))
  const {x,y}=extra.global_position
  for(const down of [true,false])touch(195+x+5,117+y+5,2,down)
  assert.deepEqual(events,['save'])
  dialog.remove_button(extra)
  assert.equal(extra.get_parent(),null)
  extra.pressed.emit()
  extra.free()
  touch(461,100,5,true)
  assert.deepEqual(events,['save'])
  touch(461,100,5,false)
  assert.deepEqual(events,['save','cancel','close'])
  assert.equal(dialog.visible,true)
  frame()
  assert.equal(dialog.visible,false)
})

test('registered text submissions respect disabled OK, hiding and dialog disposal',()=>{
  const {root,dialog,frame}=mount(new AcceptDialog())
  const line=new LineEdit()
  root.add_child(line)
  dialog.register_text_enter(line)
  dialog.register_text_enter(line)
  let count=0
  dialog.confirmed.connect(()=>count++)
  dialog.popup_centered()
  dialog.get_ok_button().disabled=true
  line.text_submitted.emit('test')
  assert.equal(count,0)
  dialog.get_ok_button().disabled=false
  dialog.dialog_hide_on_ok=false
  line.text_submitted.emit('test')
  assert.equal(count,1)
  assert.equal(dialog.visible,true)
  dialog.queue_free()
  frame()
  line.text_submitted.emit('test')
  assert.equal(count,1)
})
