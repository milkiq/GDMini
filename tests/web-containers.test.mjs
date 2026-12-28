import assert from 'node:assert/strict'
import test from 'node:test'
import {ActionState,Color,Control,FoldableContainer,FoldableGroup,Game,HSplitContainer,InputEventKey,
  InputEventMouseButton,InputEventMouseMotion,InputEventScreenDrag,InputEventScreenTouch,InputMap,
  ReferenceRect,SplitContainer,Vector2,VSplitContainer} from '@gdmini/engine2d'

function mount(root){
  const input=new ActionState(new InputMap({ui_accept:{events:[{kind:'key',logical:4194309}]}}))
  const game=new Game(root,60,{input})
  const frame=()=>game.frame(1/60)
  const send=e=>game.tree.inputEvent(e)
  const press=(x,y,on)=>send(new InputEventMouseButton(new Vector2(x,y),1,on))
  const move=(x,y)=>send(new InputEventMouseMotion(new Vector2(x,y),new Vector2(),1))
  frame()
  return {frame,send,press,move}
}
function pane(parent,x,y=20){
  const c=new Control()
  c.custom_minimum_size=new Vector2(x,y)
  parent.add_child(c)
  return c
}

test('multi-pane offsets, priority clamp, visibility, order and fixed orientation match 4.8',()=>{
  const row=new HSplitContainer()
  row.size=new Vector2(360,180)
  row.set_vertical(true)
  assert.equal(row.vertical,false)
  const nodes=[30,40,50,60].map(x=>pane(row,x))
  row.split_offsets=[62,158,251]
  const {frame}=mount(row)
  const widths=()=>row.get_children().filter(n=>n.visible).map(n=>n.size.x)
  assert.deepEqual(widths(),[62,84,81,97])
  assert.equal(row.get_child_count(true),7)
  const first=row.get_drag_area_control()
  assert.equal(first,row.get_drag_area_controls()[0])
  nodes[1].hide()
  frame()
  assert.deepEqual(row.split_offsets,[62,155])
  assert.deepEqual(widths(),[62,81,193])
  nodes[1].show()
  frame()
  assert.deepEqual(row.split_offsets,[62,158,251])
  row.move_child(nodes[1],3)
  frame()
  assert.deepEqual(widths(),[62,81,97,84])
  row.move_child(nodes[1],1)
  row.split_offsets=[100,25,35]
  frame()
  assert.deepEqual(row.split_offsets,[100,25,35])
  assert.deepEqual(widths(),[100,40,50,134])
  row.clamp_split_offset(1)
  frame()
  assert.deepEqual(row.split_offsets,[30,82,144])
  row.split_offsets[0]=180
  assert.equal(row.split_offset,30)
  row.dragger_visibility=SplitContainer.DRAGGER_HIDDEN_COLLAPSED
  row.drag_area_offset=4
  row.drag_area_margin_begin=7
  row.drag_area_margin_end=11
  frame()
  assert.deepEqual(first.position,new Vector2(31,7))
  assert.deepEqual(first.size,new Vector2(6,162))
  row.collapsed=true
  frame()
  assert.equal(first.visible,false)
  assert.equal(row.get_minimum_size().x,180)
})

test('touch grip extends outside the divider, captures one contact and ends on disable',()=>{
  const row=new SplitContainer()
  row.size=new Vector2(300,160)
  pane(row,40)
  pane(row,35)
  row.split_offset=100
  row.touch_dragger_enabled=true
  const {frame,send}=mount(row)
  const events=[]
  row.drag_started.connect(()=>events.push('begin'))
  row.dragged.connect(x=>events.push(x))
  row.drag_ended.connect(()=>events.push('end'))
  const handle=row.get_drag_area_control()
  assert.equal(handle.get_cursor_shape(),15)
  assert.deepEqual(handle.get_child(0,true).position,new Vector2(-9,50))
  send(new InputEventScreenTouch(new Vector2(96,80),2,true))
  send(new InputEventScreenDrag(new Vector2(182,80),3,new Vector2(86,0)))
  send(new InputEventScreenDrag(new Vector2(126,80),2,new Vector2(30,0)))
  frame()
  assert.equal(row.split_offset,130)
  row.dragging_enabled=false
  send(new InputEventScreenTouch(new Vector2(126,80),2,false))
  assert.deepEqual(events,['begin',130,'end'])
  assert.equal(handle.mouse_filter,2)
  assert.equal(handle.get_child(0,true).visible,false)
  row.touch_dragger_enabled=false
  row.dragging_enabled=true
  row.vertical=true
  frame()
  assert.equal(handle.get_cursor_shape(),14)
  assert.deepEqual(handle.size,new Vector2(300,12))
})

test('orthogonal split intersection moves both panes, bounded drag preserves hidden offsets',()=>{
  const row=new HSplitContainer(),column=new VSplitContainer()
  row.size=new Vector2(420,260)
  row.split_offset=160
  column.split_offset=110
  row.drag_nested_intersections=column.drag_nested_intersections=true
  row.add_child(column)
  pane(row,50)
  pane(column,60)
  pane(column,60)
  const {press,move,frame}=mount(row)
  const signals=[]
  for(const c of [row,column])c.dragged.connect(v=>signals.push(v))
  press(164,114,true)
  move(184,129)
  frame()
  press(184,129,false)
  assert.deepEqual(signals,[125,180])
  assert.deepEqual(column.size,new Vector2(180,260))
  assert.equal(column.get_child(0).size.y,125)
  row.get_child(1).custom_maximum_size=new Vector2(120,-1)
  frame()
  assert.equal(column.size.x,288)
  assert.equal(row.split_offset,180)
  row.clamp_split_offset()
  assert.equal(row.split_offset,288)
})

test('foldable group signals, keyboard, bottom title controls and delayed child visibility',()=>{
  const group=new FoldableGroup(),a=new FoldableContainer(),b=new FoldableContainer()
  a.size=new Vector2(240,120)
  a.title_position=FoldableContainer.POSITION_BOTTOM
  const body=pane(a,100,30),title=pane(a,24,30)
  a.add_title_bar_control(title)
  a.foldable_group=b.foldable_group=group
  assert.equal(a.folded,true)
  assert.equal(group.get_expanded_container(),b)
  const events=[]
  group.expanded.connect(n=>events.push([n===a,n.folded]))
  a.folding_changed.connect(value=>events.push(value))
  const {frame,send,press}=mount(a)
  assert.equal(body.visible,false)
  assert.equal(title.visible,true)
  assert.equal(a.get_child_count(),1)
  assert.deepEqual(title.position,new Vector2(212,86))
  press(52,103,true)
  assert.deepEqual(events,[[true,true],false])
  assert.equal(body.visible,false)
  press(52,103,false)
  frame()
  assert.equal(body.visible,true)
  assert.equal(b.folded,true)
  a.fold()
  assert.equal(events.at(-1),false)
  group.allow_folding_all=true
  a.grab_focus()
  send(new InputEventKey(4194309,4194309,true))
  frame()
  assert.equal(body.visible,false)
  assert.equal(events.at(-1),true)
  a.folded=false
  assert.deepEqual(events.at(-1),[true,true])
  a.remove_title_bar_control(title)
  assert.equal(title.get_parent(),null)
  assert.equal(a.get_title_bar_control_count(),0)
  b.free()
  assert.deepEqual(group.get_containers(),[a])
})

test('ReferenceRect editor-only and zero widths skip the centered border',()=>{
  const rect=new ReferenceRect()
  rect.size=new Vector2(120,80)
  const {frame}=mount(rect)
  assert.equal(frame().length,0)
  rect.editor_only=false
  rect.border_color=new Color(.5,1,.5,.5)
  rect.border_width=2
  const commands=frame()
  assert.equal(commands.length,4)
  assert.deepEqual(commands[0].size,new Vector2(122,2))
  assert.deepEqual(commands[0].transform.slice(4),[-1,-1])
  rect.set_border_width(-2)
  assert.equal(rect.get_border_width(),0)
  assert.equal(frame().length,0)
})
